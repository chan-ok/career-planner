// Starts the local server. Cloudflare runs the schedule in wrangler.jsonc after deployment,
// but `wrangler dev` does not, so this asks the server to run it every five minutes.
import { spawn } from "node:child_process";

const cron = "*/5 * * * *";
const schedule =
  "http://127.0.0.1:8791/cdn-cgi/local/scheduled?cron=" + encodeURIComponent(cron);
const server = spawn(
  "wrangler",
  [
    ...["dev", "--local", "--ip", "127.0.0.1", "--port", "8791"],
    ...["--persist-to", ".wrangler/state", "--var", "LOCAL_PREVIEW:yes"],
    "--show-interactive-dev-session=false",
  ],
  { stdio: "inherit", shell: process.platform === "win32" },
);

setInterval(() => {
  // A run that the server misses while it starts or stops is made up for by the next one.
  fetch(schedule)
    .then((response) => response.text())
    .catch(() => {});
}, 5 * 60 * 1000);

// Ctrl+C reaches Wrangler too, so only wait until it has stopped.
process.on("SIGINT", () => {});
process.on("SIGTERM", () => server.kill());
server.on("exit", (code) => process.exit(code ?? 1));
