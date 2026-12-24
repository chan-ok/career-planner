import assert from "node:assert/strict";

// Exercise two real pages against the same disposable Wrangler DB. Opening
// separate editors before writing guarantees a stale revision on the second save.
export async function continuity(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  const create = async () => {
    const p = await context.newPage();
    p.setDefaultTimeout(5000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    await p.getByRole("button", { name: "이 기기의 플래너 열기" }).click();
    await p.locator(".today-tasks").waitFor();
    return p;
  };
  const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
  const nav = (p, name) => p.getByRole("link", { name, exact: true }).click();
  const check = (p) => p.getByRole("checkbox", { name: /탭 간 일정/ });
  const open = (p) =>
    p.locator(".today-tasks .task-main").filter({ hasText: "탭 간 일정" }).click();
  const saved = async (p) => {
    await click(p, "저장");
    await p.locator("dialog.drawer").waitFor({ state: "detached" });
  };
  const field = (p, key) => p.locator("dialog.drawer [name=" + key + "]");
  const read = (p) =>
    p.evaluate(async () =>
      (await (await fetch("/api/records")).json()).find((row) => row.title === "탭 간 일정"),
    );
  try {
    const a = await create(),
      b = await create();
    await click(a, "선택한 날에 추가");
    await field(a, "title").fill("탭 간 일정");
    await saved(a);
    await check(b).waitFor();
    await check(a).click();
    await b.locator(".today-row[data-done=true]").filter({ hasText: "탭 간 일정" }).waitFor();
    assert.equal(await check(b).isChecked(), true);
    await open(a);
    await open(b);
    await field(a, "note").fill("첫 탭의 메모");
    await field(b, "location").fill("두 번째 탭의 장소");
    await saved(a);
    await saved(b);
    assert.equal((await read(b)).note, "첫 탭의 메모");
    assert.equal((await read(a)).location, "두 번째 탭의 장소");

    await open(a);
    await open(b);
    await field(a, "note").fill("변경된 메모");
    await field(b, "note").fill("유지할 초안");
    await saved(a);
    await click(b, "저장");
    const prompt = b.locator(".planner-confirm");
    await prompt.getByText(/유지할 초안/).waitFor();
    assert.match(await prompt.innerText(), /변경된 메모/);
    await b.screenshot({ path: ".wrangler/conflict.png" });
    await prompt.getByRole("checkbox").check();
    await click(b, "선택대로 저장");
    await b.locator("dialog.drawer").waitFor({ state: "detached" });
    assert.equal((await read(a)).note, "유지할 초안");

    await open(a);
    await field(a, "note").fill("작성 중");
    await a.goBack();
    await click(a, "계속 작성");
    assert.equal(await field(a, "note").inputValue(), "작성 중");
    await a.keyboard.press("Escape");
    await click(a, "변경 버리기");
    await a.locator("dialog.drawer").waitFor({ state: "detached" });
    assert.equal((await read(a)).note, "유지할 초안");

    await nav(b, "설정");
    await b.getByRole("combobox", { name: "언어" }).click();
    await b.getByRole("option", { name: "日本語" }).click();
    await click(a, "週間");
    await b.waitForFunction(
      () => JSON.parse(localStorage.getItem("planner.preferences.v1")).weekly,
    );
    assert.equal(await b.locator("html").getAttribute("lang"), "ja");
    await b.getByRole("combobox", { name: "言語" }).click();
    await b.getByRole("option", { name: "한국어" }).click();
    await click(a, "월간");
    await nav(b, "홈");

    await open(a);
    await open(b);
    await field(b, "note").fill("보존할 내용");
    await click(a, "삭제");
    await click(a, "일정 삭제");
    await a.locator("dialog.drawer").waitFor({ state: "detached" });
    await click(b, "저장");
    await click(b, "사본 저장");
    await b.locator("dialog.drawer").waitFor({ state: "detached" });
    assert.equal((await read(b)).note, "보존할 내용");
    await check(a).waitFor();
    await open(b);
    await click(b, "삭제");
    await click(b, "일정 삭제");
    await check(a).waitFor({ state: "detached" });
    await b.setViewportSize({ width: 390, height: 844 });
    for (const section of ["calendar", "interview", "tools"]) {
      await b.goto(url + "/settings?section=" + section);
      await b.locator("#" + section + ":focus").waitFor();
      const top = await b.locator(".mobile-workspace-bar").boundingBox();
      const card = await b.locator("#" + section).boundingBox();
      assert.ok(
        card.y >= top.y + top.height && card.y < 805,
        section + " heading should be visible",
      );
      await b.screenshot({ path: ".wrangler/anchor-" + section + ".png" });
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS: cross-tab completion, independent edits, conflict choice, back/cancel, language + weekly preferences, deleted draft recovery",
    );
  } finally {
    await context.close();
  }
}
