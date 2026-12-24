import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
// Run after npm run build. All network activity is intercepted, including
// static files, so no real preview session or local database is required.
const base = new URL("../dist/", import.meta.url);
const start = {
  kind: "job",
  title: "QA",
  id: "j1",
  rev: 1,
  company: "새봄",
  companyId: "c1",
  date: "2026-12-22",
  time: "17:00",
  done: true,
  stage: "전형 진행",
  phase: "면접",
  process: "3차 면접",
  outcome: "일정조정중",
};
const closed = {
  kind: "job",
  title: "QA 종료",
  id: "j2",
  rev: 1,
  company: "새봄",
  stage: "종료",
  outcome: "사퇴",
  previousStage: { stage: "전형 진행", phase: "면접", process: "2차 면접", outcome: "결과 대기" },
};
let rows = [
  start,
  closed,
  { kind: "resource", title: "샘플", id: "d1", rev: 1, category: "이력서", fileName: "sample.docx" },
  { kind: "company", id: "c1", rev: 1, title: "새봄" },
];
const browser = await chromium.launch({ channel: "chrome" });
const p = await browser.newPage({ viewport: { width: 1300, height: 880 } });
p.setDefaultTimeout(6000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("dialog", (d) => {
  errors.push("Unexpected native prompt: " + d.message());
  d.accept();
});
let failedDelete = false;
await p.route("**/*", async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const path = url.pathname;
  if (url.hostname !== "planner.test") return route.abort();
  if (path === "/api/session") return route.fulfill({ json: { local: true } });
  if (path === "/api/google-calendar/status")
    return route.fulfill({ json: { state: "unconfigured", events: [] } });
  if (path.startsWith("/api/records")) {
    if (req.method() === "GET")
      return route.fulfill({ json: path === "/api/records" ? rows : rows.find((r) => path.endsWith(r.id)) });
    if (req.method() === "DELETE") {
      const id = path.split("/").pop();
      if (!failedDelete) {
        failedDelete = true;
        rows = rows.map((r) => (r.id === id ? { ...r, removing: 1 } : r));
        return route.fulfill({ status: 503, json: { message: "fail" } });
      }
      rows = rows.filter((r) => r.id !== id);
      return route.fulfill({ json: { deleted: true } });
    }
    const raw = await new Response(req.postDataBuffer(), { headers: req.headers() }).formData();
    const obj = JSON.parse(raw.get("row"));
    const stored = rows.find((r) => r.id === obj.id);
    if (stored && obj.rev !== stored.rev)
      return route.fulfill({ status: 409, json: { message: "Record changed" } });
    obj.id ??= "new" + rows.length;
    obj.rev = (obj.rev || 0) + 1;
    rows = rows.filter((r) => r.id !== obj.id).concat(obj);
    return route.fulfill({ json: obj });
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
const click = (name, scope = p) => scope.getByRole("button", { name, exact: true }).click();
const d = p.locator("dialog.drawer");
const confirm = p.locator("dialog.planner-confirm");
const clickIn = (name) => click(name, d);
const ask = (name) => click(name, confirm);
const choose = async (name, option) => {
  await d.getByRole("combobox", { name, exact: true }).click();
  await p.getByRole("option", { name: option, exact: true }).click();
};
const fill = (name, value) => d.locator("[name=" + name + "]").fill(value);
const hidden = () => d.waitFor({ state: "detached" });
const qa = () => p.locator('[data-record-id="j1"] .record-body').click();
try {
  await p.goto("http://planner.test/applications");
  await p.locator(".start-screen button.primary").click();
  await qa();
  await fill("note", "메모");
  await d.getByRole("combobox", { name: "지원 단계" }).click();
  await p.getByRole("listbox").waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("listbox").waitFor({ state: "hidden" });
  assert.equal(await confirm.count(), 0);
  await p.keyboard.press("Escape");
  await ask("계속 작성");
  assert.equal(await d.locator("[name=note]").inputValue(), "메모");
  await p.goBack();
  await ask("변경 버리기");
  await hidden();
  assert.equal(rows[0].note, undefined);
  console.log("PASSED escape/continue/back/discard");
  await qa();
  await fill("date", "2099-01-01");
  await clickIn("저장");
  await ask("다시 할 일로 전환");
  await hidden();
  assert.equal(rows.find((r) => r.id === "j1").done, false);
  console.log("PASSED change completed date");
  await qa();
  await fill("date", "");
  assert.equal(await d.locator("[name=time]").inputValue(), "");
  await p.keyboard.press("Escape");
  await ask("변경 버리기");
  await hidden();
  assert.equal(rows.find(r => r.id === "j1").time, "17:00");
  await qa();
  await fill("note", "내 메모");
  await fill("url", "https://example.org/updated");
  assert.equal(
    await d.getByRole("link", { name: /링크 열기/ }).getAttribute("href"),
    "https://example.org/updated",
  );
  rows = rows.map((row) =>
    row.id === "j1" ? { ...row, rev: row.rev + 1, note: "다른 탭", location: "새 장소" } : row,
  );
  await clickIn("저장");
  await confirm.getByRole("checkbox", { name: /내 메모/ }).check();
  await ask("선택대로 저장");
  await hidden();
  assert.equal(rows.find((r) => r.id === "j1").note, "내 메모");
  assert.equal(rows.find((r) => r.id === "j1").location, "새 장소");
  assert.equal(rows.find((r) => r.id === "j1").url, "https://example.org/updated");
  console.log("PASSED field conflict and live link");
  await qa();
  await clickIn("공고 저장 후 면접 일정 추가");
  await d.getByRole("heading", { name: "일정 추가" }).waitFor();
  assert.equal(await d.locator("[name=title]").inputValue(), "3차 면접");
  assert.equal(await d.locator("[name=date]").inputValue(), "");
  await fill("date", "2099-01-06");
  await fill("time", "16:00");
  await clickIn("저장");
  await hidden();
  assert.equal(rows.find((r) => r.id === "j1").outcome, "예정");
  assert.equal(rows.find((r) => r.kind === "event").jobId, "j1");
  assert.equal(rows.find((r) => r.kind === "event").companyId, "c1");
  await qa();
  await clickIn("공고 저장 후 면접 일정 수정");
  await d.getByRole("heading", { name: "일정 수정" }).waitFor();
  assert.equal(await d.locator("[name=time]").inputValue(), "16:00");
  await clickIn("닫기");
  await hidden();
  console.log("PASSED schedule create/edit");
  await qa();
  const list = d.locator(".checklist");
  assert.equal(await list.getAttribute("open"), null);
  await list.locator("summary").first().click();
  await list.getByRole("checkbox", { name: /사례 3~4개/ }).check();
  await list.getByText("1/8", { exact: true }).waitFor();
  assert.equal(await d.evaluate((d) => d.scrollWidth <= d.clientWidth), true);
  await clickIn("저장");
  await hidden();
  assert.deepEqual(rows.find((r) => r.id === "j1").checks, ["interview-third.axes"]);
  console.log("PASSED preparation checklist");
  await p.getByRole("switch", { name: "종료 표시" }).click();
  await p.locator('[data-record-id="j2"] .record-body').click();
  await clickIn("종료 전 상태로 복구 · 2차 면접 · 결과 대기");
  await clickIn("저장");
  await ask("종료 해제 후 저장");
  await hidden();
  assert.equal(rows.find((r) => r.id === "j2").outcome, "결과 대기");
  console.log("PASSED restore stage");
  await qa();
  await choose("지원 단계", "내정");
  await choose("내정 결정", "승낙");
  await fill("offerDate", "2099-02-15");
  await choose("다음으로 검토할 지원", "새봄 · QA 종료");
  await clickIn("내정 저장 후 선택한 지원 검토");
  await p.waitForFunction(() => document.querySelector("dialog.drawer [name=title]")?.value === "QA 종료");
  assert.equal(await d.locator("[name=title]").inputValue(), "QA 종료");
  assert.equal(rows.find((r) => r.id === "j1").offerDate, "2099-02-15");
  assert.equal(rows.find((r) => r.id === "j1").date, "2099-01-01");
  assert.equal(rows.find((r) => r.id === "j2").outcome, "결과 대기");
  await clickIn("닫기");
  await hidden();
  console.log("PASSED offer decision and manual review");
  await click("캘린더");
  await click("일정 추가");
  await choose("분류", "지원 마감");
  await choose("관련 공고", "새봄 · QA");
  await clickIn("저장");
  await ask("기존 마감 사용");
  await hidden();
  assert.equal(rows.filter((r) => r.kind === "event").length, 1);
  console.log("PASSED reuse deadline");
  await p.setViewportSize({ width: 320, height: 620 });
  await p.goto("http://planner.test/references");
  await click("자료 추가");
  await fill("title", "    ");
  await fill("url", "javascript:bad");
  await clickIn("저장");
  await d.locator("[aria-invalid=true]").first().waitFor();
  assert.equal(await d.locator("[aria-invalid=true]").count(), 2);
  assert.equal(await d.evaluate((d) => d.scrollWidth <= d.clientWidth), true);
  await clickIn("취소");
  await ask("변경 버리기");
  await hidden();
  console.log("PASSED mobile field errors");
  await p.evaluate(() => localStorage.setItem("planner.preferences.v1", JSON.stringify({ ja: true })));
  await p.reload();
  await p.getByText("샘플", { exact: true }).first().click();
  await d.getByText(/本文のテキストのみ/).waitFor();
  await d.getByRole("button", { name: "閉じる" }).click();
  await hidden();
  console.log("PASSED Japanese DOCX warning");
  await p.evaluate(() => localStorage.removeItem("planner.preferences.v1"));
  await p.reload();
  await p.getByText("샘플", { exact: true }).first().click();
  await d.getByText(/본문 텍스트만/).waitFor();
  await choose("분류", "기타");
  assert.equal(await d.getByRole("button", { name: "PDF 다운로드" }).count(), 0);
  await clickIn("삭제");
  await ask("자료 삭제");
  await d.getByText(/편집할 수 없/).waitFor();
  assert.equal(await d.getByRole("button", { name: "저장" }).isDisabled(), true);
  await clickIn("삭제 다시 시도");
  await ask("삭제 다시 시도");
  await hidden();
  console.log("PASSED file delete retry");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
