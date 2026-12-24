import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boardColumns,
  boardColumn,
  visibleBoardColumns,
  columnFields,
  rounds,
} from "../src/stages.js";

const interview = (process) => ({
  stage: "전형 진행",
  phase: "면접",
  process,
  outcome: "예정",
});

test("전형 진행 columns run from documents to the final interview, then 회차 미정", () => {
  assert.deepEqual(boardColumns, [
    "서류 선고중",
    "역량 평가",
    "캐주얼",
    "1차",
    "2차",
    "3차",
    "4차",
    "5차",
    "최종",
    "회차 미정",
  ]);
});

test("jobs sort into columns by phase and interview round", () => {
  assert.equal(boardColumn({ stage: "전형 진행", phase: "서류 선고중" }), "서류 선고중");
  assert.equal(boardColumn({ stage: "전형 진행" }), "서류 선고중", "server default phase");
  assert.equal(
    boardColumn({ stage: "전형 진행", phase: "역량 평가", process: "과제" }),
    "역량 평가",
  );
  assert.equal(boardColumn(interview("캐주얼 면담")), "캐주얼");
  assert.equal(boardColumn(interview("1차 면접")), "1차");
  assert.equal(boardColumn(interview("5차 면접")), "5차");
  assert.equal(boardColumn(interview("최종 면접")), "최종");
});

test("interviews without a known round stay visible under 회차 미정", () => {
  assert.equal(boardColumn(interview(undefined)), "회차 미정");
  assert.equal(boardColumn(interview("6차 면접")), "회차 미정");
  assert.equal(boardColumn(interview("과제")), "회차 미정");
});

test("every interview round the editor offers has its own column", () => {
  for (const round of rounds)
    assert.notEqual(boardColumn(interview(round)), "회차 미정", round);
});

test("empty columns show only on request, and 회차 미정 only when it has jobs", () => {
  const jobs = [
    { stage: "전형 진행", phase: "역량 평가", process: "과제" },
    interview("3차 면접"),
  ];
  const withoutUndecided = boardColumns.filter((c) => c !== "회차 미정");
  assert.deepEqual(visibleBoardColumns(jobs, false), ["역량 평가", "3차"]);
  assert.deepEqual(visibleBoardColumns(jobs, true), withoutUndecided);
  assert.deepEqual(visibleBoardColumns([], true), withoutUndecided);
  const undecided = [...jobs, interview(undefined)];
  assert.deepEqual(visibleBoardColumns(undecided, false), ["역량 평가", "3차", "회차 미정"]);
  assert.deepEqual(visibleBoardColumns(undecided, true), boardColumns);
});

test("each column a card can enter proposes fields that sort back into it", () => {
  for (const column of boardColumns.filter((c) => c !== "회차 미정"))
    assert.equal(
      boardColumn({ stage: "전형 진행", ...columnFields(column) }),
      column,
      column,
    );
  assert.deepEqual(columnFields("3차"), { phase: "면접", process: "3차 면접" });
  assert.deepEqual(columnFields("역량 평가"), { phase: "역량 평가" });
});

test("회차 미정 has no round to give, so new and moved cards cannot enter it", () => {
  assert.equal(columnFields("회차 미정"), undefined);
});
