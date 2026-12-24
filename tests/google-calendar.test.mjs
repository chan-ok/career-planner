import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./harness.mjs";

const scope = ["calendar.events.readonly", "calendar.app.created", "calendar.calendarlist.readonly"]
  .map((name) => "https://www.googleapis.com/auth/" + name)
  .join(" ");
const meeting = (id, summary, start, more) => ({
  id,
  summary,
  start: { dateTime: start },
  end: { dateTime: new Date(Date.parse(start) + 3600000).toISOString() },
  ...more,
});

// An in-memory Google account. `dedicated` is the calendar the planner creates in it.
function account(owner = "owner@example.invalid") {
  return {
    owner,
    lists: [
      { id: "holidays", summary: "공휴일" },
      { id: owner, summary: owner, primary: true },
      { id: "work", summary: "Work", summaryOverride: "업무" },
    ],
    events: {
      primary: [meeting("p1", "치과", "2027-01-06T01:00:00Z")],
      work: [meeting("w1", "주간 회의", "2027-01-05T01:00:00Z")],
      holidays: [{ id: "h1", summary: "성인의 날", start: { date: "2027-01-11" }, end: { date: "2027-01-12" } }],
    },
    dedicated: new Map(),
  };
}

async function connected(t) {
  // Calendars in `broken` answer with the given status.
  const google = { user: account(), broken: new Map(), revoked: false, calls: [] };
  async function provider(req) {
    const url = new URL(req.url);
    const path = decodeURIComponent(url.pathname).replace("/calendar/v3", "");
    const { user } = google;
    google.calls.push(req.method + " " + path);
    if (url.hostname === "oauth2.googleapis.com") {
      const code = new URLSearchParams(await req.text()).has("code");
      return google.revoked && !code
        ? Response.json({ error: "invalid_grant" }, { status: 400 })
        : Response.json({ access_token: "access", scope, ...(code && { refresh_token: "refresh" }) });
    }
    if (path === "/users/me/calendarList/primary") return Response.json({ id: user.owner });
    if (path === "/users/me/calendarList") {
      assert.equal(url.searchParams.get("minAccessRole"), "reader");
      assert.ok(Number(url.searchParams.get("maxResults")) <= 250);
      const [first, ...rest] = user.lists;
      return Response.json(
        url.searchParams.has("pageToken") ? { items: rest } : { items: [first], nextPageToken: "two" },
      );
    }
    if (path === "/calendars" && req.method === "POST") {
      user.lists.push({ id: "dedicated", summary: "Career Planner" });
      return Response.json({ id: "dedicated" });
    }
    const [, calendar, id] = path.match(/^\/calendars\/([^/]+)\/events(?:\/(.+))?$/) ?? [];
    if (google.broken.has(calendar)) return new Response(null, { status: google.broken.get(calendar) });
    if (calendar !== "dedicated")
      return req.method === "GET" && user.events[calendar]
        ? Response.json({ items: user.events[calendar] })
        : new Response(null, { status: 404 });
    if (!user.lists.some((list) => list.id === "dedicated")) return new Response(null, { status: 404 });
    if (req.method === "GET") return Response.json({ items: [...user.dedicated.values()] });
    if (req.method === "DELETE") {
      user.dedicated.delete(id);
      return new Response(null, { status: 204 });
    }
    const data = await req.json();
    const key = id ?? data.id;
    user.dedicated.set(key, { ...data, id: key, etag: '"1"' });
    return Response.json(data);
  }
  const { send, login, mf } = await setup(t, true, "", provider, {
    GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "unit-test-secret",
  });
  await login();
  async function connect() {
    const res = await send("google-calendar/connect", "POST");
    const url = new URL((await res.json()).url);
    const back = await mf.dispatchFetch(
      url.searchParams.get("redirect_uri") + "?code=unit&state=" + url.searchParams.get("state"),
      {
        redirect: "manual",
        headers: { cookie: res.headers.get("set-cookie").split(";")[0], "sec-fetch-site": "cross-site" },
      },
    );
    assert.match(back.headers.get("location"), /calendar=connected/);
  }
  await connect();
  const post = (path, body) => send("google-calendar/" + path, "POST", body);
  return {
    google,
    connect,
    post,
    db: await mf.getD1Database("DB"),
    status: async () => (await send("google-calendar/status")).json(),
    calendars: async () => (await send("google-calendar/calendars")).json(),
    settings: (body) => post("settings", body),
    sync: (more) => post("sync", { confirmed: true, month: "2027-01", zone: "Asia/Tokyo", ...more }),
    // Returns how many requests the scheduled run sent to Google.
    tick: async (time = "2027-01-10T00:00:00Z") => {
      const before = google.calls.length;
      const worker = await mf.getWorker();
      await worker.scheduled({ cron: "*/5 * * * *", scheduledTime: new Date(time) });
      return google.calls.length - before;
    },
    event: async (title, date = "2027-01-20") =>
      (await send("records", "POST", { kind: "event", title, date })).json(),
  };
}
const titles = ({ events }) => events.map(({ title, calendar }) => (calendar ? calendar + "/" : "") + title);
const sent = ({ user }) => [...user.dedicated.values()].map(({ summary }) => summary).sort();
const reason = async (res) => (await res.json()).message;

test("the chosen calendars are read with their names, the planner's own calendar never", async (t) => {
  const { google, post, status, calendars, settings, sync, event } = await connected(t);
  await event("면접");
  assert.deepEqual((await status()).calendars, [{ id: "primary" }]);
  await sync();
  assert.deepEqual(titles(await status()), ["치과"]);

  const list = await calendars();
  assert.deepEqual(list, {
    limit: 10,
    calendars: [
      { id: "primary", selected: true },
      { id: "holidays", name: "공휴일", selected: false },
      { id: "work", name: "업무", selected: false },
    ],
  });
  for (const chosen of ["work", ["unknown"], ["dedicated"], [""], [7], Array(11).fill("work")])
    assert.equal((await settings({ calendars: chosen })).status, 400, JSON.stringify(chosen));

  // The same meeting on two calendars is one meeting. A repeated meeting is not.
  google.user.events.primary.push(
    meeting("p2", "합동 면담", "2027-01-07T01:00:00Z", { iCalUID: "shared" }),
    meeting("p3", "합동 면담", "2027-01-08T01:00:00Z", { iCalUID: "shared" }),
  );
  google.user.events.work.push(meeting("w2", "합동 면담", "2027-01-07T01:00:00Z", { iCalUID: "shared" }));
  const saved = await settings({ calendars: ["work", "primary"] });
  assert.equal(saved.status, 200);
  assert.deepEqual((await saved.json()).calendars, [{ id: "primary" }, { id: "work", name: "업무" }]);
  const result = await (await sync()).json();
  assert.deepEqual(titles(result), ["업무/주간 회의", "치과", "합동 면담", "합동 면담"]);
  assert.deepEqual(result.unread, []);
  assert.deepEqual(titles(await status()), titles(result));
  assert.doesNotMatch(JSON.stringify([list, result, await status()]), /example\.invalid/);

  // A calendar that is no longer chosen disappears at once and is not requested again.
  await settings({ calendars: [] });
  assert.deepEqual((await status()).events, []);
  google.calls.length = 0;
  await sync();
  assert.deepEqual((await status()).events, []);
  assert.deepEqual(
    google.calls.filter((call) => /^GET \/calendars\/(?!dedicated)/.test(call)),
    [],
  );
  assert.deepEqual(sent(google), ["면접"]);
  assert.equal((await post("calendars", {})).status, 404);
});

test("one unreadable calendar keeps its last events and does not stop the rest", async (t) => {
  const { google, status, settings, sync, event } = await connected(t);
  await settings({ calendars: ["primary", "work"] });
  await sync();
  google.broken.set("work", 404);
  google.user.events.primary = [meeting("p9", "새 약속", "2027-01-09T01:00:00Z")];
  await event("면접");
  const partly = await sync();
  assert.equal(partly.status, 200);
  assert.deepEqual((await partly.json()).unread, ["업무"]);
  assert.deepEqual(titles(await status()), ["업무/주간 회의", "새 약속"]);
  assert.deepEqual((await status()).unread, ["업무"]);
  assert.deepEqual(sent(google), ["면접"]);

  // When nothing could be read, the last events stay and nothing is sent.
  await event("과제");
  const before = await status();
  google.broken.set("primary", 404);
  assert.equal(await reason(await sync()), "calendars");
  google.broken.set("primary", 503);
  assert.equal(await reason(await sync()), "google");
  assert.deepEqual(await status(), before);
  assert.deepEqual(sent(google), ["면접"]);

  // Kept events must belong to the new range.
  google.broken.delete("primary");
  await sync({ month: "2027-06" });
  assert.deepEqual(titles(await status()), []);
  google.broken.clear();
  await sync();
  assert.deepEqual((await status()).unread, []);
});

test("automatic sync starts with a confirmed one and follows the user's month", async (t) => {
  const { google, status, settings, sync, tick, event } = await connected(t);
  await event("면접");
  assert.equal((await status()).auto, false);
  assert.equal(await tick(), 0);
  for (const wrong of [{ auto: true }, { auto: true, confirmed: true, zone: "Asia/Tokyo" }, {}, null])
    assert.equal((await settings(wrong)).status, 400, JSON.stringify(wrong));
  assert.equal((await sync({ auto: true, confirmed: false })).status, 400);
  assert.equal((await sync({ auto: true, zone: "Nowhere/City" })).status, 400);
  google.broken.set("primary", 503);
  assert.equal((await sync({ auto: true })).status, 502);
  google.broken.clear();
  assert.equal((await status()).auto, false);

  const on = await sync({ auto: true });
  assert.equal(on.status, 200);
  assert.equal((await on.json()).auto, true);
  await event("과제");
  assert.ok((await tick("2026-12-31T15:30:00Z")) > 0);
  const synced = await status();
  assert.equal(synced.month, "2027-01"); // Already January in Tokyo.
  assert.equal(synced.plan.added, 0);
  assert.deepEqual(titles(synced), ["치과"]);
  assert.deepEqual(sent(google), ["과제", "면접"]);

  // The schedule keeps the time zone of the last sync the user started.
  await sync({ zone: "Europe/London" });
  await tick("2026-12-31T15:30:00Z");
  assert.equal((await status()).month, "2026-12");

  assert.equal((await (await settings({ auto: false })).json()).auto, false);
  assert.equal(await tick(), 0);
  await sync();
  assert.equal((await status()).auto, false);
});

test("a failed automatic run gives its reason, keeps the events and recovers", async (t) => {
  const { google, connect, status, sync, tick } = await connected(t);
  await sync({ auto: true });
  const good = await status();
  assert.equal(good.autoIssue, null);
  google.broken.set("primary", 503);
  await tick();
  assert.deepEqual(await status(), { ...good, autoIssue: "google" });
  google.broken.clear();
  await tick();
  assert.equal((await status()).autoIssue, null);

  // Without permission there is nothing to retry until the user reconnects.
  google.revoked = true;
  await tick();
  assert.equal((await status()).state, "reconnect");
  assert.equal(await tick(), 0);
  google.revoked = false;
  await connect();
  assert.equal((await status()).auto, true);
  assert.deepEqual((await status()).events, []);
  await tick();
  assert.deepEqual(titles(await status()), ["치과"]);
});

test("automatic sync asks again before it writes to another account or a new calendar", async (t) => {
  const { google, connect, status, sync, tick, event } = await connected(t);
  // Nothing to send yet, so the first account has no planner calendar.
  await sync({ auto: true });
  await event("면접");
  google.user = account("other@example.invalid");
  await connect();
  await tick();
  assert.equal((await status()).autoIssue, "confirm");
  assert.deepEqual((await status()).events, []);
  assert.deepEqual(sent(google), []);
  await sync();
  assert.equal((await status()).autoIssue, null);
  await event("과제");
  await tick();
  assert.deepEqual(sent(google), ["과제", "면접"]);

  // The user deleted the planner calendar in Google.
  google.user.lists = google.user.lists.filter(({ id }) => id !== "dedicated");
  google.user.dedicated.clear();
  await tick();
  assert.equal((await status()).autoIssue, "confirm");
  assert.deepEqual(sent(google), []);
  assert.equal((await sync()).status, 200);
  assert.deepEqual(sent(google), ["과제", "면접"]);
  await tick();
  assert.equal((await status()).autoIssue, null);
});

test("a run waits for the one in progress; disconnecting clears every choice", async (t) => {
  const { db, connect, post, status, settings, sync, tick } = await connected(t);
  await settings({ calendars: ["work"] });
  await sync({ auto: true });
  const lease = (until) => db.prepare("UPDATE calendar_link SET lease='other',until_ms=?").bind(until).run();
  await lease(Date.now() + 60000);
  assert.equal(await tick(), 0);
  assert.equal(await reason(await sync()), "busy");
  assert.equal((await status()).autoIssue, null);
  await lease(0);
  assert.ok((await tick()) > 0);

  assert.equal((await post("disconnect")).status, 200);
  assert.equal(await tick(), 0);
  await connect();
  const fresh = await status();
  assert.equal(fresh.auto, false);
  assert.deepEqual(fresh.calendars, [{ id: "primary" }]);
});
