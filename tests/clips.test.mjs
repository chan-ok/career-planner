import test from "node:test";
import assert from "node:assert/strict";
import { setup, origin } from "./harness.mjs";

const text = "0123456789";
async function room(t) {
  const app = await setup(t);
  await app.login();
  const add = async (row) => (await app.send("records", "POST", row)).json();
  const row = await add({ kind: "interview", title: "모의 면접", answer: "1. 질문\n답변" });
  const clip = (method, path = "", body, headers = {}, id = row.id) =>
    app.mf.dispatchFetch(`${origin}/api/clips/${id}${path && "/" + path}`, {
      method,
      body,
      headers: { ...app.headers(), ...headers },
    });
  const put = (turn, value = text, mime = "audio/webm;codecs=opus", id = row.id) =>
    clip("PUT", turn, value, { "content-type": mime }, id);
  const stored = async () => (await (await app.mf.getR2Bucket("FILES")).list()).objects.length;
  return { ...app, add, row, clip, put, stored };
}

test("recordings are kept per answer and listed in order", async (t) => {
  const { put, clip } = await room(t);
  assert.deepEqual(await (await clip("GET")).json(), []);
  assert.equal((await put("2?seconds=95")).status, 200);
  assert.equal((await put("1", "short", "audio/mp4")).status, 200);
  assert.deepEqual(await (await clip("GET")).json(), [
    { turn: 1, mime: "audio/mp4", size: 5, seconds: null },
    { turn: 2, mime: "audio/webm", size: 10, seconds: 95 },
  ]);
});

test("a recording can be played from any position", async (t) => {
  const { put, clip } = await room(t);
  await put("1");
  const whole = await clip("GET", "1");
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get("content-type"), "audio/webm");
  assert.equal(whole.headers.get("accept-ranges"), "bytes");
  assert.equal(whole.headers.get("cache-control"), "no-store");
  assert.equal(await whole.text(), text);
  for (const [range, part, position] of [
    ["bytes=2-4", "234", "bytes 2-4/10"],
    ["bytes=7-", "789", "bytes 7-9/10"],
    ["bytes=-3", "789", "bytes 7-9/10"],
    ["bytes=8-99", "89", "bytes 8-9/10"],
  ]) {
    const res = await clip("GET", "1", undefined, { range });
    assert.equal(res.status, 206, range);
    assert.equal(res.headers.get("content-range"), position);
    assert.equal(await res.text(), part);
  }
  for (const range of ["bytes=10-", "bytes=-0"]) {
    const res = await clip("GET", "1", undefined, { range });
    assert.equal(res.status, 416, range);
    assert.equal(res.headers.get("content-range"), "bytes */10");
  }
  // Ranges the server does not support are ignored, not rejected.
  for (const range of ["items=0-1", "bytes=0-1,4-5", "bytes=-"]) {
    const res = await clip("GET", "1", undefined, { range });
    assert.equal(res.status, 200, range);
    assert.equal(await res.text(), text);
  }
  assert.equal((await clip("GET", "2")).status, 404);
});

test("saving the same answer again replaces its recording", async (t) => {
  const { put, clip, stored } = await room(t);
  await put("1");
  await put("1", "again");
  assert.equal(await (await clip("GET", "1")).text(), "again");
  assert.equal((await (await clip("GET")).json()).length, 1);
  assert.equal(await stored(), 1);
});

test("only audio of a saved interview is accepted", async (t) => {
  const { add, put, clip, stored } = await room(t);
  const company = await add({ kind: "company", title: "가상 기업" });
  assert.equal((await put("1", text, "audio/webm", company.id)).status, 404);
  assert.equal((await put("1", text, "audio/webm", crypto.randomUUID())).status, 404);
  assert.equal((await clip("GET", "", undefined, {}, company.id)).status, 404);
  for (const [turn, value, mime] of [
    ["1", text, "text/html"],
    ["1", "", "audio/webm"],
    ["0", text, "audio/webm"],
    ["61", text, "audio/webm"],
    ["1?seconds=-1", text, "audio/webm"],
    ["1?seconds=soon", text, "audio/webm"],
  ])
    assert.equal((await put(turn, value, mime)).status, 400, [turn, mime].join(" "));
  assert.equal((await put("1", new Uint8Array(8 * 1024 * 1024 + 1))).status, 413);
  assert.equal((await clip("POST", "1", text)).status, 404);
  assert.equal(await stored(), 0);
});

test("deleting an interview deletes its recordings", async (t) => {
  const { send, row, put, clip, stored } = await room(t);
  await put("1");
  await put("2");
  assert.equal(await stored(), 2);
  assert.equal((await send(`records/${row.id}?rev=1`, "DELETE")).status, 200);
  assert.equal(await stored(), 0);
  assert.equal((await clip("GET")).status, 404);
  assert.equal((await put("1")).status, 404);
  assert.equal(await stored(), 0);
});

test("an interrupted delete keeps the recording list so it can be retried", async (t) => {
  const { send, mf, headers, row, put, clip, stored } = await room(t);
  await put("1");
  const worker = (await import("../worker/index.js")).default;
  const path = `records/${row.id}?rev=1`;
  const failed = await worker.fetch(
    new Request(origin + "/api/" + path, { method: "DELETE", headers: headers() }),
    {
      LOCAL_PREVIEW: "yes",
      DB: await mf.getD1Database("DB"),
      FILES: {
        delete: async () => {
          throw Error("unavailable");
        },
      },
    },
  );
  assert.equal(failed.status, 503);
  assert.equal((await (await clip("GET")).json()).length, 1);
  assert.equal((await put("2")).status, 409);
  assert.equal((await send(path, "DELETE")).status, 200);
  assert.equal(await stored(), 0);
});

test("a recording that arrives during deletion is not left behind", async (t) => {
  const { mf, headers, row, put, stored } = await room(t);
  const worker = (await import("../worker/index.js")).default;
  const DB = await mf.getD1Database("DB");
  let late;
  const deleted = await worker.fetch(
    new Request(origin + `/api/records/${row.id}?rev=1`, { method: "DELETE", headers: headers() }),
    {
      LOCAL_PREVIEW: "yes",
      FILES: await mf.getR2Bucket("FILES"),
      DB: {
        prepare: (sql) => DB.prepare(sql),
        batch: async (statements) => {
          late = (await put("1")).status;
          return DB.batch(statements);
        },
      },
    },
  );
  assert.equal(deleted.status, 200);
  assert.equal(late, 409);
  assert.equal(await stored(), 0);
  assert.equal((await DB.prepare("SELECT * FROM interview_clips").all()).results.length, 0);
});
