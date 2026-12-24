export const labels = {
  event: "일정",
  job: "공고",
  company: "기업",
  profile: "분석",
  interview: "면접",
  resource: "자료",
} as const;
export type Kind = keyof typeof labels;
export { stages } from "./stages.js";
export type Entry = {
  kind: Kind;
  companyId?: string;
  jobId?: string;
  offerDate?: string;
  offerDecision?: "검토 중" | "승낙" | "거절";
  previousStage?: Pick<
    Entry,
    "stage" | "phase" | "process" | "outcome" | "offerDate" | "offerDecision"
  >;
  title: string;
  id?: string;
  rev?: number;
  removing?: number;
  date?: string;
  done?: boolean;
  time?: string;
  category?: string;
  company?: string;
  stage?: string;
  phase?: string;
  process?: string;
  outcome?: string;
  note?: string;
  answer?: string;
  url?: string;
  fileName?: string;
  location?: string;
  contact?: string;
  salary?: string;
  requirements?: string;
  /** Preparation checklist item ids, e.g. "documents.summary" (jobs only). */
  checks?: string[];
};
export type EditorFocus = "status" | "schedule" | "note" | "link";
export type Open = (item: Entry, focus?: EditorFocus) => void;
export type Revision = { id: string; rev: number };
export class RecordError extends Error {
  removing = false;
  constructor(
    readonly status: number,
    message: string,
    /** Why an AI request failed. Those answers carry a code instead of a message. */
    readonly code?: string,
  ) {
    super(message);
  }
}
export const blank = (kind: Kind, extra: Partial<Entry> = {}): Entry => ({
  kind,
  title: "",
  ...extra,
});
export function iso(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export async function request(path: string, method = "GET", body?: BodyInit) {
  const res = await fetch("/api/" + path, { method, body });
  if (res.status === 401) window.dispatchEvent(new Event("planner-expired"));
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error("로컬 API에 연결할 수 없습니다.");
  const result = await res.json();
  if (!res.ok)
    throw new RecordError(res.status, result.message || "다시 시도해 주세요.", result.code);
  return result;
}
export async function save(item: Entry, file?: File, rename?: Revision[]): Promise<Entry> {
  const form = new FormData();
  form.set("row", JSON.stringify(rename?.length ? { ...item, rename } : item));
  if (file) form.set("file", file);
  return request(item.id ? "records/" + item.id : "records", item.id ? "PUT" : "POST", form);
}
