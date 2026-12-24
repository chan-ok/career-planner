import type { Entry } from "./records";

type Field = keyof Entry;
type Group = { label: string; fields: Field[] };
// Related fields form one choice. For example a round from one revision must
// never be saved alongside the outcome of an unrelated round.
const recordFields: Group[] = [
  {
    label: "지원 단계",
    fields: ["stage", "phase", "process", "outcome", "offerDate", "offerDecision"],
  },
  { label: "기업", fields: ["company", "companyId", "jobId"] },
  { label: "분류", fields: ["category"] },
];
// Relinking an interview also sets its round. Never transfer a round to a
// different job or restore one after the event was changed to a non-interview.
const eventFields: Group[] = [
  { label: "일정 분류와 공고 연결", fields: ["category", "company", "companyId", "jobId", "process"] },
];
const commonFields: Group[] = [
  { label: "제목", fields: ["title"] },
  { label: "날짜", fields: ["date", "time", "done"] },
  { label: "메모", fields: ["note"] },
  { label: "답변", fields: ["answer"] },
  { label: "링크", fields: ["url"] },
  { label: "장소", fields: ["location"] },
  { label: "담당자 · 연락처", fields: ["contact"] },
  { label: "연봉 · 조건", fields: ["salary"] },
  { label: "자격 요건 · 전형 절차", fields: ["requirements"] },
];

function unchanged(a: Entry, b: Entry, group: Group) {
  return group.fields.every((key) => (a[key] || "") === (b[key] || ""));
}
// Each checklist item is either checked or not, so two edits can always be
// combined: my own changes win, everything else keeps the latest saved state.
function mergeChecks(base: Entry | undefined, draft: Entry, current: Entry) {
  const [before, mine, latest] = [base, draft, current].map((row) => row?.checks ?? []);
  const kept = latest.filter((id) => mine.includes(id) || !before.includes(id));
  return [...new Set([...kept, ...mine.filter((id) => !before.includes(id))])];
}
export function mergeDraft(base: Entry | undefined, draft: Entry, current: Entry) {
  const merged = { ...current };
  const checks = mergeChecks(base, draft, current);
  if (checks.length) merged.checks = checks;
  else delete merged.checks;
  const conflicts: Group[] = [];
  const specific = draft.kind === "event" ? eventFields : recordFields;
  for (const group of [...commonFields, ...specific]) {
    if (unchanged(draft, current, group) || (base && unchanged(base, draft, group))) continue;
    if (!base || !unchanged(base, current, group)) {
      conflicts.push(group);
      continue;
    }
    applyGroup(merged, draft, group);
  }
  return { merged, conflicts };
}
export function applyGroup(target: Entry, from: Entry, group: Group) {
  for (const field of group.fields) {
    if (Object.hasOwn(from, field)) Object.assign(target, { [field]: from[field] });
    else delete target[field];
  }
}

// Preserve the user's place in a list after a refresh. New records go first.
export function reconcile(rows: Entry[], fresh: Entry[], replace = false) {
  const byId = new Map(fresh.map((row) => [row.id, row]));
  const kept: Entry[] = [];
  for (const row of rows) {
    const next = byId.get(row.id);
    if (next) {
      byId.delete(row.id);
      kept.push((next.rev ?? 0) >= (row.rev ?? 0) ? next : row);
    } else if (!replace) kept.push(row);
  }
  return [...byId.values(), ...kept];
}
