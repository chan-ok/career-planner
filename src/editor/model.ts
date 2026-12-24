import { validDay, validLink, validTime } from "../record-input.js";
import { categories } from "../categories.js";
import type { Entry } from "../records";
import { assessments, outcomes, phases, reasons, rounds, stages } from "../stages.js";

export { categories };

// A transition should never submit hidden values from the previous step.
export function jobFields(entry: Partial<Entry>) {
  const stage = entry.stage ?? stages[0];
  const phase = stage === "전형 진행" ? (entry.phase ?? phases[0]) : undefined;
  const process =
    phase === "면접"
      ? (entry.process ?? rounds[0])
      : phase === "역량 평가"
        ? (entry.process ?? assessments[0])
        : undefined;
  const outcome =
    stage === "종료"
      ? (entry.outcome ?? reasons[0])
      : phase === "면접"
        ? (entry.outcome ?? outcomes[0])
        : undefined;
  const offerDate = stage === "내정" ? entry.offerDate : undefined;
  const offerDecision = stage === "내정" ? entry.offerDecision : undefined;
  return { stage, phase, process, outcome, offerDate, offerDecision };
}

export function initialDraft(item: Entry): Entry {
  if (item.kind === "job") return { ...item, ...jobFields(item) };
  if (item.kind === "company" || item.kind === "interview") return item;
  return { ...item, category: item.category || categories[item.kind][0] };
}

export function changed(initial: Entry, draft: Entry) {
  // Checklist ids are a set: checking an item and clearing it again is no edit.
  const value = (v: unknown) => (Array.isArray(v) ? [...v].sort().join() : (v ?? ""));
  return (Object.keys({ ...initial, ...draft }) as (keyof Entry)[]).some(
    (key) => value(initial[key]) !== value(draft[key]),
  );
}

export function interviewFor(rows: Entry[], job: Entry): Entry {
  const existing =
    job.id &&
    rows.find(
      (row) =>
        row.kind === "event" &&
        row.jobId === job.id &&
        row.category === "면접" &&
        row.process === job.process &&
        !row.done,
    );
  if (existing) return existing;
  return {
    kind: "event",
    category: "면접",
    title: job.process || "면접",
    company: job.company,
    companyId: job.companyId,
    jobId: job.id,
    process: job.process,
  };
}

export function interviewToSchedule(rows: Entry[], event: Entry) {
  if (event.kind !== "event" || event.category !== "면접" || !event.jobId || event.done) return;
  return rows.find(
    (row) =>
      row.kind === "job" &&
      row.id === event.jobId &&
      row.stage === "전형 진행" &&
      row.phase === "면접" &&
      row.process === event.process &&
      row.outcome === "일정조정중",
  );
}

const normalize = (v?: string) => v?.normalize("NFKC").toLowerCase().replace(/\s/g, "");
// Propose a match only. Two independent records must never be silently merged.
export function similarDeadline(rows: Entry[], event: Entry) {
  if (event.kind !== "event" || event.id || event.category !== "지원 마감" || !event.date) return;
  const candidates = rows.filter(
    (row) =>
      row.kind === "job" &&
      row.stage !== "종료" &&
      row.date === event.date &&
      (event.jobId
        ? row.id === event.jobId
        : (!event.time || !row.time || event.time === row.time) &&
          (event.company && row.company
            ? normalize(row.company) === normalize(event.company)
            : normalize(row.title) === normalize(event.title))),
  );
  // With several applications to the same company, use only a unique match.
  if (candidates.length === 1) return candidates[0];
  const exact = candidates.filter((job) => normalize(job.title) === normalize(event.title));
  return exact.length === 1 ? exact[0] : undefined;
}

export function movedToFuture(original: Entry, next: Entry, now = new Date()) {
  if (!original.done || !next.date || !["job", "event"].includes(next.kind)) return false;
  if (original.date === next.date && (original.time || "") === (next.time || "")) return false;
  return new Date(next.date + "T" + (next.time || "23:59") + ":00") > now;
}

export { validLink };

export type Errors = Partial<Record<"title" | "url" | "file" | "date" | "time" | "note", string>>;
export const maxFileSize = 32 * 1024 * 1024;
export function validate(draft: Entry, file: File | undefined, t: (ko: string, ja: string) => string) {
  const errors: Errors = {};
  if (!draft.title.trim() || draft.title.trim().length > 240)
    errors.title = t(
      "공백 외의 글자를 포함해 240자 이내로 입력하세요.",
      "空白以外の文字を含めて240文字以内で入力してください。",
    );
  if (draft.kind === "event" && !draft.date)
    errors.date = t("일정 날짜를 선택하세요.", "予定の日付を選んでください。");
  if (draft.date && !validDay(draft.date))
    errors.date = t("올바른 날짜를 입력하세요.", "正しい日付を入力してください。");
  if (draft.time && !validTime(draft.time))
    errors.time = t("올바른 시간을 입력하세요.", "正しい時刻を入力してください。");
  if (draft.time && !draft.date)
    errors.time = t("시간을 입력하려면 날짜를 선택하세요.", "時刻を入力する場合は日付を選んでください。");
  if (draft.url?.trim() && !validLink(draft.url.trim()))
    errors.url = t(
      "http:// 또는 https://로 시작하고 계정 정보가 없는 주소를 입력하세요.",
      "http:// または https:// で始まり、認証情報を含まないURLを入力してください。",
    );
  if (file && (!file.size || file.size > maxFileSize))
    errors.file = t(
      "빈 파일은 첨부할 수 없습니다. 파일 한도는 32MB입니다.",
      "空のファイルは添付できません。上限は32MBです。",
    );
  const body = { ...draft, id: undefined, rev: undefined, previousStage: undefined, fileName: undefined };
  if (JSON.stringify(body).length > 45000)
    errors.note = t(
      "기록 전체가 45,000자를 넘습니다. 입력 내용을 줄여 주세요.",
      "記録全体が45,000文字を超えています。内容を短くしてください。",
    );
  return errors;
}
