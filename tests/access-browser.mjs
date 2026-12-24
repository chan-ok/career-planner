import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

// Run after npm run build. Exercises the Cloudflare Access UI (direct entry,
// account menu, remote MCP headers, Worker secret guide, Japanese labels, and
// 401/403 fallback screens) over intercepted HTTPS without external traffic.
const base = new URL("../dist/", import.meta.url);
const tokens = [];
const sentBodies = [];
let sessionResponse = {
  status: 200,
  json: { mode: "access", local: false, email: "owner@example.com" },
};
let recordsStatus = 200;

const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({ viewport: { width: 1320, height: 900 } });
p.setDefaultTimeout(6000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));

await p.route("**/*", async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const path = url.pathname;
  if (url.hostname !== "planner.test") return route.abort();
  if (req.postData()) sentBodies.push(req.postData());
  if (path === "/cdn-cgi/access/logout") {
    return route.fulfill({
      status: 200,
      contentType: "text/plain",
      body: "logged-out",
    });
  }
  if (path === "/api/session") {
    return route.fulfill({
      status: sessionResponse.status,
      json: sessionResponse.json,
    });
  }
  if (path === "/api/google-calendar/status") {
    return route.fulfill({ json: { state: "unconfigured", events: [] } });
  }
  if (path === "/api/interview-status") {
    return route.fulfill({ json: { configured: false } });
  }
  if (path === "/api/mcp-tokens") {
    if (req.method() === "GET") return route.fulfill({ json: tokens });
    if (req.method() === "POST") {
      const { label, scope, sensitive, days } = JSON.parse(req.postData() || "{}");
      const token = "planner_" + String(tokens.length + 1).padStart(64, "a");
      const now = Date.now();
      const created = {
        id: "hash-" + (tokens.length + 1),
        label, scope, sensitive, expires: now + days * 86400000,
        created: now,
        used: null,
      };
      tokens.push(created);
      return route.fulfill({ status: 201, json: { ...created, token } });
    }
  }
  if (path === "/api/records") {
    if (recordsStatus !== 200) {
      return route.fulfill({
        status: recordsStatus,
        json: { mode: "access", message: "Cloudflare Access 로그인이 필요합니다." },
      });
    }
    return route.fulfill({ json: [] });
  }
  const file = path.includes(".") ? path.slice(1) : "index.html";
  try {
    return await route.fulfill({
      body: readFileSync(new URL(file, base)),
      contentType: file.endsWith(".js")
        ? "text/javascript"
        : file.endsWith(".css")
          ? "text/css"
          : file.endsWith(".html")
            ? "text/html"
            : "image/svg+xml",
    });
  } catch {
    return route.fulfill({ status: 404 });
  }
});

try {
  // 1. Signed-in Access user enters directly without the local preview start screen.
  await p.goto("https://planner.test/settings");
  await p.locator('[data-workspace="settings"]').waitFor();
  assert.equal(await p.locator(".start-screen").count(), 0);

  const account = p.getByRole("button", { name: /계정 메뉴 · 내 계정/ });
  await account.waitFor();
  assert.match(await account.innerText(), /owner@example\.com/);
  await account.click();
  const logoutLink = p.getByRole("link", { name: "로그아웃", exact: true });
  await logoutLink.waitFor();
  assert.equal(await logoutLink.getAttribute("href"), "/cdn-cgi/access/logout");
  await p.keyboard.press("Escape");

  // 2. Settings guides reflect Cloudflare deployment (Secrets, HTTPS callback, Access Service Token).
  const interviewSetup = p.locator(".interview-setup");
  await interviewSetup.getByText(/wrangler secret put OPENAI_API_KEY/).waitFor();
  assert.doesNotMatch(await interviewSetup.innerText(), /\.dev\.vars|npm start/);
  assert.ok(
    (await p.locator(".google-guide").innerText()).includes(
      "https://planner.test/api/google-calendar/callback",
    ),
  );

  const tools = p.locator("#tools");
  assert.match(await tools.innerText(), /Cloudflare Access 서비스 토큰/);
  await tools.getByRole("button", { name: "연결 만들기", exact: true }).click();
  await tools.locator(".copy-field code").first().waitFor();
  assert.equal(tokens[0].scope, "read");
  assert.equal(tokens[0].sensitive, false);
  assert.equal(tokens[0].expires - tokens[0].created, 30 * 86400000);
  const claudeCode = tools.locator("code", { hasText: "claude mcp add" });
  await claudeCode.waitFor();
  assert.match(
    await claudeCode.innerText(),
    /--header "CF-Access-Client-Id: <CF_ACCESS_CLIENT_ID>" --header "CF-Access-Client-Secret: <CF_ACCESS_CLIENT_SECRET>"/,
  );

  await tools.getByLabel("CF-Access-Client-Id").fill("svc-id-99.access");
  await tools.getByLabel("CF-Access-Client-Secret").fill("svc-secret-xyz");
  assert.match(
    await claudeCode.innerText(),
    /https:\/\/planner\.test\/mcp --header "Authorization: Bearer planner_[0-9a-f]{64}" --header "CF-Access-Client-Id: svc-id-99\.access" --header "CF-Access-Client-Secret: svc-secret-xyz"/,
  );
  // Service Token values never leave the browser.
  assert.ok(!sentBodies.some((b) => b.includes("svc-id-99") || b.includes("svc-secret-xyz")));

  await p.setViewportSize({ width: 320, height: 844 });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.setViewportSize({ width: 1320, height: 900 });

  await tools.getByRole("button", { name: "완료", exact: true }).click();
  await tools.getByRole("button", { name: "Codex", exact: true }).click();
  await tools.getByRole("switch", { name: "기록 추가·수정 허용" }).click();
  await tools.getByRole("switch", { name: "연락처·연봉 포함" }).click();
  await tools.getByRole("combobox", { name: "유효 기간" }).click();
  await p.getByRole("option", { name: "7일" }).click();
  await tools.getByRole("button", { name: "연결 만들기", exact: true }).click();
  await tools.locator(".copy-field code").first().waitFor();
  assert.equal(tokens[1].scope, "write");
  assert.equal(tokens[1].sensitive, true);
  assert.equal(tokens[1].expires - tokens[1].created, 7 * 86400000);
  const codexToml = await tools.locator(".copy-field code").innerText();
  assert.match(codexToml, /url = "https:\/\/planner\.test\/mcp"/);
  assert.match(codexToml, /"CF-Access-Client-Id" = "<CF_ACCESS_CLIENT_ID>"/);
  assert.match(codexToml, /"CF-Access-Client-Secret" = "<CF_ACCESS_CLIENT_SECRET>"/);
  await tools.getByRole("button", { name: "완료", exact: true }).click();

  // 3. Japanese UI in Access mode has complete translations.
  await p.getByRole("combobox", { name: "언어", exact: true }).click();
  await p.getByRole("option", { name: "日本語", exact: true }).click();
  await p.getByRole("button", { name: /アカウントメニュー · マイアカウント/ }).waitFor();
  await p.getByRole("button", { name: "ヘルプ", exact: true }).click();
  const helpDialog = p.locator("dialog.help-modal");
  await helpDialog.getByRole("button", { name: "オーナーログイン", exact: true }).click();
  assert.match(await helpDialog.innerText(), /Cloudflare Access で許可されたオーナー/);
  await p.keyboard.press("Escape");
  await helpDialog.waitFor({ state: "detached" });
  const jaText = (await p.locator("body").innerText()).replace("한국어", "");
  assert.doesNotMatch(jaText, /[가-힣]/);

  await p.getByRole("combobox", { name: "言語", exact: true }).click();
  await p.getByRole("option", { name: "한국어", exact: true }).click();

  // 4. Expired Access session (401) shows Access re-login screen, never local preview warning.
  recordsStatus = 401;
  await p.evaluate(() => window.dispatchEvent(new Event("planner-expired")));
  await p.locator(".start-screen").waitFor();
  assert.match(await p.locator(".start-screen").innerText(), /소유자 로그인/);
  assert.match(await p.locator(".start-screen").innerText(), /로그인 세션이 만료되었습니다/);
  assert.doesNotMatch(await p.locator(".start-screen").innerText(), /계정 인증 없이/);
  assert.equal(
    await p.getByRole("link", { name: "Cloudflare Access로 로그인" }).getAttribute("href"),
    "/",
  );

  // 5. Forbidden Access account (403) offers switching accounts via /cdn-cgi/access/logout.
  sessionResponse = {
    status: 403,
    json: { mode: "access", code: "forbidden", message: "허용된 계정이 아닙니다." },
  };
  await p.goto("https://planner.test/");
  await p.locator(".start-screen").waitFor();
  assert.match(await p.locator(".start-screen").innerText(), /허용된 계정이 아닙니다/);
  const switchLink = p.getByRole("link", { name: "다른 계정으로 로그인" });
  assert.equal(await switchLink.getAttribute("href"), "/cdn-cgi/access/logout");
  await switchLink.click();
  await p.waitForURL("https://planner.test/cdn-cgi/access/logout");

  // 6. Account menu logout navigates to /cdn-cgi/access/logout.
  sessionResponse = {
    status: 200,
    json: { mode: "access", local: false, email: "owner@example.com" },
  };
  recordsStatus = 200;
  await p.goto("https://planner.test/");
  await p.locator('[data-workspace="home"]').waitFor();
  await p.getByRole("button", { name: /계정 메뉴 · 내 계정/ }).click();
  await p.getByRole("link", { name: "로그아웃", exact: true }).click();
  await p.waitForURL("https://planner.test/cdn-cgi/access/logout");

  assert.deepEqual(errors, []);
  console.log("PASSED Cloudflare Access browser checks");
} finally {
  await browser.close();
}
