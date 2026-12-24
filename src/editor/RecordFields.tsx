import type { RefObject } from "react";
import type { Entry } from "../records";
import { useText } from "../Preferences";
import { rounds } from "../stages.js";
import { Select } from "../shared/ui/Select";
import { ExternalLink } from "../shared/ui/ExternalLink";
import { DocumentDownload } from "../DocumentDownload";
import { StageFields, type ContinueWith } from "../StageFields";
import { Checklist } from "./Checklist";
import { categories, type Errors, interviewFor, interviewToSchedule, validLink } from "./model";

type Props = {
  rows: Entry[];
  draft: Entry;
  original: Entry;
  dialog: RefObject<HTMLDialogElement | null>;
  update: (fields: Partial<Entry>) => void;
  proceed: (action: ContinueWith) => void;
  file?: File;
  attach: (file?: File) => void;
  errors: Errors;
};

function CompanyFields({ rows, draft, dialog, update }: Pick<Props, "rows" | "draft" | "dialog" | "update">) {
  const t = useText();
  const companies = rows.filter((row) => row.kind === "company" && row.id);
  const names = [
    ...new Set(
      rows.filter((row) => row.kind === "job" && row.company && !row.companyId).map((row) => row.company!),
    ),
  ];
  const options = new Map<string, string>([["", t("새 기업명 직접 입력", "企業名を直接入力")]]);
  for (const company of companies) {
    const detail = [company.title, company.category, company.location].filter(Boolean).join(" · ");
    options.set(company.id!, detail);
  }
  for (const name of names) options.set("name:" + name, name + t(" (공고에만 기록)", "（求人上の表記）"));
  const company = companies.find((row) => row.id === draft.companyId);
  const selected = company?.id || (names.includes(draft.company || "") ? "name:" + draft.company : "");
  return (
    <>
      {options.size > 1 && (
        <Select
          label={t("기업 선택", "企業を選択")}
          options={[...options.keys()]}
          dialog={dialog}
          value={selected}
          optionLabel={(key) => options.get(key)!}
          onChange={(key) => {
            const match = companies.find((row) => row.id === key);
            update({ companyId: match?.id, company: match?.title || key.slice(5) });
          }}
        />
      )}
      <label>
        {t("기업명")}
        <input
          name="company"
          aria-label={t("기업명")}
          value={draft.company || ""}
          placeholder={t("선택 또는 직접 입력")}
          onChange={(e) => update({ company: e.currentTarget.value, companyId: undefined })}
        />
        {company && (
          <small>
            {t("연결된 기업", "連携先の企業")} · {company.title}
            {" · "}
            {t("직접 입력하면 연결이 해제됩니다.", "直接入力すると連携を解除します。")}
          </small>
        )}
      </label>
    </>
  );
}

function JobLink({ rows, draft, dialog, update }: Pick<Props, "rows" | "draft" | "dialog" | "update">) {
  const t = useText();
  const jobs = rows.filter((row) => row.kind === "job" && row.id);
  const current = jobs.find((row) => row.id === draft.jobId);
  const options = new Map<string, string>([["", t("연결 안 함", "連携しない")]]);
  for (const job of jobs) {
    options.set(
      job.id!,
      [job.company, job.title, job.stage === "종료" && t("종료")].filter(Boolean).join(" · "),
    );
  }
  if (draft.jobId && !current) options.set(draft.jobId, t("삭제된 공고", "削除された求人"));
  const interview = draft.category === "면접";
  if (options.size === 1) return null;
  return (
    <>
      <Select
        dialog={dialog}
        name="jobId"
        label={t("관련 공고", "関連する求人")}
        options={[...options.keys()]}
        value={draft.jobId || ""}
        optionLabel={(key) => options.get(key)!}
        onChange={(id) => {
          const job = jobs.find((row) => row.id === id);
          update({
            jobId: job?.id,
            ...(job && { company: job.company, companyId: job.companyId }),
            process: interview && job?.phase === "면접" ? job.process : undefined,
            ...(job?.date &&
              draft.category === "지원 마감" &&
              !draft.id && { title: draft.title || job.title, date: job.date, time: job.time }),
          });
        }}
      />
      {current && interview && (
        <Select
          dialog={dialog}
          label="면접 차수"
          name="process"
          options={["", ...rounds]}
          value={draft.process || ""}
          optionLabel={(value) => (value ? t(value) : t("미지정", "未指定"))}
          onChange={(value) => update({ process: value || undefined })}
        />
      )}
    </>
  );
}

function Attachment({ draft, file, attach, errors }: Pick<Props, "draft" | "file" | "attach" | "errors">) {
  const t = useText();
  if (draft.fileName)
    return (
      <>
        <DocumentDownload item={draft} />
        <small>
          {t(
            "기록당 파일은 한 개입니다. 새 파일은 별도 자료로 추가하세요.",
            "1件につき1ファイルです。新しいファイルは別の資料として追加してください。",
          )}
        </small>
      </>
    );
  return (
    <div className="editor-file">
      <label htmlFor="editor-file">{t("첨부 파일 · 최대 32MB")}</label>
      <div className="editor-file-actions">
        <label className="soft" htmlFor="editor-file">
          {t("파일 선택", "ファイルを選択")}
          <input
            id="editor-file"
            type="file"
            name="file"
            aria-label={t("파일 선택", "ファイルを選択")}
            aria-describedby={errors.file ? "editor-file-result error-file" : "editor-file-result"}
            aria-invalid={!!errors.file}
            onChange={(e) => attach(e.currentTarget.files?.[0])}
          />
        </label>
        <small id="editor-file-result" aria-live="polite">
          {file?.name || t("선택한 파일 없음", "ファイル未選択")}
        </small>
        {file && (
          <button
            type="button"
            className="link"
            onClick={(e) => {
              const input = e.currentTarget.form?.elements.namedItem("file") as HTMLInputElement;
              input.value = "";
              attach();
            }}
          >
            {t("선택 해제", "選択を解除")}
          </button>
        )}
      </div>
      {errors.file && (
        <small className="field-error" id="error-file" role="alert">
          {errors.file}
        </small>
      )}
      <small>
        {t(
          "한 개만 첨부할 수 있습니다. 저장 후 교체는 지원하지 않습니다.",
          "ファイルは1つのみ添付できます。保存後の差し替えはできません。",
        )}
      </small>
    </div>
  );
}

export function RecordFields(props: Props) {
  const { draft, rows, update, dialog, errors } = props;
  const t = useText();
  const { kind } = draft;
  const job = kind === "job",
    event = kind === "event",
    company = kind === "company";
  const options = job || company ? undefined : categories[kind];
  const title = job ? t("공고명") : company ? t("기업명") : t("제목");
  const textInput = (name: keyof Entry) => ({
    name,
    value: String(draft[name] ?? ""),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      update({ [name]: e.currentTarget.value }),
  });
  const error = (field: keyof Errors) =>
    errors[field] && (
      <small className="field-error" id={"error-" + field} role="alert">
        {errors[field]}
      </small>
    );
  const invalid = (field: keyof Errors) => ({
    "aria-invalid": !!errors[field],
    "aria-describedby": errors[field] ? "error-" + field : undefined,
  });
  return (
    <>
      <label>
        <span>
          {title} <small>{t("필수 · 최대 240자", "必須・最大240文字")}</small>
        </span>
        <input
          required
          aria-label={title}
          maxLength={240}
          placeholder={title + t(" 입력", "を入力")}
          {...textInput("title")}
          {...invalid("title")}
        />
        {error("title")}
      </label>
      {options && (
        <Select
          label="분류"
          name="category"
          options={options}
          value={draft.category}
          dialog={dialog}
          onChange={(category) => {
            const related = rows.find((row) => row.id === draft.jobId && row.kind === "job");
            update({
              category,
              ...(event && {
                process: category === "면접" && related?.phase === "면접" ? related.process : undefined,
              }),
            });
          }}
        />
      )}
      {job && <StageFields {...props} scheduled={!!interviewFor(rows, draft).id} />}
      {job && draft.id && <Checklist draft={draft} update={update} />}
      {event && <JobLink {...props} />}
      {event && interviewToSchedule(rows, draft) && (
        <small>
          {t(
            "일정을 저장하면 연결된 공고의 해당 면접 상태가 예정으로 바뀝니다.",
            "予定を保存すると、関連する求人のこの面接が「予定」に変わります。",
          )}
        </small>
      )}
      {(job || event) && <CompanyFields {...props} />}
      {(job || event) && (
        <>
          <div className="editor-date" data-editor="schedule">
            <label>
              <span>
                {job ? t("마감일") : t("날짜")} {event && <small>{t("필수", "必須")}</small>}
              </span>
              <input required={event} type="date" {...textInput("date")} {...invalid("date")}
                onChange={e => {
                  const date = e.currentTarget.value;
                  update({ date, ...(job && !date && !e.currentTarget.validity.badInput && { time: "", done: undefined }) });
                }} />
              {error("date")}
            </label>
            <label>
              {t("시간")}
              <input type="time" {...textInput("time")} {...invalid("time")} />
              {error("time")}
            </label>
          </div>
          <small>
            {Intl.DateTimeFormat().resolvedOptions().timeZone}
            {" · "}
            {t("시간을 비우면 시간 미정으로 표시합니다.", "時刻が空欄の場合は時刻未定と表示します。")}
          </small>
        </>
      )}
      {(company || job || event) && (
        <label>
          {event ? t("장소") : t("근무지")}
          <input {...textInput("location")} />
        </label>
      )}
      {company && (
        <label>
          {t("업종")}
          <input {...textInput("category")} />
        </label>
      )}
      {job && (
        <label>
          {t("연봉 · 조건")}
          <input {...textInput("salary")} />
        </label>
      )}
      {(job || company) && (
        <label>
          {company ? t("담당자 · 연락처") : t("자격 요건 · 전형 절차")}
          <input {...textInput(company ? "contact" : "requirements")} />
        </label>
      )}
      {kind !== "profile" && (
        <>
          <label data-editor="link">
            {t("링크")}
            <input type="url" placeholder="https://" {...textInput("url")} {...invalid("url")} />
            {error("url")}
          </label>
          {draft.url && validLink(draft.url.trim()) && (
            <ExternalLink
              href={draft.url.trim()}
              context={[draft.company, draft.title].filter(Boolean).join(" · ")}
            >
              {t("링크 열기")}
            </ExternalLink>
          )}
        </>
      )}
      {kind === "resource" && <Attachment {...props} />}
      <label className="wide" data-editor="note">
        <span>
          {kind === "profile" ? t("분석 내용") : company ? t("기업 조사 · 메모") : t("메모")}{" "}
          <small>{t("기록 전체 최대 45,000자", "記録全体で最大45,000文字")}</small>
        </span>
        <textarea
          aria-label={kind === "profile" ? t("분석 내용") : company ? t("기업 조사 · 메모") : t("메모")}
          rows={kind === "profile" ? 9 : 4}
          {...textInput("note")}
          {...invalid("note")}
          placeholder={
            kind === "profile"
              ? t("결론과 이유, 구체적인 경험, 배운 점을 정리해 보세요.")
              : t("자유롭게 적어 주세요.")
          }
        />
        {error("note")}
      </label>
    </>
  );
}
