import test from "node:test";
import assert from "node:assert/strict";
import { checklist, progress, toggle } from "../src/checklist.js";
import { mergeDraft } from "../src/recordMerge.ts";
import { assessments, outcomes, rounds } from "../src/stages.js";
import { setup } from "./harness.mjs";

const base = { kind: "job", title: "가상 공고" };
const interview = (process, outcome = "예정") => ({
  ...base,
  stage: "전형 진행",
  phase: "면접",
  process,
  outcome,
});
const assessment = (process) => ({ ...base, stage: "전형 진행", phase: "역량 평가", process });
const statuses = [
  { ...base, stage: "검토중" },
  { ...base, stage: "전형 진행", phase: "서류 선고중" },
  ...assessments.map(assessment),
  ...rounds.flatMap((round) => outcomes.map((outcome) => interview(round, outcome))),
  { ...base, stage: "내정" },
  { ...base, stage: "종료", outcome: "사퇴" },
];
const ids = (job) => checklist(job).flatMap((group) => group.items.map((item) => item.id));
const labels = (job) => checklist(job).map((group) => group.ko);

test("each posting status shows its own preparation items", () => {
  const cases = [
    [{ ...base, stage: "검토중" }, ["지원 검토", "지원 서류"]],
    [{ ...base, stage: "전형 진행", phase: "서류 선고중" }, ["제출 후 확인", "전형 일정"]],
    [assessment("코딩테스트"), ["평가 준비", "전형 일정"]],
    [interview("1차 면접"), ["면접 준비", "전형 일정"]],
    [interview("1차 면접", "일정조정중"), ["면접 준비", "전형 일정"]],
    [interview("1차 면접", "결과 대기"), ["면접 후 정리"]],
    [{ ...base, stage: "내정" }, ["내정 확인"]],
    [{ ...base, stage: "종료", outcome: "탈락" }, ["지원 마무리"]],
  ];
  for (const [job, expected] of cases) assert.deepEqual(labels(job), expected);
  // Older records can lack a round. They still get the interview items.
  assert.deepEqual(labels(interview(undefined)), ["면접 준비", "전형 일정"]);
});

test("every item has a distinct id and both languages", () => {
  for (const job of statuses) {
    const own = ids(job);
    assert.equal(new Set(own).size, own.length);
    for (const group of checklist(job))
      for (const text of [group, ...group.items]) {
        assert.match(text.ko, /[가-힣]/);
        assert.match(text.ja, /[ぁ-んァ-ヶ一-龠]/);
        assert.doesNotMatch(text.ja, /[가-힣]/);
      }
  }
});

test("interview rounds and assessments keep separate checks", () => {
  const steps = [...rounds.map((round) => interview(round)), ...assessments.map(assessment)].map(ids);
  assert.equal(new Set(steps.flat()).size, steps.flat().length);
  const checks = ids(interview("1차 면접"));
  assert.deepEqual(progress({ ...interview("1차 면접"), checks }), { done: 8, total: 8 });
  assert.deepEqual(progress({ ...interview("2차 면접"), checks }), { done: 0, total: 8 });
  assert.deepEqual(progress(interview("2차 면접")), { done: 0, total: 8 });
});

test("a toggle only changes its own item and clearing the last one leaves no empty list", () => {
  const [first, second] = ids(statuses[0]);
  assert.deepEqual(toggle(undefined, first, true), [first]);
  assert.deepEqual(toggle([first, "later.item"], second, true).sort(), [first, second, "later.item"].sort());
  assert.deepEqual(toggle([first, "later.item"], first, false), ["later.item"]);
  assert.deepEqual(toggle([first], first, true), [first]);
  assert.equal(toggle([first], first, false), undefined);
});

test("checks edited in two windows are combined item by item without a conflict", () => {
  const job = { ...base, id: "one", rev: 1, checks: ["a.one", "a.two"] };
  const combined = (mine, latest, from = job) =>
    mergeDraft(from, { ...job, checks: mine }, { ...job, rev: 2, checks: latest });
  const { merged, conflicts } = combined(["a.one", "a.two", "a.mine"], ["a.two", "a.theirs"]);
  assert.deepEqual(conflicts, []);
  assert.deepEqual(merged.checks.sort(), ["a.mine", "a.theirs", "a.two"]);
  assert.deepEqual(combined(undefined, ["a.one", "a.two", "a.theirs"]).merged.checks, ["a.theirs"]);
  assert.equal(Object.hasOwn(combined(undefined, undefined).merged, "checks"), false);
  // Without the starting point nothing may be dropped silently.
  assert.deepEqual(combined(["a.mine"], ["a.theirs"], null).merged.checks.sort(), ["a.mine", "a.theirs"]);
});

test("a posting stores the checks of every step, sorted, and refuses anything else", async (t) => {
  const { send, login } = await setup(t);
  await login();
  const all = [...new Set(statuses.flatMap(ids))];
  const created = await send("records", "POST", { ...base, stage: "검토중", checks: [...all, all[0]] });
  assert.equal(created.status, 201);
  const row = await created.json();
  assert.deepEqual(row.checks, [...all].sort());
  for (const checks of ["a.one", [1], ["제출.완료"], ["no-dot"], ["a.b.c"], [{}], [""]])
    assert.equal((await send("records", "POST", { ...base, stage: "검토중", checks })).status, 400);
  const cleared = await send("records/" + row.id, "PUT", { ...row, checks: undefined });
  assert.equal(Object.hasOwn(await cleared.json(), "checks"), false);
  const event = await send("records", "POST", {
    kind: "event",
    title: "설명회",
    date: "2026-12-22",
    checks: ["a.one"],
  });
  assert.equal(Object.hasOwn(await event.json(), "checks"), false);
});
