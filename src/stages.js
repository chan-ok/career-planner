export const stages = ["검토중", "전형 진행", "내정", "종료"];
export const phases = ["서류 선고중", "역량 평가", "면접"];
export const assessments = ["코딩테스트", "적성검사", "과제"];
export const rounds = [
  "캐주얼 면담",
  "1차 면접",
  "2차 면접",
  "3차 면접",
  "4차 면접",
  "5차 면접",
  "최종 면접",
];
export const outcomes = ["일정조정중", "예정", "결과 대기", "통과", "탈락"];
export const reasons = ["사퇴", "탈락"];

// Kanban columns under 전형 진행. Interview columns follow `rounds` one to one;
// 회차 미정 keeps interviews whose round is missing or unknown visible.
const roundColumns = ["캐주얼", "1차", "2차", "3차", "4차", "5차", "최종"];
const undecided = "회차 미정";
export const boardColumns = ["서류 선고중", "역량 평가", ...roundColumns, undecided];

/** @param {{ phase?: string, process?: string }} job @returns {string} */
export function boardColumn(job) {
  if (job.phase === "역량 평가") return "역량 평가";
  if (job.phase !== "면접") return phases[0];
  const round = rounds.indexOf(job.process ?? "");
  return round < 0 ? undecided : roundColumns[round];
}

/** @param {{ phase?: string, process?: string }[]} jobs @param {boolean} showEmpty @returns {string[]} */
export function visibleBoardColumns(jobs, showEmpty) {
  const used = new Set(jobs.map(boardColumn));
  return boardColumns.filter(
    (column) => used.has(column) || (showEmpty && column !== undecided),
  );
}

/** Fields a job takes when it is added to or dropped on a column. 회차 미정 has
 * no round to give, so it takes no cards and returns undefined.
 * @param {string} column @returns {{ phase: string, process?: string } | undefined} */
export function columnFields(column) {
  if (column === undecided) return undefined;
  const round = roundColumns.indexOf(column);
  return round >= 0 ? { phase: "면접", process: rounds[round] } : { phase: column };
}

// Display aliases never change the values sent to the Worker.
export function koLabel(value) {
  switch (value) {
    case "검토중": return "검토 중";
    case "서류 선고중": return "서류 심사 중";
    case "일정조정중": return "일정 조정 중";
    default: return value;
  }
}

export function isActiveJob(job) {
  return job.kind === "job" && job.stage !== "종료";
}

export function isOngoingJob(job) {
  return job.kind === "job" && job.stage === "전형 진행" && job.outcome !== "탈락";
}

export function waiting(job) {
  return isOngoingJob(job) &&
    (job.phase === phases[0] || job.outcome === "결과 대기");
}

export const stageFilters = ["", ...stages, "결과 대기", "일정조정중"];

export function matchesStage(job, filter) {
  switch (filter) {
    case "": return true;
    case "전형 진행": return isOngoingJob(job);
    case "결과 대기": return waiting(job);
    case "일정조정중": return isOngoingJob(job) && job.outcome === filter;
    default: return job.stage === filter;
  }
}

/** @typedef {{stage?: string, phase?: string, process?: string, outcome?: string,
 * offerDate?: string, offerDecision?: "검토 중"|"승낙"|"거절"}} Stage */
/** @param {Stage} job */
export function stageSnapshot(job) {
  const { stage, phase, process, outcome, offerDate, offerDecision } = job;
  return { stage, phase, process, outcome, offerDate, offerDecision };
}

// The previous state only comes from the server's existing record. A client
// cannot manufacture history, even when editing the reason for closure.
export function previousStage(prev, next) {
  if (!prev || next.stage !== "종료") return;
  const saved = prev.stage === "종료" ? prev.previousStage : prev;
  if (!saved || !stages.includes(saved.stage) || saved.stage === "종료") return;
  if (saved.stage === "전형 진행") {
    if (!phases.includes(saved.phase)) return;
    if (saved.phase === "역량 평가" && !assessments.includes(saved.process)) return;
    if (saved.phase === "면접" &&
       (!rounds.includes(saved.process) || !outcomes.includes(saved.outcome))) return;
  }
  return stageSnapshot(saved);
}

/** @param {Stage} job @param {string} stage @param {string} [column] */
export function proposeMove(job, stage, column) {
  if (job.stage === stage && (!column || boardColumn(job) === column)) return;
  const details = column ? columnFields(column) : { phase: undefined };
  if (!details || !stages.includes(stage)) return;
  const target = stageSnapshot({ stage, ...details });
  if (stage === "종료" && job.outcome === "탈락") target.outcome = "탈락";
  // Additional answers (round result, assessment type, closing reason) and
  // reopening a closed job always go through the same status editor.
  const edit = job.stage === "종료" || stage === "종료" ||
    target.phase === "면접" || target.phase === "역량 평가";
  return { target, edit };
}
