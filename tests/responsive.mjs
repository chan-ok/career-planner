// Run after building. The browser only sees synthetic records and local assets.
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const out = process.argv[2] || ".wrangler/responsive";
mkdirSync(out, { recursive: true });
const today = new Date();
const date = new Date(+today - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const company = "테스트 주식회사 " + "ExampleInternational".repeat(4);
const title = "플랫폼 개발자 " + "LongProjectName".repeat(6);
const note = "서울 · 東京 · <b>사용자 입력</b> & " + "긴메모".repeat(65);
const rows = [
  { id: "c1", kind: "company", title: company, location: "Tokyo".repeat(20) },
  { id: "j1", kind: "job", title, company, companyId: "c1", stage: "전형 진행",
    phase: "면접", process: "3차 면접", outcome: "일정조정중", date, time: "17:00" },
  { id: "j2", kind: "job", title: "Product Designer", stage: "검토중", company },
  { id: "j3", kind: "job", title: "서비스 기획", stage: "내정", offerDate: date, offerDecision: "검토 중" },
  { id: "d1", kind: "resource", title, category: "이력서", fileName: "document".repeat(15) + ".docx" },
  { id: "p1", kind: "profile", title, category: "자기소개" },
  { id: "i1", kind: "interview", title, company, category: "일반", answer: note },
  ...Array.from({ length: 5 }, (_, i) => ({
    id: "e" + i, kind: "event", title: i ? "면접 " + i : title, company, date,
    category: "면접", time: "1" + i + ":00", done: i === 4,
  })),
].map(row => ({ rev: 1, note, ...row }));
const browser = await chromium.launch({ channel: "chrome" });
const results = [];
const errors = [];
async function check(width, height, ja) {
  const p = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  p.setDefaultTimeout(4500);
  p.on("pageerror", error => errors.push(error.message));
  await p.route("**/*", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (url.hostname !== "planner.test") return route.abort();
    if (path.startsWith("/api/")) {
      const json = {
        "/api/session": { local: true },
        "/api/records": rows,
        "/api/google-calendar/status": { state: "unconfigured", events: [] },
        "/api/interview-status": { configured: false },
        "/api/mcp-tokens": [],
        "/api/clips/i1": [],
      }[path] ?? rows.find(row => path.endsWith("/" + row.id)) ?? {};
      return route.fulfill({ json });
    }
    const file = path.includes(".") ? path.slice(1) : "index.html";
    try {
      return await route.fulfill({ path: join("dist", file) });
    } catch {
      return route.abort();
    }
  });
  await p.addInitScript(ja => localStorage.setItem("planner.preferences.v1", JSON.stringify({ ja })), ja);
  const go = async path => {
    await p.goto("http://planner.test/" + path);
    await p.locator(".shell").waitFor();
    await p.locator(".workspace").waitFor();
  };
  const shot = async name => {
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const file = (ja ? "ja" : "ko") + "-" + width + "x" + height + "-" + name + ".png";
    const metrics = await p.evaluate(() => {
      const root = document.querySelector("dialog[open]") || document.body;
      const clipped = [...root.querySelectorAll("button,a,label,h1,h2,h3,.choice-field,.setting-row,nav")]
        .filter(el => el.clientWidth && el.scrollWidth - el.clientWidth > 2 &&
          !["scroll", "auto"].includes(getComputedStyle(el).overflowX) &&
          getComputedStyle(el).textOverflow !== "ellipsis")
        .map(el => [el.className || el.tagName, el.scrollWidth - el.clientWidth, el.textContent.slice(0, 18)]);
      const editor = document.querySelector("dialog[data-record-editor]");
      const fieldSpace = editor && editor.clientHeight -
        (editor.querySelector(".bar")?.offsetHeight || 0) - (editor.querySelector("footer")?.offsetHeight || 0);
      const titleScroll = editor?.querySelector("[name=title]")?.scrollLeft || 0;
      return { overflow: document.documentElement.scrollWidth - innerWidth, clipped, fieldSpace, titleScroll };
    });
    results.push({ file, ...metrics });
    await p.screenshot({ path: join(out, file), animations: "disabled" });
  };
  const open = async (selector, name) => {
    await p.locator(selector).first().click();
    await p.locator("dialog[open]").first().waitFor();
    await shot(name);
    await p.keyboard.press("Escape");
    await p.locator("dialog[open]").first().waitFor({ state: "hidden" });
  };
  try {
    await p.goto("http://planner.test/");
    await p.locator(".start-screen button.primary").waitFor();
    await shot("start");
    await p.locator(".start-screen button.primary").click();
    await p.locator(".today-tasks").waitFor();
    await shot("home");
    await go("documents");
    await shot("documents");
    await open(".record-body", "profile-editor");
    await go("applications");
    await shot("kanban");
    await p.locator(".workspace .switch").first().click();
    await shot("stage-list");
    await p.locator(".workspace .switch").first().click();
    await open('[data-record-id="j1"] .record-body', "job-editor");
    await open(".help-open", "help");
    await go("applications?view=directory");
    await shot("directory");
    await open('[data-record-id="c1"]', "company-editor");
    await open(".company-head button", "linked-job");
    await go("applications?view=calendar");
    await shot("month");
    await p.getByRole("button", { name: ja ? "週間" : "주간", exact: true }).click();
    await shot("week");
    await open(".workspace-header .primary", "event-editor");
    await go("interviews");
    await shot("practice");
    await p.locator(".app-nav .tabs button").nth(1).click();
    await shot("analysis");
    await p.locator(".app-nav .tabs button").nth(2).click();
    await shot("history");
    await open(".record-body", "interview-editor");
    await go("references");
    await shot("references");
    await open(".record-body", "resource-editor");
    await go("settings");
    await shot("settings");
    await p.locator("#tools").evaluate(el => el.scrollIntoView({ block: "end" }));
    await shot("connections");
  } finally {
    await p.close();
  }
}
try {
  for (const [w,h] of [[320,568],[390,844],[844,390],[768,1024],[1024,768],[1366,768],[1440,900]]) {
    await Promise.all([check(w,h,false),check(w,h,true)]);
    console.log(w, results.length);
  }
} finally {
  await browser.close();
  writeFileSync(join(out,"report.json"), JSON.stringify({ results, errors }, null, 2));
}
assert.deepEqual(errors, []);
assert.deepEqual(results.filter(x => x.clipped.length || x.titleScroll > 0).map(x => x.file), []);
assert.ok(results.every(x => x.fieldSpace === null || x.fieldSpace >= 220));
assert.deepEqual(results.filter(x => x.overflow > 1).map(x => x.file), []);
