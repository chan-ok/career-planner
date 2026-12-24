import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { Miniflare, FormData, convertV4MiniflareOptions } from "miniflare";
export const origin = "http://127.0.0.1:8791";
export async function setup(t, enabled = true, key = "", outboundService, extra = {}) {
  assert.ok(existsSync("worker/index.js"), "Worker entry required");
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "local",
          outboundService,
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
          ].map((path) => ({
            type: "ESModule",
            path,
          })),
          compatibilityDate: "2026-05-01",
          d1Databases: ["DB"],
          r2Buckets: ["FILES"],
          bindings: enabled
            ? { LOCAL_PREVIEW: "yes", OPENAI_API_KEY: key, ...extra }
            : {},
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
  let cookie = "";
  async function send(path = "", method = "GET", data, headers = {}) {
    const body = data instanceof FormData ? data : JSON.stringify(data);
    return mf.dispatchFetch(origin + "/api/" + path, {
      method,
      body,
      headers: { origin, cookie, "sec-fetch-site": "same-origin", ...headers },
    });
  }
  const login = async () => {
    const res = await send("session", "POST");
    assert.equal(res.status, 200);
    cookie = res.headers.get("set-cookie").split(";")[0];
  };
  return {
    send,
    login,
    mf,
    headers: () => ({ origin, cookie, "sec-fetch-site": "same-origin" }),
  };
}
