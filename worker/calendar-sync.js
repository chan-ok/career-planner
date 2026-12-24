import { isActiveJob } from "../src/stages.js";
import { sha256 } from "./hash.js";
const base = "https://www.googleapis.com/calendar/v3/";
const day = 86400000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const validId = (id) =>
  typeof id === "string" && id.length > 0 && id.length < 1024 && id !== "." && id !== "..";
const eventsPath = (id) => "calendars/" + encodeURIComponent(id) + "/events";
const reasons = { 401: "reconnect", 404: "missing", 429: "quota" };

function provider(access) {
  return async (path, method = "GET", data, etag) => {
    const res = await fetch(base + path, {
      method,
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: {
        authorization: `Bearer ${access}`,
        ...(data ? { "content-type": "application/json" } : {}),
        ...(etag ? { "if-match": etag } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw Error(reasons[res.status] ?? "google");
    }
    return res.status === 204 ? null : res.json();
  };
}
async function pages(call, path, params) {
  const items = [];
  const query = new URLSearchParams({ maxResults: "1000", ...params });
  for (let i = 0; i < 12; i++) {
    const page = await call(path + "?" + query);
    if (!Array.isArray(page.items)) throw Error("invalid response");
    items.push(...page.items.filter((item) => item.status !== "cancelled"));
    if (!page.nextPageToken) return items;
    query.set("pageToken", page.nextPageToken);
  }
  throw Error("quota");
}
// The calendars this account can read. The main one is only called "primary",
// because its id is the user's email address.
export async function listCalendars(access) {
  const items = await pages(provider(access), "users/me/calendarList", {
    maxResults: "250",
    minAccessRole: "reader",
    showHidden: "true",
    fields: "nextPageToken,items(id,summary,summaryOverride,primary)",
  });
  return items
    .filter(({ id }) => validId(id))
    .sort((a, b) => !!b.primary - !!a.primary)
    .map(({ id, primary, summary, summaryOverride }) =>
      primary ? { id: "primary" } : { id, name: (summaryOverride || summary || id).slice(0, 120) },
    );
}
// Convert instants to the requesting browser's civil dates. Google all-day ends are exclusive.
function occurrences(items, { calendar, from, until, zone, meetings }) {
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const rows = [];
  const seen = new Set();
  for (const item of items) {
    if (!item.start || !item.end || !validId(item.id) || seen.has(item.id)) continue;
    seen.add(item.id);
    const first = item.start.date || fmt.format(new Date(item.start.dateTime));
    // The same meeting on two calendars is shown once, under the first of them.
    const meeting = (item.iCalUID || item.id) + " " + first;
    if (!meetings.has(meeting)) meetings.set(meeting, calendar);
    else if (meetings.get(meeting) !== calendar) continue;
    const last = item.end.date
      ? iso(Date.parse(item.end.date) - day)
      : fmt.format(new Date(Date.parse(item.end.dateTime) - 1)).slice(0, 10);
    const start = first.slice(0, 10);
    for (
      let d = start < from ? from : start;
      d < until && d <= last;
      d = iso(Date.parse(d) + day)
    )
      rows.push({
        date: d,
        time: d === start ? first.slice(11, 16) : "",
        title: typeof item.summary === "string" ? item.summary.slice(0, 240) : "",
        calendar,
      });
  }
  return rows;
}
// Reads the chosen calendars from the month before `month` to the month after it.
// An unreadable calendar must not hide the others: it keeps the events of its last read.
async function incoming(call, { month, zone, sources, previous }) {
  const pivot = new Date(month + "-01T00:00:00Z");
  const at = (months, date) =>
    Date.UTC(pivot.getUTCFullYear(), pivot.getUTCMonth() + months, date);
  const from = iso(at(-1, 1)),
    until = iso(at(2, 1));
  const reads = await Promise.allSettled(
    sources.map(({ id }) =>
      pages(call, eventsPath(id), {
        singleEvents: "true",
        showDeleted: "false",
        timeZone: zone,
        timeMin: new Date(at(-1, 0)).toISOString(),
        timeMax: new Date(at(2, 2)).toISOString(),
        fields: "nextPageToken,items(id,iCalUID,status,summary,start,end)",
      }),
    ),
  );
  const failures = reads.flatMap(({ reason }) => reason?.message ?? []);
  if (failures.includes("reconnect")) throw Error("reconnect");
  if (failures.length && failures.length === sources.length)
    throw Error(failures.find((reason) => reason !== "missing") ?? "calendars");
  const meetings = new Map();
  const unread = [];
  const events = reads.flatMap(({ value }, i) => {
    const { id } = sources[i];
    const calendar = id === "primary" ? undefined : id;
    if (value) return occurrences(value, { calendar, from, until, zone, meetings });
    unread.push(id);
    return (previous.events ?? []).filter(
      (row) => row.calendar === calendar && row.date >= from && row.date < until,
    );
  });
  if (events.length > 3000) throw Error("many");
  events.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  return { events, unread };
}
function payload(record, zone, marker) {
  const { title, kind, date, time, company } = record;
  const summary = [
    kind === "offer" ? "[내정 회신]" : kind === "job" ? "[마감]" : "",
    company,
    title,
  ]
    .filter(Boolean)
    .join(" ");
  const next = Date.parse(date + "T" + (time || "00:00") + ":00Z") + (time ? 3600000 : day);
  const start = time ? { dateTime: date + "T" + time + ":00", timeZone: zone } : { date };
  const end = time
    ? { dateTime: new Date(next).toISOString().slice(0, 19), timeZone: zone }
    : { date: iso(next) };
  return {
    summary,
    start,
    end,
    visibility: "private",
    extendedProperties: { private: { planner: marker } },
  };
}
function sameDate(expected, actual, zone) {
  if (!actual) return false;
  if (expected.date) return actual.date === expected.date;
  if (!actual.dateTime) return false;
  if (actual.dateTime === expected.dateTime) return actual.timeZone === zone;
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(new Date(actual.dateTime));
  return local.replace(" ", "T") === expected.dateTime;
}
export function validOptions(opts) {
  if (
    opts?.confirmed !== true ||
    !/^\d{4}-(0[1-9]|1[012])$/.test(opts.month) ||
    ![undefined, true].includes(opts.auto) ||
    typeof opts.zone !== "string" ||
    opts.zone.length > 80
  )
    return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: opts.zone });
    return true;
  } catch {
    return false;
  }
}
// The export manifest belongs to this local connection. Only identifiers
// and fingerprints of the fields actually sent to Google are retained.
async function outgoing(db) {
  const { results } = await db
    .prepare(
      "SELECT id, data FROM records WHERE json_extract(data,'$.kind') IN ('job','event') ORDER BY id",
    )
    .all();
  const desired = new Map();
  for (const { id, data } of results) {
    const record = JSON.parse(data);
    if (record.removing || (record.kind === "job" && !isActiveJob(record))) continue;
    const key = id.replaceAll("-", "");
    if (record.date) desired.set("cp" + key, record);
    if (
      record.kind === "job" &&
      record.stage === "내정" &&
      record.offerDate &&
      (!record.offerDecision || record.offerDecision === "검토 중")
    )
      desired.set("co" + key, { ...record, kind: "offer", date: record.offerDate, time: "" });
  }
  const entries = await Promise.all(
    [...desired].map(async ([key, row]) => [
      key,
      await sha256(
        JSON.stringify([row.kind, row.title, row.company || "", row.date, row.time || ""]),
      ),
    ]),
  );
  return { desired, manifest: Object.fromEntries(entries) };
}

export async function exportPlan(db, snapshot) {
  const { manifest } = await outgoing(db);
  const previous = snapshot.manifest || {};
  const ids = Object.keys(manifest);
  return {
    added: ids.filter((id) => !Object.hasOwn(previous, id)).length,
    updated: ids.filter((id) => Object.hasOwn(previous, id) && previous[id] !== manifest[id])
      .length,
    removed: Object.keys(previous).filter((id) => !Object.hasOwn(manifest, id)).length,
    version: await sha256(JSON.stringify(manifest)),
    unknown: !!snapshot.month && !snapshot.manifest,
  };
}
// `previous` is the snapshot of the last sync, `sources` the calendars to read.
export async function synchronize(db, access, options, lease, progress) {
  const { month, zone, version, previous, automatic } = options;
  const { desired, manifest } = await outgoing(db);
  if (version && version !== (await sha256(JSON.stringify(manifest)))) throw Error("stale");
  const call = provider(access);
  const primary = await call("users/me/calendarList/primary");
  if (!validId(primary.id)) throw Error("google");
  const account = await sha256(primary.id);
  // Only the user can start sending records to an account.
  if (automatic && previous.account !== account) throw Error("confirm");
  const result = { month, ...(await incoming(call, options)), account, manifest };
  const check = async () => {
    if (
      !(await db
        .prepare("SELECT id FROM calendar_link WHERE lease=? AND until_ms>?")
        .bind(lease, Date.now() + 17000)
        .first())
    )
      throw Error("busy");
  };
  let target = await db
    .prepare("SELECT * FROM calendar_targets WHERE account=?")
    .bind(account)
    .first();
  let existing = [];
  if (target) {
    if (target.target === primary.id || target.target === "primary" || !validId(target.target))
      throw Error("google");
    try {
      existing = await pages(call, eventsPath(target.target), {
        privateExtendedProperty: "planner=" + target.marker,
        showDeleted: "false",
        fields:
          "nextPageToken,items(id,etag,status,summary,start,end,extendedProperties,attendees,recurrence)",
      });
    } catch (e) {
      if (e.message !== "missing") throw e;
      // The user deleted the planner's calendar in Google. Make a new one only on request.
      if (automatic) throw Error("confirm");
      await db.prepare("DELETE FROM calendar_targets WHERE account=?").bind(account).run();
      target = null;
    }
  }
  if (!target) {
    if (!desired.size) return result;
    await check();
    const cal = await call("calendars", "POST", {
      summary: "Career Planner",
      timeZone: zone,
    });
    if (!validId(cal.id) || cal.id === primary.id || cal.id === "primary") throw Error("google");
    target = { target: cal.id, marker: crypto.randomUUID() };
    await db
      .prepare("INSERT INTO calendar_targets VALUES(?,?,?)")
      .bind(account, target.target, target.marker)
      .run();
  }
  const path = eventsPath(target.target);
  for (const item of existing) {
    if (
      !/^c[po][a-f0-9]{32}$/.test(item.id) ||
      item.extendedProperties?.private?.planner !== target.marker
    )
      continue;
    if (!item.etag || item.attendees?.length || item.recurrence?.length) throw Error("conflict");
    const source = desired.get(item.id);
    const endpoint = path + "/" + item.id + "?sendUpdates=none";
    if (source) {
      const data = payload(source, zone, target.marker);
      desired.delete(item.id);
      if (
        item.summary === data.summary &&
        sameDate(data.start, item.start, zone) &&
        sameDate(data.end, item.end, zone)
      )
        continue;
      await check();
      await call(endpoint, "PUT", data, item.etag);
    } else {
      await check();
      await call(endpoint, "DELETE", undefined, item.etag);
    }
    progress.changed++;
  }
  for (const [id, record] of desired) {
    await check();
    await call(path + "?sendUpdates=none", "POST", {
      id,
      ...payload(record, zone, target.marker),
    });
    progress.changed++;
  }
  return result;
}
