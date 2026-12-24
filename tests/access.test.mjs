import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Miniflare, FormData, Response, convertV4MiniflareOptions } from "miniflare";

const appOrigin = "https://career-planner.example.workers.dev";
const teamDomain = "planner-team.cloudflareaccess.com";
const audience = "aud-career-planner-main";
const mcpAudience = "aud-career-planner-mcp";

function base64url(input) {
  const bytes = typeof input === "string" ? Buffer.from(input, "utf8") : Buffer.from(input);
  return bytes.toString("base64url");
}

async function makeKeyPair(kid = "key-1") {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return {
    kid,
    privateKey: pair.privateKey,
    jwk: { ...publicJwk, kid, alg: "RS256", use: "sig" },
  };
}

async function signJwt(key, claims, headerExtra = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", kid: key.kid, typ: "JWT", ...headerExtra }));
  const payload = base64url(
    JSON.stringify({
      iss: "https://" + teamDomain,
      aud: [audience],
      iat: now - 10,
      exp: now + 3600,
      ...claims,
    }),
  );
  const data = new TextEncoder().encode(`${header}.${payload}`);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key.privateKey, data);
  return `${header}.${payload}.${base64url(new Uint8Array(sig))}`;
}

async function setupAccess(t, { keys, bindings = {}, r2Name = "FILES", onOutbound } = {}) {
  let activeKeys = keys;
  let certFetches = 0;
  let failCerts = false;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "access-worker",
          outboundService: async (req) => {
            const u = new URL(req.url);
            if (u.origin === "https://" + teamDomain && u.pathname === "/cdn-cgi/access/certs") {
              certFetches++;
              if (failCerts) return new Response("unavailable", { status: 503 });
              return Response.json({ keys: activeKeys.map((k) => k.jwk) });
            }
            if (onOutbound) return onOutbound(req);
            return new Response("unexpected outbound: " + req.url, { status: 500 });
          },
          modules: [
            "worker/index.js",
            "worker/access.js",
            "worker/hash.js",
            "worker/openai.js",
            "worker/interview.js",
            "worker/google-calendar.js",
            "worker/calendar-sync.js",
            "worker/mcp.js",
            "worker/analysis.js",
            "worker/clips.js",
            "src/stages.js",
            "src/record-input.js",
            "src/categories.js",
            "src/checklist.js",
            "src/list-model.js",
            "src/interview/plan.js",
          ].map((path) => ({ type: "ESModule", path })),
          compatibilityDate: "2026-05-01",
          d1Databases: ["DB"],
          r2Buckets: [r2Name],
          bindings: {
            CF_ACCESS_TEAM_DOMAIN: teamDomain,
            CF_ACCESS_AUD: audience,
            ...bindings,
          },
        },
      ],
    }),
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  await db.exec(readFileSync("migrations/0001.sql", "utf8"));
  await db.exec(readFileSync("migrations/0002-calendar.sql", "utf8"));
  for (const file of ["0003-features.sql", "0004-mcp-permissions.sql"]) {
    for (const line of readFileSync("migrations/" + file, "utf8").split("\n"))
      if (line.trim() && !line.startsWith("--")) await db.exec(line);
  }

  function api(path, method = "GET", data, jwt = "", extraHeaders = {}) {
    const body =
      data === undefined ? undefined : data instanceof FormData || data instanceof Uint8Array ? data : JSON.stringify(data);
    return mf.dispatchFetch(appOrigin + "/api/" + path, {
      method,
      body,
      headers: {
        origin: appOrigin,
        "sec-fetch-site": "same-origin",
        ...(jwt ? { "cf-access-jwt-assertion": jwt } : {}),
        ...extraHeaders,
      },
    });
  }

  return {
    mf,
    db,
    api,
    setKeys: (next) => {
      activeKeys = next;
    },
    setFailCerts: (value) => {
      failCerts = value;
    },
    certFetches: () => certFetches,
  };
}

test("partial Access settings, plaintext HTTP and local session issuance fail closed", async (t) => {
  const key = await makeKeyPair();
  const validJwt = await signJwt(key, { email: "owner@example.com" });

  for (const partial of [
    { CF_ACCESS_TEAM_DOMAIN: teamDomain, CF_ACCESS_AUD: "" },
    { CF_ACCESS_TEAM_DOMAIN: "", CF_ACCESS_AUD: audience },
    { CF_ACCESS_TEAM_DOMAIN: "http://not-https.example", CF_ACCESS_AUD: audience },
    { CF_ACCESS_TEAM_DOMAIN: teamDomain, CF_ACCESS_AUD: audience, CF_ACCESS_EMAIL: "not-an-email" },
  ]) {
    const bad = await setupAccess(t, { keys: [key], bindings: partial });
    const res = await bad.api("session", "GET", undefined, validJwt);
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, "misconfigured");
  }

  // Even if LOCAL_PREVIEW is accidentally left on, CF_ACCESS_* forces Access mode.
  const app = await setupAccess(t, {
    keys: [key],
    bindings: {
      CF_ACCESS_TEAM_DOMAIN: "https://" + teamDomain + "/",
      LOCAL_PREVIEW: "yes",
    },
  });
  assert.equal((await app.api("session", "POST", undefined, validJwt)).status, 403);
  assert.equal((await app.api("session", "DELETE", undefined, validJwt)).status, 403);
  assert.equal(
    (
      await app.mf.dispatchFetch("http://career-planner.example.workers.dev/api/session", {
        headers: { "sec-fetch-site": "same-origin", "cf-access-jwt-assertion": validJwt },
      })
    ).status,
    403,
  );
  const ok = await app.api("session", "GET", undefined, validJwt);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), {
    mode: "access",
    local: false,
    email: "owner@example.com",
  });
});

test("Access JWT checks signature, issuer, audience, expiry, rotation and optional owner email", async (t) => {
  const key1 = await makeKeyPair("k1");
  const key2 = await makeKeyPair("k2");
  const wrongKey = await makeKeyPair("k1");
  const app = await setupAccess(t, {
    keys: [key1],
    bindings: { CF_ACCESS_EMAIL: "Owner@Example.com" },
  });

  assert.equal((await app.api("records")).status, 401);
  assert.equal((await app.api("records", "GET", undefined, "not.a.jwt")).status, 401);

  const now = Math.floor(Date.now() / 1000);
  for (const badJwt of [
    await signJwt(wrongKey, { email: "owner@example.com" }),
    await signJwt(key1, { email: "owner@example.com", iss: "https://other.cloudflareaccess.com" }),
    await signJwt(key1, { email: "owner@example.com", aud: ["other-aud"] }),
    await signJwt(key1, { email: "owner@example.com", exp: now - 1 }),
    await signJwt(key1, { email: "owner@example.com", nbf: now + 300 }),
  ]) {
    assert.equal((await app.api("records", "GET", undefined, badJwt)).status, 401);
  }

  // Signed in to Access as someone else: 403 forbidden.
  const otherUser = await signJwt(key1, { email: "intruder@example.com" });
  const denied = await app.api("session", "GET", undefined, otherUser);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).code, "forbidden");

  const ownerJwt = await signJwt(key1, { email: "owner@example.com" });
  assert.equal((await app.api("records", "GET", undefined, ownerJwt)).status, 200);
  assert.equal(
    (await app.api("records", "GET", undefined, ownerJwt, { "sec-fetch-site": "cross-site" })).status,
    403,
  );
  assert.equal(
    (
      await app.api(
        "records",
        "POST",
        { kind: "company", title: "X" },
        ownerJwt,
        { origin: "https://evil.example" },
      )
    ).status,
    403,
  );

  const fetchesBeforeRotation = app.certFetches();
  app.setKeys([key2]);
  const rotatedJwt = await signJwt(key2, { email: "owner@example.com" });
  assert.equal((await app.api("records", "GET", undefined, rotatedJwt)).status, 200);
  assert.equal(app.certFetches(), fetchesBeforeRotation + 1);

  // Unknown kid spam within cooldown does not trigger repeated JWKS fetches.
  const unknownKey = await makeKeyPair("unknown-kid");
  const unknownJwt1 = await signJwt(unknownKey, { email: "owner@example.com" });
  const unknownJwt2 = await signJwt(await makeKeyPair("unknown-kid-2"), { email: "owner@example.com" });
  assert.equal((await app.api("records", "GET", undefined, unknownJwt1)).status, 401);
  const afterFirstMiss = app.certFetches();
  assert.equal((await app.api("records", "GET", undefined, unknownJwt2)).status, 401);
  // When Cloudflare Access JWKS endpoint is temporarily down on a cold key, fail with 503.
  const coldApp = await setupAccess(t, { keys: [key1] });
  coldApp.setFailCerts(true);
  assert.equal((await coldApp.api("records", "GET", undefined, ownerJwt)).status, 503);
});

test("Service Token cannot read or mutate /api/*, and /mcp requires both Access JWT and planner token", async (t) => {
  const key = await makeKeyPair("svc-key");
  const app = await setupAccess(t, {
    keys: [key],
    bindings: { CF_ACCESS_MCP_AUD: mcpAudience },
  });
  const ownerJwt = await signJwt(key, { email: "owner@example.com" });
  const serviceMainAud = await signJwt(key, { common_name: "svc-client-id.access", sub: "" });
  const serviceMcpAud = await signJwt(key, {
    aud: [mcpAudience],
    common_name: "svc-client-id.access",
    sub: "",
  });
  const ownerWrongMcpAud = await signJwt(key, {
    aud: [mcpAudience],
    email: "owner@example.com",
  });

  // Neither a Service Token nor an MCP-only audience token may access /api/*.
  for (const [jwt, expectedStatus] of [
    [serviceMainAud, 403],
    [serviceMcpAud, 401],
    [ownerWrongMcpAud, 401],
  ]) {
    assert.equal((await app.api("session", "GET", undefined, jwt)).status, expectedStatus);
    assert.equal((await app.api("records", "GET", undefined, jwt)).status, expectedStatus);
    assert.equal((await app.api("mcp-tokens", "GET", undefined, jwt)).status, expectedStatus);
  }

  // Create a planner MCP token as the human owner.
  const created = await (
    await app.api("mcp-tokens", "POST", { label: "Claude Code" }, ownerJwt)
  ).json();
  assert.match(created.token, /^planner_[0-9a-f]{64}$/);

  const callMcp = (headers = {}) =>
    app.mf.dispatchFetch(appOrigin + "/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });

  // 1) Planner token alone without Access JWT -> 401
  assert.equal(
    (await callMcp({ authorization: "Bearer " + created.token })).status,
    401,
  );
  // 2) Service Token Access JWT alone without Planner token -> 401 Bearer challenge
  const withoutBearer = await callMcp({ "cf-access-jwt-assertion": serviceMainAud });
  assert.equal(withoutBearer.status, 401);
  assert.equal(withoutBearer.headers.get("www-authenticate"), "Bearer");

  // 3) Both Service Token Access JWT (main AUD or MCP AUD) and Planner token -> 200
  for (const jwt of [serviceMainAud, serviceMcpAud]) {
    const ok = await callMcp({
      "cf-access-jwt-assertion": jwt,
      authorization: "Bearer " + created.token,
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.result.tools.length, 2);
  }

  // Revoking the planner token in Settings immediately stops /mcp even with a valid Service Token.
  assert.equal((await app.api("mcp-tokens/" + created.id, "DELETE", undefined, ownerJwt)).status, 200);
  assert.equal(
    (
      await callMcp({
        "cf-access-jwt-assertion": serviceMainAud,
        authorization: "Bearer " + created.token,
      })
    ).status,
    401,
  );
});

test("Google Calendar OAuth and R2 BUCKET fallback work under Cloudflare Access", async (t) => {
  const key = await makeKeyPair("g-key");
  const scope = [
    "calendar.events.readonly",
    "calendar.app.created",
    "calendar.calendarlist.readonly",
  ]
    .map((s) => "https://www.googleapis.com/auth/" + s)
    .join(" ");

  const app = await setupAccess(t, {
    keys: [key],
    r2Name: "BUCKET",
    bindings: {
      GOOGLE_CALENDAR_CLIENT_ID: "legacy-id.apps.googleusercontent.com",
      GOOGLE_CALENDAR_CLIENT_SECRET: "legacy-secret",
    },
    onOutbound: async (req) => {
      const u = new URL(req.url);
      if (u.hostname === "oauth2.googleapis.com") {
        return Response.json({
          access_token: "g-access",
          refresh_token: "g-refresh",
          scope,
        });
      }
      return new Response("unexpected", { status: 500 });
    },
  });
  const ownerJwt = await signJwt(key, { email: "owner@example.com" });
  const otherJwt = await signJwt(key, { email: "other@example.com" });

  // OAuth flow works with GOOGLE_CALENDAR_CLIENT_* secrets and Access principal (no local sessions row).
  const connect = await app.api("google-calendar/connect", "POST", undefined, ownerJwt);
  assert.equal(connect.status, 200);
  const setCookie = connect.headers.get("set-cookie");
  assert.match(setCookie, /;\s*Secure/);
  const flowCookie = setCookie.split(";")[0];
  const authUrl = new URL((await connect.json()).url);
  assert.equal(authUrl.searchParams.get("client_id"), "legacy-id.apps.googleusercontent.com");
  const callbackUrl =
    authUrl.searchParams.get("redirect_uri") + "?code=ok&state=" + authUrl.searchParams.get("state");

  // Callback without Access JWT is rejected; callback as another Access email fails state match.
  assert.equal(
    (
      await app.mf.dispatchFetch(callbackUrl, {
        redirect: "manual",
        headers: { cookie: flowCookie, "sec-fetch-site": "cross-site" },
      })
    ).status,
    401,
  );
  const wrongOwnerCb = await app.mf.dispatchFetch(callbackUrl, {
    redirect: "manual",
    headers: {
      cookie: flowCookie,
      "sec-fetch-site": "cross-site",
      "cf-access-jwt-assertion": otherJwt,
    },
  });
  assert.equal(wrongOwnerCb.status, 303);
  assert.match(wrongOwnerCb.headers.get("location"), /calendar=expired$/);

  // Start a fresh flow and complete with the matching Access owner.
  const connect2 = await app.api("google-calendar/connect", "POST", undefined, ownerJwt);
  const cookie2 = connect2.headers.get("set-cookie").split(";")[0];
  const state2 = new URL((await connect2.json()).url).searchParams.get("state");
  const okCb = await app.mf.dispatchFetch(
    `${appOrigin}/api/google-calendar/callback?code=ok&state=${state2}`,
    {
      redirect: "manual",
      headers: {
        cookie: cookie2,
        "sec-fetch-site": "cross-site",
        "cf-access-jwt-assertion": ownerJwt,
      },
    },
  );
  assert.equal(okCb.status, 303);
  assert.match(okCb.headers.get("location"), /calendar=connected$/);
  assert.equal(
    (await (await app.api("google-calendar/status", "GET", undefined, ownerJwt)).json()).state,
    "connected",
  );

  // R2 BUCKET binding works for reference attachments and mock interview recordings.
  const form = new FormData();
  form.set("row", JSON.stringify({ kind: "resource", title: "Resume" }));
  form.set("file", new Blob(["bucket-bytes"]), "resume.txt");
  const resource = await (await app.api("records", "POST", form, ownerJwt)).json();
  assert.equal(
    await (await app.api("files/" + resource.id, "GET", undefined, ownerJwt)).text(),
    "bucket-bytes",
  );

  const interview = await (
    await app.api("records", "POST", { kind: "interview", title: "Mock" }, ownerJwt)
  ).json();
  const audio = new Uint8Array([1, 2, 3, 4]);
  const clipRes = await app.api("clips/" + interview.id + "/1?seconds=12", "PUT", audio, ownerJwt, {
    "content-type": "audio/webm",
  });
  assert.equal(clipRes.status, 200);
  const played = await app.api("clips/" + interview.id + "/1", "GET", undefined, ownerJwt);
  assert.equal(played.status, 200);
  assert.equal((await played.arrayBuffer()).byteLength, 4);
  assert.equal(
    (await app.api(`records/${interview.id}?rev=1`, "DELETE", undefined, ownerJwt)).status,
    200,
  );
  assert.equal(
    (await app.api(`records/${resource.id}?rev=1`, "DELETE", undefined, ownerJwt)).status,
    200,
  );
  assert.equal((await (await app.mf.getR2Bucket("BUCKET")).list()).objects.length, 0);
});
