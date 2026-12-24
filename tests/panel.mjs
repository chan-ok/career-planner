import assert from "node:assert/strict";
// A short test tone ensures the browser really decodes and finishes audio, without an API bill.
function tone() {
  const data = Buffer.alloc(44 + 6400);
  data.write("RIFF", 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(8000, 24);
  data.writeUInt32LE(16000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(6400, 40);
  for (let i = 0; i < 3200; i++)
    data.writeInt16LE(Math.round(300 * Math.sin(i * 0.2)), 44 + i * 2);
  return data;
}
// The analysis of one posting, with the paid request replaced by a fixed answer.
// It opens with the posting chosen in the lobby.
async function analysisCheck(p, confirm, posting) {
  const pattern = "**/api/analysis/*";
  const point = (point, more) => ({ point, basis: "QA 근거 " + "긴 설명 ".repeat(30), ...more });
  const question = (question) => ({ question, purpose: "QA 의도" });
  let result = null;
  const respond = (route) => {
    const r = route.request();
    if (r.method() === "POST") {
      assert.deepEqual(r.postDataJSON(), { consent: true, locale: "ko", language: "ja" });
      result = {
        report: {
          expectations: [
            point("QA 기대 역량", { certainty: "confirmed" }),
            point("QA 추정 역량", { certainty: "inferred" }),
          ],
          contributions: [point("QA 기여")],
          careerAlignment: [],
          expectedQuestions: [question("自己紹介をお願いします。")],
          reverseQuestions: [question("チームの体制を教えてください。")],
        },
        language: "ja",
        generated: Date.now(),
        stale: false,
      };
    }
    return route.fulfill({ json: { result } });
  };
  await p.route(pattern, respond);
  const tab = (name) => p.getByRole("button", { name, exact: true }).click();
  await tab("공고 분석");
  const scope = p.locator(".job-analysis");
  await scope.getByText(/아직 분석하지 않았습니다/).waitFor();
  assert.equal(await scope.getByRole("combobox").innerText(), posting);
  await scope.getByRole("button", { name: "AI 분석", exact: true }).click();
  await confirm.getByText(/자기분석 \d+건을 OpenAI로 보냅니다/).waitFor();
  await confirm.getByRole("button", { name: "동의하고 분석" }).click();
  await scope.getByText("QA 기대 역량", { exact: true }).waitFor();
  await scope.getByText("명시됨", { exact: true }).waitFor();
  await scope.getByText("추정", { exact: true }).waitFor();
  await scope.getByText(/연결할 근거를 찾지 못했습니다/).waitFor();
  await scope.locator("strong[lang=ja]").nth(1).waitFor();
  const { width, height } = p.viewportSize();
  for (const w of [320, 768, 1380]) {
    await p.setViewportSize({ width: w, height: 920 });
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.screenshot({ path: `.wrangler/panel-analysis-${w}.png`, fullPage: true });
  }
  await p.setViewportSize({ width, height });
  await tab("새 면접");
  await p.unroute(pattern, respond);
}
export async function panelCheck(p, live, records) {
  const scope = p.locator(".panel-room");
  const btn = (name) => scope.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const history = p.getByRole("button", { name: "저장 기록", exact: true });
  const confirm = p.locator(".planner-confirm");
  const noTyping = async () =>
    assert.equal(
      await p
        .locator(
          ".panel-room input:not([type=checkbox]):not([type=hidden]):not([aria-hidden=true]),.panel-room textarea, [contenteditable=true], dialog textarea, dialog input, .workspace [name=answer], .workspace [name=note]",
        )
        .count(),
      0,
    );
  await scope.waitFor();
  await noTyping();
  assert.equal(await scope.locator("figure").count(), 4);
  assert.equal(
    await p
      .getByRole("button", { name: /체험 시작|면접 연습|예시 넣기/ })
      .count(),
    0,
  );
  if (!live) {
    await btn("모의 면접 설정 열기").waitFor();
    await p.screenshot({ path: ".wrangler/panel-ready.png" });
    assert.equal(await btn("AI 면접 시작").count(), 0);
    await history.click();
    await p
      .getByText("저장한 면접 기록이 없습니다.", { exact: true })
      .waitFor();
    await p.getByRole("button", { name: "새 면접", exact: true }).click();
    await click("모의 면접 설정 열기");
    await p
      .locator(".interview-setup code")
      .filter({ hasText: ".dev.vars" })
      .waitFor();
    assert.doesNotMatch(
      await p.locator(".interview-setup").innerText(),
      /Cloudflare/,
    );
    await p.goBack();
    await btn("모의 면접 설정 열기").waitFor();
    return;
  }
  const rows = await records();
  const job = rows.find(
    (row) =>
      row.kind === "job" &&
      row.stage !== "종료" &&
      row.outcome !== "탈락" &&
      row.company,
  );
  assert.ok(job);
  const other = { ...job, company: "가상 동명 기업", id: "duplicate-role" };
  const duplicate = (route) => route.fulfill({ json: [...rows, other] });
  await p.route("**/api/records", duplicate);
  await p.evaluate(
    (jobId) => history.replaceState({ ...history.state, jobId }, ""),
    other.id,
  );
  await p.reload();
  const roles = scope.getByRole("combobox", { name: /지원 직무/ });
  assert.equal(await roles.innerText(), other.company + " · " + other.title);
  await roles.click();
  await p
    .getByRole("option", {
      name: other.company + " · " + other.title,
      exact: true,
    })
    .waitFor();
  await p
    .getByRole("option", { name: job.company + " · " + job.title, exact: true })
    .click();
  await p.unroute("**/api/records", duplicate);
  await p.evaluate(() =>
    history.replaceState({ ...history.state, jobId: undefined }, ""),
  );
  await analysisCheck(p, confirm, job.company + " · " + job.title);
  assert.equal(await roles.innerText(), job.company + " · " + job.title);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.evaluate(() => scrollTo(0, 0));
  const onScreen = (el) => {
    const { top, bottom } = el.getBoundingClientRect();
    return top >= 0 && bottom <= innerHeight;
  };
  assert.ok(await btn("AI 면접 시작").evaluate(onScreen));
  await p.screenshot({ path: ".wrangler/panel-lobby.png" });
  await p.evaluate(() => {
    const orig = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async () => {
      navigator.mediaDevices.getUserMedia = orig;
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await click("카메라 켜기");
  await scope
    .getByRole("alert")
    .filter({ hasText: /카메라 권한/ })
    .waitFor();
  await btn("카메라 다시 시도").waitFor();
  assert.ok(await btn("카메라 없이 계속하기").evaluate(onScreen));
  await p.screenshot({ path: ".wrangler/panel-camera-denied.png" });
  await click("카메라 없이 계속하기");
  await p.setViewportSize({ width: 1380, height: 920 });
  let failures = 0,
    clips = 0,
    spoken = [];
  const firstTranscript = Promise.withResolvers();
  const pattern = "**/api/panel/*";
  const intercept = async (route) => {
    const r = route.request(),
      endpoint = r.url().split("/").pop();
    if (endpoint === "transcribe") {
      assert.match(r.headers()["content-type"], /multipart/);
      assert.ok(r.postDataBuffer().length > 600);
      clips++;
      if (clips === 1) await firstTranscript.promise;
      return route.fulfill({ json: { text: `QA 음성 답변 ${clips}` } });
    }
    const b = r.postDataJSON();
    assert.equal(b.consent, true);
    assert.equal(b.language, "ja");
    assert.ok(!JSON.stringify(b).includes("QA 강점"));
    if (endpoint === "speech") {
      if (!failures++) {
        return route.fulfill({ status: 502, json: { code: "provider" } });
      }
      spoken.push(b.speaker);
      return route.fulfill({ contentType: "audio/wav", body: tone() });
    }
    assert.equal(b.role, job.title.slice(0, 100));
    assert.ok(!Object.hasOwn(b, "jobId") && !Object.hasOwn(b, "company"));
    if (endpoint === "review") {
      assert.equal(b.turns.length, 5);
      return route.fulfill({
        json: { reply: "練習用返信", feedback: "QA 면접 피드백" },
      });
    }
    assert.equal(endpoint, "question");
    if (b.turns.length === 3) assert.equal(b.turns[2].answer, "QA 음성 답변 3");
    return route.fulfill({
      json: {
        question: `テスト質問 ${b.turns.length + 1}`,
      },
    });
  };
  await p.route(pattern, intercept);
  await click("60분");
  await scope.getByText(/약 60분 동안.*마지막 4분은 역질문/).waitFor();
  await click("5문항");
  await click("日本語");
  assert.ok(await btn("AI 면접 시작").isDisabled());
  await scope.locator("input[type=checkbox]").check();
  await click("AI 면접 시작");
  await btn("음성 다시 요청").waitFor();
  assert.equal(
    await p.locator('[data-example="interview"]:visible').count(),
    0,
  );
  assert.equal(await btn("답변 시작").count(), 0);
  await click("음성 다시 요청");
  await btn("답변 시작").waitFor();
  await click("카메라 켜기");
  await p.waitForFunction(
    () =>
      document
        .querySelector(".panel-room video")
        ?.srcObject?.getVideoTracks()[0]?.readyState === "live",
    null,
    { timeout: 12000 },
  );
  await p.evaluate(
    () =>
      (window.qaTrack = document
        .querySelector(".panel-room video")
        .srcObject.getTracks()[0]),
  );
  await click("일시 정지");
  assert.equal(await p.evaluate(() => window.qaTrack.readyState), "ended");
  await click("계속하기");
  await p.evaluate(() => {
    const orig = navigator.mediaDevices.getUserMedia.bind(
      navigator.mediaDevices,
    );
    navigator.mediaDevices.getUserMedia = async () => {
      navigator.mediaDevices.getUserMedia = orig;
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await click("답변 시작");
  await scope.getByText(/마이크 권한/).waitFor();
  await noTyping();
  assert.equal(clips, 0);
  for (let i = 0; i < 5; i++) {
    if (i === 0) await click("마이크 다시 연결");
    else await click(i === 4 ? "역질문하기" : "답변 시작");
    await btn("답변 마치기").waitFor({ timeout: 12000 });
    await noTyping();
    if (i === 1) {
      await click("일시 정지");
      await confirm
        .getByRole("button", { name: "녹음 취소 후 정지" })
        .waitFor();
      await p.keyboard.press("Escape");
      await btn("답변 마치기").waitFor();
      await p.setViewportSize({ width: 390, height: 844 });
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await scope.screenshot({ path: ".wrangler/panel-mobile.png" });
      await p.evaluate(() => {
        Object.defineProperty(document, "hidden", {
          configurable: true,
          value: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        delete document.hidden;
      });
      await scope
        .getByText(/마지막 답변이 제출되지 않았습니다.*제출 완료 1개.*2번 질문/)
        .waitFor();
      assert.equal(clips, 1);
      await click("계속하기");
      await click("답변 시작");
      await btn("답변 마치기").waitFor({ timeout: 12000 });
      await p.setViewportSize({ width: 1380, height: 920 });
    }
    await p.waitForTimeout(700);
    await click("답변 마치기");
    if (i === 0) {
      // The first answer can arrive while the "no answers yet" prompt is open.
      await history.click();
      const leave = confirm.getByRole("button", { name: "중단하고 이동" });
      await leave.waitFor();
      firstTranscript.resolve();
      await scope.getByText("2 / 5", { exact: true }).waitFor();
      await leave.click();
      await confirm.getByRole("button", { name: "계속 보기" }).click();
    }
  }
  await scope.getByText("QA 면접 피드백", { exact: true }).waitFor();
  await noTyping();
  assert.equal(clips, 5);
  assert.deepEqual(spoken.slice(0, 5), [0, 1, 2, 2, 0]);
  await click("대기실로");
  await confirm.getByRole("button", { name: "계속 보기" }).waitFor();
  await p.keyboard.press("Escape");
  await scope.getByText("QA 면접 피드백", { exact: true }).waitFor();
  const keepReview = async () => {
    await confirm.getByRole("button", { name: "계속 보기" }).click();
    await scope.getByText("QA 면접 피드백", { exact: true }).waitFor();
    assert.equal(
      (await records()).filter((r) => r.kind === "interview").length,
      0,
    );
  };
  await p.getByRole("link", { name: "홈", exact: true }).click();
  await keepReview();
  // Simulate Back within the same document without leaving the isolated test app.
  await p.evaluate(() => {
    history.pushState(history.state, "", location.href);
    history.back();
  });
  await keepReview();
  const failSave = (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 500, json: { message: "unavailable" } })
      : route.continue();
  await p.route("**/api/records", failSave);
  await history.click();
  await confirm.getByRole("button", { name: "저장하고 이동" }).click();
  await scope
    .getByRole("alert")
    .filter({ hasText: /저장 실패/ })
    .waitFor();
  await scope.getByText("QA 면접 피드백", { exact: true }).waitFor();
  await p.unroute("**/api/records", failSave);
  await history.click();
  await confirm.getByRole("button", { name: "저장하지 않고 이동" }).waitFor();
  await confirm.getByRole("button", { name: "저장하고 이동" }).click();
  await p
    .locator(".record-body")
    .filter({ hasText: "3인 AI 면접" })
    .first()
    .waitFor();
  const saved = (await records()).find((x) => x.category === "패널 면접");
  assert.ok(saved);
  assert.equal(saved.jobId, job.id);
  assert.match(saved.answer, /QA 음성 답변 3/);
  assert.equal(saved.note.includes("QA 면접 피드백"), true);
  assert.equal(saved.fileName, undefined);
  // Every answer keeps its own recording, playable from the saved record.
  const recordings = await p.evaluate(
    async (id) => (await fetch("/api/clips/" + id)).json(),
    saved.id,
  );
  assert.deepEqual(
    recordings.map(({ turn }) => turn),
    [1, 2, 3, 4, 5],
  );
  assert.ok(recordings.every(({ size, mime }) => size > 600 && mime.startsWith("audio/")));
  await p.route("**/api/interview-status", (route) =>
    route.fulfill({ status: 500, json: { message: "unavailable" } }),
  );
  await p.reload();
  await scope.getByText("키 확인 실패", { exact: true }).waitFor();
  await history.click();
  await p.unroute("**/api/interview-status");
  await p.locator(".record-body").filter({ hasText: saved.title }).click();
  assert.match(await p.locator("dialog").innerText(), /QA 음성 답변 1/);
  await p.locator("dialog audio").nth(4).waitFor();
  assert.equal(
    await p.locator("dialog audio").first().evaluate(async (audio) => {
      await audio.play();
      audio.pause();
      return audio.error;
    }),
    null,
  );
  await noTyping();
  await p.getByRole("button", { name: "삭제", exact: true }).click();
  await confirm.locator(".discard").click();
  await p.locator("dialog").waitFor({ state: "detached" });
  await p.unroute(pattern, intercept);
  // Preserve coverage for recordings created before the voice-room migration.
  await p.evaluate(async (bytes) => {
    const form = new FormData();
    form.set(
      "row",
      JSON.stringify({
        kind: "interview",
        category: "일반",
        title: "QA 질문",
        answer: "QA 이전 답변",
      }),
    );
    form.set(
      "file",
      new Blob([new Uint8Array(bytes)], { type: "audio/wav" }),
      "old.wav",
    );
    const res = await fetch("/api/records", { method: "POST", body: form });
    if (!res.ok) throw Error("legacy fixture " + res.status);
  }, Array.from(tone()));
  await p.reload();
  await history.click();
  await p.getByText("QA 질문", { exact: true }).waitFor();
}
