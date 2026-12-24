import { exportPlan, listCalendars, synchronize, validOptions } from "./calendar-sync.js";
const path = "/api/google-calendar/callback";
const limit = 10; // Calendars to read. Each one costs at least one request per sync.
const scopes = [
  "calendar.events.readonly",
  "calendar.app.created",
  "calendar.calendarlist.readonly",
].map((x) => "https://www.googleapis.com/auth/" + x);
const headers = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const json = (value, status = 200, more = {}) =>
  Response.json(value, { status, headers: { ...headers, ...more } });
const error = (code, status) => json({ message: code }, status);
const enc = new TextEncoder();
const base64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const random = () =>
  base64(crypto.getRandomValues(new Uint8Array(32)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
function cookie(nonce, ttl, secure = false) {
  return `calendar_flow=${nonce}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${ttl}${secure ? "; Secure" : ""}`;
}
const clientId = (env) => (env.GOOGLE_CLIENT_ID || env.GOOGLE_CALENDAR_CLIENT_ID)?.trim() || "";
const clientSecret = (env) =>
  (env.GOOGLE_CLIENT_SECRET || env.GOOGLE_CALENDAR_CLIENT_SECRET)?.trim() || "";
function configured(env) {
  return !!(clientId(env) && clientSecret(env));
}
async function crypt(env, input, encrypt) {
  const seed = await crypto.subtle.digest(
    "SHA-256",
    enc.encode("career-calendar:v1:" + clientId(env) + ":" + clientSecret(env)),
  );
  const key = await crypto.subtle.importKey("raw", seed, "AES-GCM", false, ["encrypt", "decrypt"]);
  if (encrypt) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    return (
      base64(iv) +
      "." +
      base64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(input)))
    );
  }
  const [iv, cipher] = input
    .split(".")
    .map((s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0)));
  try {
    return new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher),
    );
  } catch {
    throw Error("reconnect");
  }
}
async function exchange(env, args) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId(env),
      client_secret: clientSecret(env),
      ...args,
    }).toString(),
  });
  const body = await res.json();
  if (!res.ok || !body.access_token)
    throw Error(["invalid_grant", "invalid_client"].includes(body.error) ? "reconnect" : "google");
  if ((args.code || body.scope) && !scopes.every((scope) => body.scope?.split(" ").includes(scope)))
    throw Error("permission");
  return body;
}
async function begin(env, origin, session) {
  const { DB } = env;
  const state = random(),
    nonce = random(),
    verifier = random();
  const challenge = base64(await crypto.subtle.digest("SHA-256", enc.encode(verifier)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  await DB.batch([
    DB.prepare("DELETE FROM calendar_pending WHERE expires<=? OR session=?").bind(
      Date.now(),
      session,
    ),
    DB.prepare("INSERT INTO calendar_pending VALUES(?,?,?,?,?)").bind(
      state,
      session,
      nonce,
      verifier,
      Date.now() + 600000,
    ),
  ]);
  const params = new URLSearchParams({
    client_id: clientId(env),
    redirect_uri: origin + path,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return json({ url: "https://accounts.google.com/o/oauth2/v2/auth?" + params }, 200, {
    "set-cookie": cookie(nonce, 600, origin.startsWith("https:")),
  });
}
// Google returns via a cross-site top-level GET, so the Strict session cookie cannot
// be used here. Require both one-use state and a separate Lax browser nonce.
export async function callback(req, env, url, accessSession) {
  const secure = url.protocol === "https:";
  const redirect = (result) =>
    new Response(null, {
      status: 303,
      headers: {
        ...headers,
        location: url.origin + "/settings?calendar=" + result,
        "set-cookie": cookie("", 0, secure),
      },
    });
  const nonce = req.headers.get("cookie")?.match(/(?:^|;\s*)calendar_flow=([\w-]+)/)?.[1];
  const state = url.searchParams.get("state");
  if (!configured(env) || !nonce || !state) return redirect("expired");
  try {
    const { DB } = env;
    const flow = accessSession
      ? await DB.prepare(
          "DELETE FROM calendar_pending WHERE state=? AND nonce=? AND expires>? AND session=? RETURNING verifier,session",
        )
          .bind(state, nonce, Date.now(), accessSession)
          .first()
      : await DB.prepare(
          "DELETE FROM calendar_pending WHERE state=? AND nonce=? AND expires>? AND session IN (SELECT token FROM sessions WHERE expires>?) RETURNING verifier,session",
        )
          .bind(state, nonce, Date.now(), Date.now())
          .first();
    if (!flow) return redirect("expired");
    const code = url.searchParams.get("code");
    if (!code || url.searchParams.has("error")) return redirect("denied");
    const result = await exchange(env, {
      code,
      code_verifier: flow.verifier,
      grant_type: "authorization_code",
      redirect_uri: url.origin + path,
    });
    if (!result.refresh_token) return redirect("permission");
    const token = await crypt(env, result.refresh_token, true);
    // Automatic sync stays on after a renewed permission. It needs to know which
    // account the user confirmed, because another one may be connected now.
    const updated = accessSession
      ? await DB.prepare(
          `UPDATE calendar_link SET credential=?,issue=NULL,auto_issue=NULL,synced=NULL,
            snapshot=CASE WHEN snapshot IS NOT NULL THEN json_object('account',json_extract(snapshot,'$.account')) END
          WHERE id=1 AND until_ms<=?`,
        )
          .bind(token, Date.now())
          .run()
      : await DB.prepare(
          `UPDATE calendar_link SET credential=?,issue=NULL,auto_issue=NULL,synced=NULL,
            snapshot=CASE WHEN snapshot IS NOT NULL THEN json_object('account',json_extract(snapshot,'$.account')) END
          WHERE id=1 AND until_ms<=? AND EXISTS(SELECT 1 FROM sessions WHERE token=? AND expires>?)`,
        )
          .bind(token, Date.now(), flow.session, Date.now())
          .run();
    return redirect(updated.meta.changes ? "connected" : "expired");
  } catch (e) {
    return redirect(e.message === "permission" ? "permission" : "failed");
  }
}
// The calendars to read. Until the user chooses, only the main one.
const chosen = (link) => (link.sources ? JSON.parse(link.sources) : [{ id: "primary" }]);

async function status(env) {
  const link = await env.DB.prepare("SELECT * FROM calendar_link WHERE id=1").first();
  const state = !configured(env)
    ? "unconfigured"
    : !link.credential
      ? "disconnected"
      : link.issue === "reconnect"
        ? "reconnect"
        : "connected";
  const linked = state === "connected";
  const cached = linked && link.snapshot ? JSON.parse(link.snapshot) : {};
  const calendars = chosen(link);
  const names = new Map(calendars.map(({ id, name }) => [id, name]));
  return {
    state,
    auto: !!link.auto_zone,
    autoIssue: linked ? link.auto_issue : null,
    calendars,
    lastSync: linked ? link.synced : null,
    month: cached.month,
    partial: cached.partial,
    // The main calendar has no name of its own.
    unread: (cached.unread ?? []).filter((id) => names.has(id)).map((id) => names.get(id) ?? null),
    plan: linked ? await exportPlan(env.DB, cached) : undefined,
    events: (cached.events ?? [])
      .filter(({ calendar }) => names.has(calendar ?? "primary"))
      .map((event) => ({ ...event, calendar: names.get(event.calendar) })),
  };
}
// Runs one task with a fresh access token. A lost permission is remembered, so nothing
// is tried again before the user reconnects.
async function withAccess(env, credential, task) {
  const { DB } = env;
  let current = credential;
  try {
    const refresh_token = await crypt(env, current, false);
    const auth = await exchange(env, { refresh_token, grant_type: "refresh_token" });
    if (auth.refresh_token) {
      const renewed = await crypt(env, auth.refresh_token, true);
      await DB.prepare("UPDATE calendar_link SET credential=? WHERE id=1 AND credential=?")
        .bind(renewed, current)
        .run();
      current = renewed;
    }
    return await task(auth.access_token);
  } catch (e) {
    if (!["permission", "reconnect"].includes(e.message)) throw e;
    await DB.prepare("UPDATE calendar_link SET issue='reconnect' WHERE id=1 AND credential=?")
      .bind(current)
      .run();
    throw Error("reconnect");
  }
}
// Calendars the user can choose from. The one this app writes is never read back.
async function available(env) {
  const { DB } = env;
  const link = await DB.prepare(
    "SELECT credential FROM calendar_link WHERE id=1 AND credential IS NOT NULL AND issue IS NULL",
  ).first();
  if (!link) throw Error("reconnect");
  const { results } = await DB.prepare("SELECT target FROM calendar_targets").all();
  const own = new Set(results.map(({ target }) => target));
  const list = await withAccess(env, link.credential, listCalendars);
  return list.filter(({ id }) => !own.has(id));
}
const wait = ["busy", "stale", "reconnect"];
const known = [...wait, "partial", "confirm", "calendars", "conflict", "quota", "many"];
const reason = (e) => (known.includes(e.message) ? e.message : "google");
const stopped = (e) => error(reason(e), wait.includes(e.message) ? 409 : 502);

// One sync, started by the user or by the schedule. Throws the reason it stopped.
async function run(env, options, automatic = false) {
  const { DB } = env;
  const lease = random();
  const link = await DB.prepare(
    "UPDATE calendar_link SET lease=?,until_ms=? WHERE id=1 AND credential IS NOT NULL AND issue IS NULL AND until_ms<=? RETURNING *",
  )
    .bind(lease, Date.now() + 180000, Date.now())
    .first();
  if (!link) throw Error("busy");
  const save = (fields, ...values) =>
    DB.prepare(`UPDATE calendar_link SET ${fields} WHERE lease=?`)
      .bind(...values, lease)
      .run();
  const progress = { changed: 0 };
  try {
    const previous = link.snapshot ? JSON.parse(link.snapshot) : {};
    const input = { ...options, sources: chosen(link), previous, automatic };
    const result = await withAccess(env, link.credential, (access) =>
      synchronize(DB, access, input, lease, progress),
    );
    // Automatic sync starts with a confirmed one and keeps the time zone of the last.
    const { meta } = await save(
      "snapshot=?,synced=?,auto_issue=NULL,auto_zone=CASE WHEN ? OR auto_zone IS NOT NULL THEN ? END",
      JSON.stringify(result),
      Date.now(),
      options.auto ? 1 : 0,
      options.zone,
    );
    if (!meta.changes) throw Error("busy");
    return progress.changed;
  } catch (e) {
    let code = reason(e);
    if (progress.changed && code !== "reconnect") {
      code = "partial";
      await save(
        "snapshot=json_set(COALESCE(snapshot,'{}'),'$.partial',?)",
        progress.changed,
      );
    }
    if (automatic) await save("auto_issue=?", code);
    throw Error(code);
  } finally {
    await save("lease=NULL,until_ms=0");
  }
}
export async function google(req, env, url, session) {
  const { DB } = env;
  const action = req.method + " " + url.pathname.slice("/api/google-calendar/".length);
  if (action === "GET status") return json(await status(env));
  if (action === "POST disconnect") {
    const [update] = await DB.batch([
      DB.prepare(
        `UPDATE calendar_link SET credential=NULL,issue=NULL,synced=NULL,snapshot=NULL,
          auto_zone=NULL,auto_issue=NULL,sources=NULL WHERE id=1 AND until_ms<=?`,
      ).bind(Date.now()),
      DB.prepare("DELETE FROM calendar_pending"),
    ]);
    return update.meta.changes ? json(await status(env)) : error("busy", 409);
  }
  if (!configured(env)) return error("unconfigured", 503);
  if (action === "POST connect") return begin(env, url.origin, session);
  if (action === "GET calendars") {
    const link = await DB.prepare("SELECT sources FROM calendar_link WHERE id=1").first();
    const ids = chosen(link).map(({ id }) => id);
    const mark = (item) => ({ ...item, selected: ids.includes(item.id) });
    return available(env).then((list) => json({ limit, calendars: list.map(mark) }), stopped);
  }
  if (action !== "POST sync" && action !== "POST settings") return error("invalid", 404);
  const body = await req.json().catch(() => null);
  if (action === "POST sync") {
    if (!validOptions(body)) return error("invalid", 400);
    return run(env, body).then(
      async (changed) => json({ ...(await status(env)), changed }),
      stopped,
    );
  }
  if (body?.auto === false) {
    await DB.prepare("UPDATE calendar_link SET auto_zone=NULL,auto_issue=NULL WHERE id=1").run();
    return json(await status(env));
  }
  const ids = body?.calendars;
  if (!Array.isArray(ids) || ids.length > limit) return error("invalid", 400);
  return available(env).then(async (list) => {
    const picked = list.filter(({ id }) => ids.includes(id));
    if (picked.length !== new Set(ids).size) return error("invalid", 400);
    await DB.prepare("UPDATE calendar_link SET sources=? WHERE id=1 AND credential IS NOT NULL")
      .bind(JSON.stringify(picked))
      .run();
    return json(await status(env));
  }, stopped);
}
// The schedule (wrangler.jsonc) calls this every five minutes. It follows the month that
// is current in the user's time zone.
export async function autoSync(env, now = Date.now()) {
  if (!configured(env)) return;
  const link = await env.DB.prepare(
    "SELECT auto_zone AS zone FROM calendar_link WHERE id=1 AND auto_zone IS NOT NULL",
  ).first();
  if (!link) return;
  const { zone } = link;
  const month = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
  }).format(now);
  // The settings screen shows why a run failed. The next one tries again.
  await run(env, { month, zone }, true).catch(() => {});
}
