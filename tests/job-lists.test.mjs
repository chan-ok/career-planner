import { test } from "node:test";
import assert from "node:assert/strict";
import { jaText } from "../src/translations.ts";
import {
  isActiveJob, isOngoingJob, koLabel, matchesStage, previousStage,
  proposeMove, stageSnapshot, waiting,
} from "../src/stages.js";
import {
  boardResults, companyGroups, matchesRecord, previewText, shortFilename,
} from "../src/list-model.js";

const job = {
  kind: "job", id: "qa", company: "새봄", title: "QA",
  stage: "전형 진행", phase: "면접", process: "3차 면접", outcome: "예정",
};
const closed = { ...job, stage: "종료", phase: undefined, process: undefined, outcome: "사퇴" };

test("closing and changing the reason preserve only the saved stage including the round", () => {
  const before = previousStage(job, closed);
  assert.deepEqual(before, stageSnapshot(job));
  assert.equal("title" in before, false);
  assert.deepEqual(previousStage({ ...closed, previousStage: before }, {
    ...closed, outcome: "탈락", previousStage: { stage: "내정" },
  }), before);
  assert.equal(previousStage(closed, job), undefined);
  assert.equal(previousStage(undefined, { ...closed, previousStage: before }), undefined);
  assert.equal(previousStage(closed, closed), undefined);
  assert.equal(previousStage({ ...job, process: "없음" }, closed), undefined);
  const offer = { stage: "내정", offerDate: "2026-12-31", offerDecision: "승낙" };
  assert.deepEqual(previousStage(offer, closed), stageSnapshot(offer));
});

test("drag and menu use identical proposals, including hidden rounds and reopening", () => {
  assert.equal(proposeMove(job, "전형 진행", "3차"), undefined);
  assert.equal(proposeMove(job, "전형 진행", "회차 미정"), undefined);
  const fourth = proposeMove(job, "전형 진행", "4차");
  assert.equal(fourth.edit, true);
  assert.equal(fourth.target.process, "4차 면접");
  assert.equal(fourth.target.outcome, undefined);
  assert.equal(proposeMove(job, "내정").edit, false);
  assert.equal(proposeMove(job, "종료").edit, true);
  assert.equal(proposeMove({ ...job, outcome: "탈락" }, "종료").target.outcome, "탈락");
  assert.equal(proposeMove(job, "종료").target.outcome, undefined);
  for (const stage of ["검토중", "전형 진행", "내정"]) {
    assert.equal(proposeMove(closed, stage).edit, true);
  }
});

test("the rejection of an interview is distinct from closing the application", () => {
  const failed = { ...job, outcome: "탈락" };
  assert.equal(isActiveJob(failed), true);
  assert.equal(isOngoingJob(failed), false);
  assert.equal(matchesStage(failed, "전형 진행"), false);
  assert.equal(matchesStage(failed, "종료"), false);
  assert.equal(isActiveJob(closed), false);
  assert.equal(matchesStage(closed, "종료"), true);
  assert.equal(matchesStage({ ...job, outcome: "일정조정중" }, "일정조정중"), true);
});

test("search matches stored and translated labels, full-width text and waiting filters", () => {
  const doc = { ...job, phase: "서류 선고중", process: undefined, outcome: undefined };
  assert.equal(waiting(doc), true);
  assert.equal(matchesRecord(doc, "새봄 ＱＡ", jaText), true);
  assert.equal(matchesRecord({category:"constructor"}, "없는 업종", jaText), false);
  for (const query of ["選考中", "書類選考中", "서류 선고중", "서류 심사 중", "결과 대기", "結果待ち", "Ｑ　Ａ"]) {
    assert.equal(matchesRecord(doc, query, jaText), true, query);
  }
  for (const query of ["３ 次", "３차 면접", "예정", "予定"]) {
    assert.equal(matchesRecord(job, query, jaText), true, query);
  }
  const considering = { ...job, stage: "검토중" };
  assert.equal(matchesRecord(considering, "검토 중", jaText), true);
  assert.equal(koLabel("검토중"), "검토 중");
  assert.equal(koLabel("일정조정중"), "일정 조정 중");
  assert.equal(koLabel("서류 선고중"), "서류 심사 중");
  assert.deepEqual(companyGroups([doc], { query: "選考中", filter: "결과 대기" }, jaText)[0].offers, [doc]);
});

test("a hidden closed search result can be revealed without adding empty columns", () => {
  const view = { query: "qa", filter: "", showClosed: false };
  assert.deepEqual(boardResults([closed], view, jaText), { visible: [], hidden: 1 });
  assert.deepEqual(boardResults([closed], { ...view, showClosed: true }, jaText), { visible: [closed], hidden: 0 });
  assert.deepEqual(boardResults([closed], { ...view, query: "없는 공고" }, jaText), { visible: [], hidden: 0 });
});

test("same-named companies are disambiguated by ID and legacy jobs are never duplicated", () => {
  const firm = { kind: "company", id: "a", title: "새봄" };
  const second = { ...firm, id: "b" };
  const linked = { ...job, companyId: second.id, title: "디자이너" };
  const view = { query: "", filter: "" };
  const groups = companyGroups([firm, second, job, linked], view, jaText);
  assert.deepEqual(groups.map((group) => group.offers), [[], [linked], [job]]);
  assert.deepEqual(companyGroups([firm, job], view, jaText)[0].offers, [job]);
});

test("only list previews strip formatting and abbreviate filenames without losing the extension", () => {
  assert.equal(previewText("## 개발\n- **배포**\n1. C# / C++ / snake_case / Node.js 24\n* [링크](https://example.org)"),
    "개발 배포 1. C# / C++ / snake_case / Node.js 24 링크");
  assert.equal(previewText("日程 *調整* `React` 19"), "日程 調整 React 19");
  assert.equal(shortFilename("abc.txt"), "abc.txt");
  const compact = shortFilename("첨부😀".repeat(32) + ".docx");
  assert.equal(Array.from(compact).length, 30);
  assert.ok(compact.endsWith("….docx"));
});
