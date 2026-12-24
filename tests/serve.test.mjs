import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

test("the local server runs the schedule that Cloudflare runs after deployment", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "planner-serve-"));
  t.after(() => rmSync(dir, { recursive: true }));
  // Stands in for Wrangler: shows its arguments and keeps running until it is stopped.
  writeFileSync(
    path.join(dir, "wrangler"),
    `#!${process.execPath}\nconsole.log("args " + process.argv.slice(2).join(" ")); setTimeout(() => {}, 1e6);`,
    { mode: 0o755 },
  );
  // Shows the requests instead of sending them, and makes the interval short.
  const clock = path.join(dir, "clock.mjs");
  writeFileSync(
    clock,
    `globalThis.fetch = async (url) => (console.log("call " + url), new Response());
    const wait = setInterval;
    globalThis.setInterval = (run, ms) => (console.log("every " + ms), wait(run, 20));`,
  );
  const child = spawn(process.execPath, ["--import", pathToFileURL(clock).href, "scripts/serve.mjs"], {
    env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let output = "";
  for await (const chunk of child.stdout) {
    output += chunk;
    if (output.includes("args ") && output.split("call ").length > 2) child.kill();
  }
  if (child.exitCode === null && child.signalCode === null) await once(child, "exit");

  assert.match(output, /args dev --local --ip 127\.0\.0\.1 --port 8791 .*LOCAL_PREVIEW:yes/);
  assert.match(output, /every 300000/);
  const { triggers } = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
  assert.deepEqual(triggers.crons, ["*/5 * * * *"]);
  assert.ok(
    output.includes(
      "call http://127.0.0.1:8791/cdn-cgi/local/scheduled?cron=" + encodeURIComponent(triggers.crons[0]),
    ),
  );
});
