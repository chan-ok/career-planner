import {
  ZipWriter,
  TextReader,
  Uint8ArrayWriter,
} from "@zip.js/zip.js/index-native.js";
import { PDFDocument } from "pdf-lib";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { checkAgendaWidths } from "./agenda-browser.mjs";
import { continuity } from "./continuity.mjs";
import { panelCheck } from "./panel.mjs";
import {
  readFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import net from "node:net";
assert.ok(existsSync("dist/index.html"), "Build the local UI first");
const url = "http://127.0.0.1:8792";
const probe = net.createServer();
probe.listen(8792, "127.0.0.1");
await once(probe, "listening");
probe.close();
mkdirSync(".wrangler", { recursive: true });
const state = mkdtempSync(".wrangler/qa-");
const cli = "node_modules/.bin/wrangler";
const args = ["--local", "--persist-to", state];
execFileSync(cli, ["d1", "migrations", "apply", "DB", ...args]);
let server, browser;
async function launch(configured = false) {
  server = spawn(
    cli,
    [
      "dev",
      ...args,
      "--var",
      "LOCAL_PREVIEW:qa",
      "--var",
      configured ? "OPENAI_API_KEY:qa-placeholder" : "OPENAI_API_KEY: ",
      "--port",
      "8792",
      "--show-interactive-dev-session=false",
    ],
    { detached: true, stdio: ["ignore", "ignore", "inherit"] },
  );
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw Error("Wrangler stopped");
    if (
      await fetch(url)
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await delay(200);
  }
  throw Error("Startup timeout");
}
async function stop() {
  if (server && server.exitCode === null) {
    const done = once(server, "exit");
    process.kill(-server.pid, "SIGTERM");
    await done;
  }
}
try {
  await launch();
  browser = await chromium.launch({
    channel: "chrome",
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  await continuity(browser, url);
  const p = await browser.newPage({ viewport: { width: 1380, height: 920 } });
  p.setDefaultTimeout(4000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  p.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(url + "/"))
      errors.push("external request");
  });
  const btn = (name) => p.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const fill = (key, value) => p.locator(`[name=${key}]`).fill(value);
  const nav = (name) => p.getByRole("link", { name, exact: true }).click();
  const saved = async () => {
    await click("저장");
    await p.locator("dialog").waitFor({ state: "detached" });
  };
  const create = async (label, title) => {
    await click(label);
    await fill("title", title);
  };
  const records = () =>
    p.evaluate(() => fetch("/api/records").then((r) => r.json()));
  await p.goto(url);
  const entry = btn("이 기기의 플래너 열기");
  await entry.waitFor();
  assert.equal(await p.locator(".shell").count(), 0);
  await p.screenshot({ path: ".wrangler/login.png" });
  await checkHelp("시작 화면");
  await entry.click();
  async function checkHelp(title, match) {
    const trigger = btn("도움말");
    await trigger.click();
    const box = p.getByRole("dialog", { name: /사용 방법/ });
    await box
      .getByRole("heading", { name: title + " 사용 방법", exact: true })
      .waitFor();
    if (match) assert.match(await box.innerText(), match);
    await p.keyboard.press("Escape");
    await p.locator("dialog.help-modal").waitFor({ state: "detached" });
    assert.ok(await trigger.evaluate((el) => document.activeElement === el));
  }
  await btn("선택한 날에 추가").waitFor();
  await checkHelp("홈");
  for (const [page, detail] of [
    ["자기분석"],
    ["지원 관리", /Google 캘린더 설정/],
    ["모의 면접", /모의 면접 설정/],
    ["참고 자료"],
    ["설정", /Google 캘린더 설정[\s\S]+외부 AI 도구 연결/],
  ]) {
    await nav(page);
    await checkHelp(page, detail);
  }
  await p
    .locator(".google-settings")
    .getByText("Google 캘린더 연결 방법", { exact: true })
    .waitFor();
  assert.ok(await btn("지금 동기화").isDisabled());
  await p.screenshot({
    path: ".wrangler/calendar-settings.png",
    fullPage: true,
  });
  // Exercise the connected UI without Google credentials or outbound traffic.
  const googleRoute = "**/api/google-calendar/*",
    statusRoute = "**/api/google-calendar/status";
  const team = { id: "team", name: "QA team calendar" };
  const choices = [{ id: "primary" }, team];
  const google = { state: "connected", auto: false, calendars: [choices[0]], events: [] };
  let attempts = 0;
  await p.route(googleRoute, async (route) => {
    const action = new URL(route.request().url()).pathname.split("/").pop();
    const body = route.request().postDataJSON();
    if (action === "calendars")
      return route.fulfill({
        json: {
          limit: 10,
          calendars: choices.map((item) => ({ ...item, selected: google.calendars.includes(item) })),
        },
      });
    if (action === "settings")
      google.calendars = choices.filter(({ id }) => body.calendars.includes(id));
    if (action === "sync") {
      assert.equal(body.confirmed, true);
      assert.ok(body.zone);
      attempts++;
      const date = await p.evaluate(() => new Date().toLocaleDateString("sv-SE"));
      await delay(350);
      Object.assign(google, {
        auto: !!body.auto,
        month: body.month,
        lastSync: Date.now(),
        events: [
          { title: "QA Google event", date, time: "13:00", calendar: google.calendars.at(-1).name },
        ],
      });
    }
    await route.fulfill({ json: { ...google, changed: 1 } });
  });
  await click("연결 상태 확인");
  await p.locator(".google-ok").waitFor();
  assert.equal(attempts, 0);
  await click("지금 동기화");
  const syncPrompt = p.locator(".planner-confirm");
  assert.match(await syncPrompt.innerText(),/가져오기[\s\S]+내보내기 · 전체 기간/);
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),"취소");
  await click("동기화 시작");
  assert.ok(await btn("동기화 중…").isDisabled());
  await p.getByText(/동기화 완료/).waitFor();
  // Read one more calendar and leave the rest to the schedule.
  const options = p.locator(".google-options");
  await click("캘린더 선택");
  await options.getByRole("checkbox", { name: team.name, exact: true }).check();
  await p.screenshot({ path: ".wrangler/calendar-options.png", fullPage: true });
  await options.getByRole("button", { name: "저장", exact: true }).click();
  await options.getByText("기본 캘린더, " + team.name, { exact: true }).waitFor();
  const auto = options.getByRole("switch", { name: "5분마다 자동 동기화", exact: true });
  await auto.click();
  assert.match(await syncPrompt.innerText(), /QA team calendar의 제목과 시간/);
  await click("자동 동기화 시작");
  await p.getByText(/자동 동기화를 켰습니다/).waitFor();
  assert.equal(await auto.getAttribute("aria-checked"), "true");
  await nav("홈");
  await p.locator(".today-tasks .google-item").waitFor();
  assert.match(await p.locator(".today-tasks .google-item").innerText(), /QA team calendar/);
  assert.match(await p.locator(".today-tasks h2").innerText(), /1건 · Google 1/);
  assert.equal(await p.locator(".today-tasks [role=progressbar]").count(),0);
  await p.screenshot({path:".wrangler/google-only.png"});
  await nav("설정");
  const offline = route=>route.fulfill({status:503,json:{message:"temporary"}});
  await p.route(statusRoute,offline);
  await click("연결 상태 확인");
  await p.getByText(/마지막으로 가져온 일정을 표시합니다/).waitFor();
  await nav("홈");
  await p.locator(".today-tasks .google-item").waitFor();
  await p.unroute(statusRoute,offline);
  assert.equal(
    await p
      .locator(
        ".google-item button,.google-item input,.today-tasks [role=checkbox]",
      )
      .count(),
    0,
  );
  await nav("지원 관리");
  await click("캘린더");
  await p.locator(".agenda .google-item").waitFor();
  await click("주간");
  await p.locator(".week-agenda .google-item").waitFor();
  await click("월간");
  // Records changed by another app: the count is current when the window gets the focus.
  google.plan = { added: 1, updated: 0, removed: 0, version: "qa" };
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await p.getByText(/Google 미반영 1건/).first().waitFor();
  assert.deepEqual(await records(), []);
  assert.equal(attempts, 2);
  await p.unroute(googleRoute);
  await nav("설정");
  // An AI tool on this computer connects with the command that the page shows.
  const tools = p.locator("#tools");
  await click("연결 만들기");
  const command = await tools.locator("code", { hasText: "claude mcp add" }).innerText();
  const [, address, token] = command.match(/ (http\S+) --header "Authorization: Bearer (\w+)"$/);
  const useTool = (name, args) =>
    fetch(address, {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
  const { result } = await (await useTool("list_records", {})).json();
  assert.equal(JSON.parse(result.content[0].text).total, 0);
  await tools.screenshot({ path: ".wrangler/tool-connection.png" });
  await p.setViewportSize({ width: 320, height: 844 });
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await tools.screenshot({ path: ".wrangler/tool-connection-mobile.png" });
  await p.setViewportSize({ width: 1380, height: 920 });
  await click("완료");
  assert.ok(!(await p.content()).includes(token));
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await tools.getByText(/마지막 사용/).waitFor();
  await click("Claude Code 연결 해제");
  await p
    .locator(".planner-confirm")
    .getByRole("button", { name: "연결 해제", exact: true })
    .click();
  await tools.getByText("연결한 도구가 없습니다.", { exact: true }).waitFor();
  assert.equal((await useTool("list_records", {})).status, 401);
  const account = p.getByRole("button", { name: /계정 메뉴/ });
  const popover = p.getByRole("dialog", { name: "계정 메뉴", exact: true });
  const radio = (name) => popover.getByRole("radio", { name, exact: true });
  await account.waitFor();
  assert.match(await account.innerText(), /로컬 사용자/);
  assert.equal(
    await p.getByRole("radiogroup", { name: "화면 모드" }).count(),
    1,
  );
  assert.equal(await btn("세션 종료").count(), 0);
  await account.press("Enter");
  await popover.waitFor();
  assert.equal(await popover.getByRole("radio").count(), 3);
  assert.equal(await radio("시스템 설정").getAttribute("aria-checked"), "true");
  await radio("다크 모드").click();
  assert.equal(await p.locator("html").getAttribute("data-theme"), "dark");
  await p.keyboard.press("Escape");
  await popover.waitFor({ state: "hidden" });
  assert.ok(await account.evaluate((el) => document.activeElement === el));
  await p.reload();
  await account.click();
  assert.equal(await radio("다크 모드").getAttribute("aria-checked"), "true");
  await radio("라이트 모드").click();
  assert.equal(await p.locator("html").getAttribute("data-theme"), "light");
  await radio("시스템 설정").click();
  await p.locator("main h1").click();
  await popover.waitFor({ state: "hidden" });
  await click("사이드바 접기");
  await account.click();
  await popover.waitFor();
  assert.ok(
    await popover.evaluate(
      (el) =>
        el.getBoundingClientRect().left >= 0 &&
        el.getBoundingClientRect().right <= innerWidth,
    ),
  );
  await p.keyboard.press("Escape");
  await click("사이드바 펼치기");
  await account.click();
  await click("세션 종료");
  await entry.waitFor();
  assert.equal(
    await p.evaluate(() => fetch("/api/records").then((r) => r.status)),
    401,
  );
  await entry.click();
  await nav("홈");
  await btn("선택한 날에 추가").waitFor();
  const expectRoute = async (path, group) => {
    await p.locator(`[data-workspace="${group}"]`).waitFor();
    assert.equal(p.url(), url + path);
  };
  assert.deepEqual(
    await p
      .locator(".sidebar-nav a")
      .evaluateAll((links) => links.map((a) => a.getAttribute("href"))),
    [
      "/",
      "/documents",
      "/applications",
      "/interviews",
      "/references",
      "/settings",
    ],
  );
  await nav("모의 면접");
  await expectRoute("/interviews", "interviews");
  await p.goBack();
  await expectRoute("/", "home");
  await p.goForward();
  await expectRoute("/interviews", "interviews");
  await p.reload();
  await expectRoute("/interviews", "interviews");
  await p.goto(url + "/?lang=ko#settings");
  await expectRoute("/settings?lang=ko", "settings");
  const direct = await p.goto(url + "/applications");
  assert.equal(direct.status(), 200);
  await expectRoute("/applications", "applications");
  const missing = await p.request.get(url + "/api/no-such-route");
  assert.ok(
    !missing.ok() &&
      missing.headers()["content-type"].includes("application/json"),
  );
  await p.locator(".sidebar .brand").click();
  await expectRoute("/", "home");
  await btn("선택한 날에 추가").waitFor();
  assert.equal(await btn("일정 추가").count(), 0);
  assert.match(
    await p
      .locator(".day[aria-pressed=true]")
      .evaluate(
        (e) => getComputedStyle(e.querySelector("span")).backgroundColor,
      ),
    /rgb\(0, 102, 204\)/,
  );
  const sample = p.getByRole("region", { name: "사용 예시" });
  await sample.waitFor();
  assert.equal(await sample.locator("details").getAttribute("open"), null);
  async function checkImage(kind, lang = "ko") {
    const panel = p.locator(`[data-example="${kind === "playback" ? "interview" : kind}"].first-steps`);
    await panel.waitFor();
    const details = panel.locator("details");
    if (!(await details.evaluate((node) => node.open))) {
      await panel.locator("summary").click();
    }
    assert.ok((await panel.innerText()).includes("TIP"));
    const image = panel.getByRole("img");
    await image.waitFor();
    if (kind === "interview" || kind === "playback") {
      assert.ok((await image.getAttribute("alt"))?.trim());
      assert.ok((await image.getAttribute("src")).endsWith(`/${lang}/${kind}.webp`));
      assert.ok(await image.evaluate(async (img) => {
        await img.decode();
        return img.naturalWidth >= 400;
      }));
    } else {
      assert.ok((await image.getAttribute("aria-label"))?.trim());
      assert.equal(await image.getAttribute("data-sample"), kind);
      if (kind === "job") assert.match(await image.innerText(), /2차 면접|2次面接/);
    }
    return panel;
  }
  await checkImage("home");
  await p.getByRole("heading", { name: "오늘 할 일", exact: true }).waitFor();
  await p.locator(".today-tasks").waitFor();
  const fixtures = await p.evaluate(async () => {
    const today = new Date();
    function date(n) {
      const d = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() + n,
        12,
      );
      return [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
      ].join("-");
    }
    const entries = [
      {
        kind: "event",
        title: "기술 면접",
        category: "면접",
        company: "예시 A",
        date: date(0),
        time: "10:00",
      },
      {
        kind: "event",
        title: "과제 제출",
        category: "과제",
        company: "예시 B",
        date: date(0),
        time: "15:00",
      },
      {
        kind: "job",
        title: "서비스 기획",
        company: "예시 C",
        date: date(0),
        stage: "검토중",
      },
      {
        kind: "job",
        title: "제품 디자인",
        company: "예시 D",
        stage: "전형 진행",
        phase: "면접",
        process: "2차 면접",
        outcome: "결과 대기",
      },
      {
        kind: "job",
        title: "서비스 개발",
        company: "예시 E",
        stage: "전형 진행",
        phase: "서류 선고중",
      },
      {
        kind: "event",
        title: "포트폴리오 검토",
        date: date(1),
        time: "13:30",
        category: "기타",
      },
      {
        kind: "job",
        title: "채용 마감",
        company: "예시 F",
        date: date(3),
        stage: "검토중",
      },
    ];
    return Promise.all(
      entries.map((x) =>
        fetch("/api/records", { method: "POST", body: JSON.stringify(x) }).then(
          (r) => r.json(),
        ),
      ),
    );
  });
  assert.ok(fixtures.every((f) => f.id));
  await p.reload();
  const tasks = p.locator(".today-tasks");
  await tasks.getByText("기술 면접", { exact: true }).waitFor();
  assert.deepEqual(await tasks.locator(".task-title").allTextContents(), [
    "기술 면접",
    "과제 제출",
    "서비스 기획",
  ]);
  assert.equal(await p.locator(".waiting-row").count(), 2);
  assert.equal(await p.locator(".home-upcoming").count(), 2);
  const badge = p.locator(".sidebar .remaining-today");
  assert.equal(await badge.textContent(), "3");
  assert.doesNotMatch(
    await p.locator(".sidebar").innerText(),
    /진행 중인 기업|選考中の企業|예시 D|예시 E/,
  );
  await p.screenshot({ path: ".wrangler/today.png", fullPage: true });
  const checkTask = tasks.getByRole("checkbox", { name: /기술 면접/ });
  await checkTask.click();
  await btn("완료 숨기기").waitFor();
  await p.reload();
  await btn("완료 숨기기").waitFor();
  assert.equal(await checkTask.isChecked(), true);
  assert.equal(await badge.textContent(), "2");
  await click("완료 숨기기");
  assert.equal(await checkTask.count(), 0);
  await click("완료 보기");
  await checkTask.click();
  await p.locator('[role=progressbar][aria-valuenow="0"]').waitFor();
  await p
    .locator(".waiting-row")
    .first()
    .getByRole("button", { name: "상태 변경" })
    .click();
  await p.locator("dialog.drawer").waitFor();
  await click("닫기");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator(".mobile-workspace-bar").waitFor();
  await p.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  assert.equal(await p.locator(".today-page").count(), 1);
  assert.equal(await p.locator(".mobile-workspace-bar:visible").count(), 1);
  assert.ok(await p.evaluate(() => {
    const rect = document.querySelector(".waiting-row:last-child .change-status").getBoundingClientRect();
    return rect.bottom <= innerHeight &&
      document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
        ?.closest(".change-status") !== null;
  }), "the last visible status action should remain reachable on a narrow screen");
  assert.equal(await p.locator(".save-notice").innerText(), "");
  await p.screenshot({ path: ".wrangler/today-mobile.png" });
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
  await p.setViewportSize({ width: 1380, height: 920 });
  await p.locator(".waiting-panel").getByRole("button",{name:/결과 대기/}).click();
  await p.locator(".company-group").first().waitFor();
  assert.equal(await p.locator(".offer").count(), 2);
  await nav("홈");
  await tasks.getByText("기술 면접", { exact: true }).waitFor();
  await tasks.getByRole("button", { name: "모의 면접" }).click();
  await btn("모의 면접 설정 열기").waitFor();
  await p.evaluate(
    async (ids) => {
      const rows = await (await fetch("/api/records")).json();
      for (const row of rows.filter((r) => ids.includes(r.id))) {
        if (
          !(
            await fetch("/api/records/" + row.id + "?rev=" + row.rev, {
              method: "DELETE",
            })
          ).ok
        )
          throw Error("fixture cleanup failed");
      }
    },
    fixtures.map((f) => f.id),
  );
  await p.goto(url + "#home");
  await expectRoute("/", "home");
  await p.reload();
  await sample.waitFor();
  await nav("설정");
  const switchFor = (name) => p.getByRole("switch", { name, exact: true });
  for (const label of ["일본 휴일 표시", "한국 휴일 표시"]) {
    assert.equal(await switchFor(label).getAttribute("aria-checked"), "false");
    await switchFor(label).click();
  }
  const language = async (label, lang) => {
    await p.getByRole("combobox", { name: label, exact: true }).click();
    await p.getByRole("option", { name: lang, exact: true }).click();
  };
  await language("언어", "日本語");
  await p.getByRole("button", { name: /アカウントメニュー/ }).click();
  await btn("セッションを終了").waitFor();
  await p.keyboard.press("Escape");
  await nav("ホーム");
  await btn("月間").waitFor();
  await p.reload();
  await btn("週間").waitFor();
  await checkImage("home", "ja");
  await nav("模擬面接");
  const jaExample = await checkImage("interview", "ja");
  await jaExample.getByRole("button", { name: /振り返り/ }).click();
  await checkImage("playback", "ja");
  await nav("設定");
  await language("言語", "한국어");
  await switchFor("일본 휴일 표시").waitFor();
  assert.equal(
    await switchFor("일본 휴일 표시").getAttribute("aria-checked"),
    "true",
  );
  await p.screenshot({ path: ".wrangler/settings.png" });
  await nav("모의 면접");
  await btn("모의 면접 설정 열기").waitFor();
  await panelCheck(p, false, records);
  assert.equal(await btn("면접 연습").count(), 0);
  assert.equal(await p.locator(".tools").count(), 0);
  await checkImage("interview");
  await sample.getByRole("button", { name: /면접 회고/ }).click();
  await checkImage("playback");
  await p.mouse.move(0, 0);
  await sample.screenshot({ path: ".wrangler/interview-replay.png" });
  for (const width of [320, 390, 768, 1024]) {
    await p.setViewportSize({ width, height: 844 });
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `Guide overflow: ${width}`,
    );
    if (width === 390)
      await sample.screenshot({ path: ".wrangler/interview-mobile.png" });
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await sample.getByRole("button", { name: /크게 보기/ }).click();
  await p.getByRole("dialog").getByRole("img").waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("dialog").waitFor({ state: "hidden" });
  await p.setViewportSize({ width: 1380, height: 920 });
  await sample.getByRole("button", { name: /답변 녹음/ }).click();
  await checkImage("interview");
  assert.equal(await p.locator("audio, .recorder, [name=answer]").count(), 0);
  await p.mouse.move(0, 0);
  await sample.screenshot({ path: ".wrangler/interview-record.png" });
  await p.screenshot({ path: ".wrangler/guide.png", fullPage: true });
  await nav("지원 관리");
  await click("지원 현황");
  await click("칸반");
  await checkImage("job");
  await click("캘린더");
  await checkImage("event");
  await click("기업·공고");
  await checkImage("directory");
  await nav("홈");
  assert.deepEqual(await records(), []);
  await p.screenshot({ path: ".wrangler/home.png" });
  await create("선택한 날에 추가", "QA 일정");
  const combo = (name) => p.getByRole("combobox", { name, exact: true });
  async function choose(name, option) {
    await combo(name).click();
    await p.getByRole("option", { name: option, exact: true }).click();
  }
  const category = combo("분류");
  await category.click();
  await p.getByRole("listbox").waitFor();
  await p.screenshot({ path: ".wrangler/choices.png" });
  await p.keyboard.press("Escape");
  await p.getByRole("listbox").waitFor({ state: "hidden" });
  assert.equal(await p.locator("dialog[open]").count(), 1);
  await choose("분류", "과제");
  assert.equal(
    await p.locator("form").evaluate((f) => new FormData(f).get("category")),
    "과제",
  );
  await fill("date", "2028-02-29");
  await saved();
  const firstDay = await p.locator(".day.now").getAttribute("aria-label");
  const [year, month] = firstDay.split("-").map(Number);
  const months = (2028 - year) * 12 + 2 - month;
  for (let i = 0; i < Math.abs(months); i++)
    await click(months >= 0 ? "다음 달" : "이전 달");
  for (let i = 0; i < 13; i++) await click("이전 달");
  await click("2027-01-01");
  await nav("지원 관리");
  await click("지원 현황");
  await click("캘린더");
  await checkAgendaWidths(p);
  await nav("홈");
  const holidayNames = () => p.locator(".agenda .holiday").allTextContents();
  assert.equal((await holidayNames()).length, 2);
  await click("주간");
  assert.equal((await holidayNames()).length, 2);
  assert.equal(await btn("2026-12-27").count(), 1);
  await nav("설정");
  await switchFor("한국 휴일 표시").click();
  await nav("홈");
  await btn("월간").waitFor();
  assert.equal((await holidayNames()).length, 1);
  await nav("설정");
  await switchFor("일본 휴일 표시").click();
  await nav("홈");
  await click("월간");
  assert.equal((await holidayNames()).length, 0);
  for (let i = 0; i < 13; i++) await click("다음 달");
  await click("2028-02-29");
  const days = () =>
    p
      .locator(".days .day")
      .evaluateAll((cells) => cells.map((c) => c.getAttribute("aria-label")));
  assert.equal(await btn("월간").getAttribute("aria-pressed"), "true");
  await click("주간");
  assert.deepEqual(await days(), [
    "2028-02-27",
    "2028-02-28",
    "2028-02-29",
    "2028-03-01",
    "2028-03-02",
    "2028-03-03",
    "2028-03-04",
  ]);
  assert.equal(await p.locator(".week-agenda").count(), 0);
  await p
    .locator(".agenda")
    .getByText("QA 일정", { exact: true })
    .waitFor();
  await p.screenshot({ path: ".wrangler/week.png" });
  await click("다음 주");
  assert.equal(await btn("2028-03-07").getAttribute("aria-pressed"), "false");
  await click("이전 주");
  assert.equal(await btn("2028-02-29").getAttribute("aria-pressed"), "true");
  await click("월간");
  assert.ok((await days()).length >= 28);
  assert.equal(await btn("2028-02-29").getAttribute("aria-pressed"), "true");
  await click("주간");
  await click("선택한 날에 추가");
  assert.equal(await p.locator("[name=date]").inputValue(), "2028-02-29");
  await click("닫기");
  await p.locator(".agenda").getByText("QA 일정", { exact: true }).click();
  await fill("title", "QA 일정 수정");
  await saved();
  await p
    .locator(".agenda")
    .getByText("QA 일정 수정", { exact: true })
    .waitFor();
  await click("오늘");
  await nav("자기분석");
  await sample.waitFor();
  await checkImage("profile");
  await create("분석 추가", "QA 강점");
  await p.locator("dialog.drawer[open]").waitFor();
  assert.equal(await p.locator("[name=company]").count(), 0);
  await p.waitForFunction(
    () =>
      Math.abs(
        document.querySelector("dialog").getBoundingClientRect().right -
          innerWidth,
      ) < 1,
  );
  await p.screenshot({ path: ".wrangler/drawer.png" });
  await fill("note", "- **개선 기록** · C#");
  await saved();
  assert.equal(await sample.count(), 0);
  await p.locator(".record-body").getByText("개선 기록 · C#", {exact: true}).waitFor();
  await choose("분류 필터", "경험");
  assert.equal(await p.locator(".record").count(), 0);
  assert.equal(await sample.count(), 0);
  await choose("분류 필터", "전체");
  assert.equal(await p.locator(".record").count(), 1);
  assert.ok((await p.locator(".workspace-header").boundingBox()).height <= 48);
  await nav("지원 관리");
  await click("지원 현황");
  await click("칸반");
  await sample.waitFor();
  const toggle = (name) => p.getByRole("switch", { name, exact: true });
  assert.equal(await toggle("종료 표시").getAttribute("aria-checked"), "false");
  assert.equal(
    await toggle("빈 열 숨기기").getAttribute("aria-checked"),
    "true",
  );
  assert.equal(await p.locator("[data-stage]").count(), 0);
  await click("캘린더");
  await checkHelp("지원 관리", /주간/);
  assert.ok(await btn("지금 동기화").isDisabled());
  assert.equal(await btn("주간").getAttribute("aria-pressed"), "true");
  assert.equal((await days()).length, 7);
  await click("월간");
  await btn("다음 달").waitFor();
  await click("일정 추가");
  await p.locator("dialog.drawer[open]").waitFor();
  await click("닫기");
  await click("기업·공고");
  await sample.waitFor();
  await create("기업 추가", "QA 기업");
  await p.locator("dialog.drawer[open]").waitFor();
  await saved();

  await create("QA 기업 공고 추가", "QA 공고");
  await p.locator("dialog.drawer[open]").waitFor();
  await combo("지원 단계").click();
  await p.getByRole("option").first().waitFor();
  assert.deepEqual(await p.getByRole("option").allTextContents(), [
    "검토 중",
    "전형 진행",
    "내정",
    "종료",
  ]);
  await p.getByRole("option", { name: "검토 중", exact: true }).click();
  assert.equal(await p.locator('[name="company"]').inputValue(), "QA 기업");
  await saved();
  await p
    .locator(".company-group")
    .filter({ hasText: "QA 기업" })
    .getByText("QA 공고", { exact: true })
    .waitFor();
  await click("지원 현황");
  await click("칸반");
  assert.equal(await p.locator("[data-stage]").count(), 1);
  const jobStage = "QA 기업 · QA 공고 단계 변경";
  await choose(jobStage, "2차 면접");
  assert.equal(await combo("면접 차수").innerText(), "2차 면접");
  await click("닫기");
  await p.locator("dialog").waitFor({ state: "detached" });
  await choose(jobStage, "내정");
  await btn("실행 취소").click();
  await p.locator('[data-stage="검토중"] .record').waitFor();
  await toggle("빈 열 숨기기").click();
  assert.equal(await p.locator("[data-stage]").count(), 3);
  await toggle("종료 표시").click();
  assert.equal(await p.locator("[data-stage]").count(), 4);
  await click("종료 공고 추가");
  await combo("종료 사유").click();
  await p.getByRole("option").first().waitFor();
  assert.deepEqual(await p.getByRole("option").allTextContents(), [
    "사퇴",
    "탈락",
  ]);
  await p.keyboard.press("Escape");
  await click("닫기");
  await choose(jobStage, "서류 심사 중");
  await p
    .locator('[data-stage="전형 진행"]')
    .getByText("QA 공고", { exact: true })
    .waitFor();
  const phaseColumns = () =>
    p
      .locator("[data-phase]")
      .evaluateAll((cols) => cols.map((col) => col.dataset.phase));
  // 회차 미정 appears only when an interview has no known round.
  assert.deepEqual(await phaseColumns(), [
    "서류 선고중",
    "역량 평가",
    "캐주얼",
    "1차",
    "2차",
    "3차",
    "4차",
    "5차",
    "최종",
  ]);
  for (const width of [1380, 390, 820]) {
    await p.setViewportSize({ width, height: 920 });
    const boxes = await p
      .locator(".lanes > [data-phase]")
      .evaluateAll((lanes) =>
        lanes.map((l) => {
          const { x, y, width, height } = l.getBoundingClientRect();
          return {
            x,
            y,
            width,
            height,
            divider: parseFloat(getComputedStyle(l).borderInlineStartWidth),
          };
        }),
      );
    assert.equal(boxes.length, 9);
    for (const [i, box] of boxes.entries()) {
      assert.ok(
        Math.abs(box.y - boxes[0].y) < 1 &&
          Math.abs(box.width - boxes[0].width) < 1 &&
          box.width >= 150,
      );
      if (i) {
        assert.ok(box.x >= boxes[i - 1].x + boxes[i - 1].width - 1);
        assert.ok(
          box.divider >= 1,
          "subcolumns need a visible vertical divider",
        );
      }
    }
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await toggle("단계별 목록").click();
  assert.ok(await p.locator(".board").evaluate((board) => board.scrollWidth <= board.clientWidth + 1));
  await toggle("단계별 목록").click();
  await p.setViewportSize({ width: 1380, height: 920 });
  const currentJob = (phase) => p.locator(`[data-phase="${phase}"] article`);
  const shown = (name) => combo(name).locator(".choice-value").innerText();
  // The board scrolls sideways; a drag that has to scroll it mid-gesture misses the column.
  const dragToColumn = async (card, column) => {
    const target = p.locator(`[data-phase="${column}"]`);
    await target.scrollIntoViewIfNeeded();
    await card.dragTo(target);
  };
  await currentJob("서류 선고중").getByText("QA 공고", { exact: true }).click();
  await choose("전형 상세", "역량 평가");
  await choose("평가 과정", "과제");
  await saved();
  await currentJob("역량 평가").getByText("과제", { exact: true }).waitFor();
  await dragToColumn(currentJob("역량 평가"), "3차");
  assert.equal(await shown("면접 차수"), "3차 면접");
  await choose("면접 상태", "결과 대기");
  await saved();
  await currentJob("3차").locator(".process-tags").getByText("3차 면접", { exact: true }).waitFor();
  await currentJob("3차").getByText("결과 대기", { exact: true }).waitFor();
  // Another round column proposes its round and starts the status over.
  await dragToColumn(currentJob("3차"), "4차");
  assert.equal(await shown("면접 차수"), "4차 면접");
  assert.equal(await shown("면접 상태"), "일정 조정 중");
  await click("닫기");
  await p.locator("dialog").waitFor({ state: "detached" });
  await currentJob("3차").getByText("결과 대기", { exact: true }).waitFor();
  await p.screenshot({ path: ".wrangler/board.png" });
  await toggle("빈 열 숨기기").click();
  assert.deepEqual(await phaseColumns(), ["3차"]);
  assert.ok(
    await p
      .locator(".board")
      .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  );
  // Old records can hold a round the editor no longer offers. They stay visible
  // under 회차 미정, which has no round to give, so it takes no new or moved cards.
  const recordsRoute = "**/api/records";
  const stored = await records();
  const qa = stored.find((r) => r.title === "QA 공고");
  const legacy = { ...qa, id: "legacy-round", title: "QA 이전 공고", process: "6차 면접" };
  await p.route(recordsRoute, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: [...stored, legacy] })
      : route.continue(),
  );
  await p.reload();
  await nav("지원 관리");
  await p
    .locator('[data-phase="회차 미정"]')
    .getByText("QA 이전 공고", { exact: true })
    .waitFor();
  assert.deepEqual(await phaseColumns(), ["3차", "회차 미정"]);
  assert.equal(await btn("회차 미정 공고 추가").count(), 0);
  // A rejected write would leave storage unchanged, so check attempts as well.
  const recordWrites = [];
  const trackWrite = (request) => {
    const { pathname } = new URL(request.url());
    if (
      /^\/api\/records(?:\/|$)/.test(pathname) &&
      !["GET", "HEAD", "OPTIONS"].includes(request.method())
    )
      recordWrites.push(`${request.method()} ${pathname}`);
  };
  p.on("request", trackWrite);
  await dragToColumn(currentJob("3차"), "회차 미정");
  await delay(300);
  assert.equal(await p.locator("dialog[open]").count(), 0);
  await currentJob("3차").getByText("QA 공고", { exact: true }).waitFor();
  await p.unroute(recordsRoute);
  await p.reload();
  await nav("지원 관리");
  await currentJob("3차").getByText("QA 공고", { exact: true }).waitFor();
  const afterDrop = await records();
  p.off("request", trackWrite);
  assert.deepEqual(recordWrites, [], "회차 미정 must not attempt a write");
  assert.deepEqual(afterDrop, stored, "회차 미정 must leave every record unchanged");
  await click("캘린더");
  await p.locator(".undated").getByText("QA 공고", { exact: true }).waitFor();
  await click("칸반");
  assert.equal(await toggle("종료 표시").getAttribute("aria-checked"), "true");
  await toggle("종료 표시").click();
  await choose(jobStage, "종료");
  await choose("종료 사유", "탈락");
  await saved();
  assert.equal(await p.locator("[data-stage]").count(), 0);
  const searchJobs = p.getByRole("searchbox", { name: "공고 검색" });
  await searchJobs.fill("ＱＡ공고");
  assert.ok(!decodeURIComponent(p.url()).includes("ＱＡ공고"));
  await click("종료 공고 1건 보기");
  await p.reload();
  const closed = p.locator('[data-stage="종료"]');
  await closed.getByText("탈락", { exact: true }).waitFor();
  assert.equal(await searchJobs.inputValue(), "ＱＡ공고");
  await searchJobs.fill("");
  await choose(jobStage, "검토 중");
  await btn("종료 전 상태로 복구 · 3차 면접 · 결과 대기").click();
  await click("저장");
  await click("종료 해제 후 저장");
  await p.locator("dialog").waitFor({ state: "detached" });
  await currentJob("3차").getByText("결과 대기", { exact: true }).waitFor();
  await stop();
  await launch(true);
  await p.reload();
  await nav("모의 면접");
  await sample.waitFor();
  await checkImage("interview");
  await panelCheck(p, true, records);
  assert.equal(await sample.count(), 0);
  assert.equal(
    (await records()).filter((r) => r.kind === "interview").length,
    1,
  );
  await nav("참고 자료");
  await sample.waitFor();
  await checkImage("resource");
  await create("자료 추가", "QA 자료");
  await choose("분류", "직무경력서");
  assert.equal(await p.locator("[name=company]").count(), 0);
  await p.locator("input[type=file]").setInputFiles({
    name: "qa.txt",
    buffer: Buffer.from("local-test"),
    mimeType: "text/plain",
  });
  await saved();
  await stop();
  await launch(true);
  await p.reload();
  await p.getByText("QA 자료", { exact: true }).waitFor();
  const rows = await records();
  assert.equal(rows.length, 6);
  assert.equal(rows.find((r) => r.kind === "job").outcome, "결과 대기");
  assert.equal(rows.find((x) => x.kind === "job").stage, "전형 진행");
  for (const row of rows.filter((x) => x.fileName)) {
    const data = await p.evaluate(async (id) => {
      const res = await fetch("/api/files/" + id);
      return [res.status, (await res.blob()).size];
    }, row.id);
    assert.equal(data[0], 200);
    assert.ok(data[1] > 0);
    if (row.kind === "resource") assert.equal(data[1], 10);
  }
  assert.equal(rows.filter((x) => x.fileName).length, 2);
  await p.getByText("QA 자료", { exact: true }).click();
  const fileRoute = "**/api/files/*";
  const unexpectedDownloads = [];
  const trackDownload = (d) => unexpectedDownloads.push(d.suggestedFilename());
  p.on("download", trackDownload);
  for (const failure of [
    { status: 403, json: { message: "Forbidden" } },
    { status: 200, contentType: "text/html", body: "<html>Login</html>" },
  ]) {
    await p.route(fileRoute, (route) => route.fulfill(failure));
    await click("원본 다운로드");
    await p.getByRole("alert").filter({ hasText: "원본을 불러올 수 없습니다" }).waitFor();
    await p.unroute(fileRoute);
  }
  p.off("download", trackDownload);
  assert.deepEqual(unexpectedDownloads, []);
  const [textFile] = await Promise.all([
    p.waitForEvent("download"),
    click("원본 다운로드"),
  ]);
  assert.equal(textFile.suggestedFilename(), "qa.txt");
  assert.equal(readFileSync(await textFile.path(), "utf8"), "local-test");
  assert.equal(await p.locator(".file-actions [role=alert]").count(), 0);
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    click("PDF 다운로드"),
  ]);
  const bytes = readFileSync(await download.path());
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  assert.equal(download.suggestedFilename(), "qa.pdf");
  await download.saveAs(".wrangler/qa.pdf");
  await click("삭제");
  await click("자료 삭제");
  await p.locator("dialog").waitFor({ state: "detached" });
  assert.equal((await records()).length, 5);
  const archive = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
  });
  await archive.add(
    "word/document.xml",
    new TextReader(
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>이력서 · 職務経歴書</w:t></w:r></w:p><w:p><w:r><w:t>QA 2026</w:t></w:r></w:p></w:body></w:document>',
    ),
  );
  const docx = Buffer.from(await archive.close());
  const png = await p.locator(".workspace-header").screenshot();
  for (const [name, original] of [
    ["sample.docx", docx],
    ["sample.png", png],
    ["sample.pdf", bytes],
    ["sample.md", Buffer.from("기술 경험\n".repeat(63) + "마지막 문장")],
  ]) {
    await create("자료 추가", name);
    await choose("분류", "이력서");
    await p.locator("input[type=file]").setInputFiles({
      name,
      buffer: original,
      mimeType: "application/octet-stream",
    });
    await saved();
    await p
      .locator(".record-body")
      .getByText(name, { exact: true })
      .first()
      .click();
    const [pdf] = await Promise.all([
      p.waitForEvent("download", { timeout: 12000 }),
      click("PDF 다운로드"),
    ]);
    const output = readFileSync(await pdf.path());
    assert.equal(
      (await PDFDocument.load(output)).getPageCount(),
      name.endsWith(".md") ? 2 : 1,
    );
    if (name.endsWith(".pdf")) assert.deepEqual(output, original);
    await pdf.saveAs(".wrangler/" + name + ".pdf");
    const [source] = await Promise.all([
      p.waitForEvent("download"),
      click("원본 다운로드"),
    ]);
    assert.equal(source.suggestedFilename(), name);
    assert.deepEqual(readFileSync(await source.path()), original);
    await click("삭제");
    await click("자료 삭제");
    await p.locator("dialog").waitFor({ state: "detached" });
  }
  await nav("모의 면접");
  await click("저장 기록");
  await p.getByText("QA 질문", { exact: true }).click();
  await p.waitForFunction(
    () => document.querySelector("audio")?.readyState > 0,
  );
  assert.equal(await p.locator("dialog input, dialog textarea").count(), 0);
  await p
    .locator("dialog")
    .getByText("QA 이전 답변", { exact: true })
    .waitFor();
  await click("닫기");
  await nav("홈");
  await p.setViewportSize({ width: 390, height: 844 });
  await btn("사이드 메뉴 열기").waitFor();
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.equal(await p.locator(".mobile-workspace-bar").count(), 1);
  await p.screenshot({ path: ".wrangler/mobile.png" });
  await click("주간");
  await click("다음 주");
  assert.equal((await days()).length, 7);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await p.screenshot({ path: ".wrangler/week-mobile.png" });
  await click("오늘");
  await p.emulateMedia({ colorScheme: "dark" });
  await click("선택한 날에 추가");
  await combo("분류").click();
  await p.getByRole("option", { name: "과제", exact: true }).click();
  await click("닫기");
  await click("변경 버리기");
  await click("사이드 메뉴 열기");
  await account.click();
  await popover.waitFor();
  await radio("다크 모드").click();
  assert.ok(
    await popover.getByRole("button", { name: "세션 종료" }).isVisible(),
  );
  await p.keyboard.press("Escape");
  await popover.waitFor({ state: "hidden" });
  assert.ok(
    await p
      .getByRole("dialog", { name: "사이드 메뉴", exact: true })
      .isVisible(),
  );
  assert.ok(await account.evaluate((el) => document.activeElement === el));
  await nav("지원 관리");
  await btn("칸반").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: account popover, theme persistence, drawer focus, entry/logout, contextual help, calendar sync controls, external AI tool connection, horizontal lanes, daily tasks, completion and undo, result filters, no company shortcuts, panel interviews, compact header, home calendar, selects/drawers, company grouping, board switches/substages/drag, closed jobs, key states, interview audio, D1 + R2 restart, PDF and original downloads, mobile dark mode, no external requests or page errors",
  );
} finally {
  await browser?.close();
  await stop();
  rmSync(state, { recursive: true, force: true });
}
