import { useEffect, useRef, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";
import type { InterviewKeyState } from "../InterviewSetup";
import { usePreferences, useText } from "../Preferences";
import { blank, request, type Entry, type Open, type RecordError } from "../records";
import { ask } from "../shared/ui/Confirm";
import { Select } from "../shared/ui/Select";
import { aiFailure } from "./api";
import "./analysis.css";

type Language = "ko" | "ja";
type Point = { point: string; basis: string; certainty?: "confirmed" | "inferred" };
type Question = { question: string; purpose: string };
type Saved = {
  report: {
    expectations: Point[];
    contributions: Point[];
    careerAlignment: Point[];
    expectedQuestions: Question[];
    reverseQuestions: Question[];
  };
  language: Language;
  generated: number;
  stale: boolean;
};
type Props = {
  rows: Entry[];
  jobId?: string;
  selectJob: (id: string) => void;
  keyState: InterviewKeyState;
  retry: () => void;
  open: Open;
  openSettings: () => void;
};

// An analysis takes a while and costs money. It keeps running while the user
// visits another menu, and coming back follows the same request.
const running = new Map<string, Promise<Saved>>();
function start(id: string, body: object) {
  const task: Promise<Saved> = request("analysis/" + id, "POST", JSON.stringify(body))
    .then(({ result }) => result)
    .finally(() => running.delete(id));
  running.set(id, task);
  return task;
}

function Group({ title, items, empty, lang }: { title: string; items: Point[]; empty?: string; lang?: Language }) {
  const t = useText();
  return (
    <section>
      <h3>{title}</h3>
      {items.length ? (
        <ul>
          {items.map(({ point, basis, certainty }, i) => (
            <li key={i}>
              <strong lang={lang}>{point}</strong>
              {certainty && (
                <span className="tag" data-certainty={certainty}>
                  {certainty === "confirmed" ? t("명시됨", "明記あり") : t("추정", "推定")}
                </span>
              )}
              <p>{basis}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p>{empty}</p>
      )}
    </section>
  );
}

export function JobAnalysis({ rows, jobId, selectJob, keyState, retry, open, openSettings }: Props) {
  const t = useText();
  const [language, setLanguage] = useState<Language>("ja");
  // Postings with an interview come first, closed ones last.
  const rank = (job: Entry) => (job.stage === "종료" ? 2 : job.phase === "면접" ? 0 : 1);
  const jobs = rows
    .filter((row) => row.kind === "job" && row.id)
    .sort((a, b) => rank(a) - rank(b));
  const job = jobs.find((row) => row.id === jobId) ?? jobs[0];
  const title = t("공고별 AI 면접 분석", "求人別のAI面接分析");
  if (!job)
    return (
      <section className="paper quiet" aria-label={title}>
        <h2>{t("분석할 공고가 없습니다.", "分析できる求人がありません。")}</h2>
        <p>
          {t(
            "공고를 저장하면 자기분석과 비교해 면접을 준비할 수 있습니다.",
            "求人を保存すると、自己分析と照らし合わせて面接を準備できます。",
          )}
        </p>
        <button type="button" className="soft" onClick={() => open(blank("job"))}>
          {t("공고 추가", "求人を追加")}
        </button>
      </section>
    );
  return (
    <section className="paper job-analysis" aria-labelledby="analysis-title">
      <h2 id="analysis-title">{title}</h2>
      <div className="analysis-choices">
        <div className="choice-field">
          <small>{t("분석할 공고", "分析する求人")}</small>
          <Select
            label={t("분석할 공고", "分析する求人")}
            value={job.id}
            options={jobs.map((row) => row.id!)}
            optionLabel={(id) => {
              const row = jobs.find((row) => row.id === id)!;
              return [row.company, row.title, row.stage === "종료" && t("종료")].filter(Boolean).join(" · ");
            }}
            onChange={selectJob}
          />
        </div>
        <div className="choice-field">
          <small>{t("질문 언어", "質問の言語")}</small>
          <div className="panel-tabs" role="group" aria-label={t("질문 언어", "質問の言語")}>
            {(["ja", "ko"] as const).map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={language === value}
                onClick={() => setLanguage(value)}
              >
                {value === "ja" ? "日本語" : "한국어"}
              </button>
            ))}
          </div>
        </div>
      </div>
      <Report key={job.id} {...{ job, rows, language, keyState, retry, open, openSettings }} />
    </section>
  );
}

function Report({
  job,
  rows,
  language,
  keyState,
  retry,
  open,
  openSettings,
}: Omit<Props, "jobId" | "selectJob"> & { job: Entry; language: Language }) {
  const t = useText();
  const { prefs } = usePreferences();
  const id = job.id!;
  const [saved, setSaved] = useState<Saved | null>();
  const [busy, setBusy] = useState(running.has(id));
  const [error, warn] = useState("");
  const live = useRef(true);
  const profiles = rows.filter((row) => row.kind === "profile" && row.note).length;
  // Changing any of these records can make the saved result outdated.
  const sources = rows
    .filter((row) => row.id === id || row.id === job.companyId || row.kind === "profile")
    .map((row) => row.id + ":" + row.rev)
    .join();
  // A slow read must not replace the result that was generated meanwhile.
  const show = (next: Saved | null) =>
    setSaved((old) => (old && (!next || next.generated < old.generated) ? old : next));

  useEffect(() => {
    live.current = true;
    const task = running.get(id);
    if (task) void follow(task);
    return () => {
      live.current = false;
    };
  }, [id]);
  useEffect(() => {
    let current = true;
    request("analysis/" + id)
      .then(({ result }) => current && show(result))
      .catch(() => {
        if (current)
          warn(
            t(
              "저장한 분석을 불러오지 못했습니다. 화면을 다시 열어 주세요.",
              "保存した分析を読み込めませんでした。画面を開き直してください。",
            ),
          );
      });
    return () => {
      current = false;
    };
  }, [id, sources]);

  async function follow(task: Promise<Saved>) {
    setBusy(true);
    warn("");
    try {
      const result = await task;
      if (live.current) show(result);
    } catch (e) {
      if (live.current)
        warn(
          aiFailure((e as RecordError).code, t) ??
            t(
              "분석하지 못했습니다. 잠시 후 다시 시도하세요.",
              "分析できませんでした。時間をおいて再試行してください。",
            ),
        );
    } finally {
      if (live.current) setBusy(false);
    }
  }
  async function analyze() {
    const answer = await ask({
      title: t("이 공고를 분석할까요?", "この求人を分析しますか？"),
      message: [
        [job.company, job.title].filter(Boolean).join(" · "),
        t(
          `자격 요건과 메모, 연결된 기업의 조사 메모, 자기분석 ${profiles}건을 OpenAI로 보냅니다. 긴 내용은 앞부분만 보냅니다. 연락처, 연봉, 첨부 파일, 면접 기록은 보내지 않습니다.`,
          `応募資格とメモ、紐づく企業の調査メモ、自己分析${profiles}件をOpenAIに送信します。長い内容は先頭のみ送信します。連絡先、年収、添付ファイル、面接記録は送信しません。`,
        ),
        t("API 요금이 발생합니다.", "API料金が発生します。"),
        !profiles &&
          t(
            "저장한 자기분석이 없어 어필할 경험은 비어 있을 수 있습니다.",
            "保存した自己分析がないため、アピールできる経験は空になることがあります。",
          ),
      ]
        .filter(Boolean)
        .join("\n\n"),
      confirm: t("동의하고 분석", "同意して分析"),
    });
    if (answer !== "confirm" || running.has(id)) return;
    void follow(start(id, { consent: true, locale: prefs.ja ? "ja" : "ko", language }));
  }

  const report = saved?.report;
  const questions = (items: Question[]) =>
    items.map(({ question, purpose }) => ({ point: question, basis: purpose }));
  const noBasis = t(
    "저장한 자기분석에서 연결할 근거를 찾지 못했습니다.",
    "保存した自己分析から根拠を見つけられませんでした。",
  );
  return (
    <>
      <div className="analysis-actions">
        {keyState === "ready" ? (
          <button type="button" className="primary" disabled={busy || saved === undefined} aria-busy={busy} onClick={analyze}>
            <Sparkles size={16} aria-hidden />
            {busy ? t("분석 중…", "分析中…") : saved ? t("다시 분석", "再分析") : t("AI 분석", "AI分析")}
          </button>
        ) : keyState === "error" ? (
          <button type="button" className="soft" onClick={retry}>
            {t("키 등록 여부 다시 확인", "キーの設定状況を再確認")}
          </button>
        ) : (
          keyState === "missing" && (
            <button type="button" className="soft" onClick={openSettings}>
              {t("모의 면접 설정 열기", "模擬面接の設定を開く")}
              <ArrowRight size={16} aria-hidden />
            </button>
          )
        )}
        <button type="button" className="link" onClick={() => open(job)}>
          {t("공고 열기", "求人を開く")}
        </button>
        <small role="status">
          {busy
            ? t(
                "공고와 자기분석을 읽고 있습니다. 이 탭을 열어 두면 다른 메뉴로 이동해도 결과를 저장합니다.",
                "求人と自己分析を読み込んでいます。このタブを開いたままなら、他のメニューに移動しても結果を保存します。",
              )
            : saved
              ? t("최근 분석", "最終分析") +
                " · " +
                new Date(saved.generated).toLocaleString(prefs.ja ? "ja-JP" : "ko-KR")
              : ""}
        </small>
      </div>
      {error && <p role="alert">{error}</p>}
      {saved === null && !busy && (
        <p>
          {t(
            "아직 분석하지 않았습니다. 기업이 기대하는 역량, 어필할 경험, 예상 질문과 역질문을 정리합니다.",
            "まだ分析していません。企業が求めていること、アピールできる経験、想定質問と逆質問を整理します。",
          )}
          {keyState === "missing" &&
            " " + t("분석하려면 OpenAI 키를 등록하세요.", "分析するには OpenAI キーを設定してください。")}
        </p>
      )}
      {saved?.stale && !busy && (
        <p className="analysis-hint">
          {t(
            "분석한 뒤에 공고, 기업 메모 또는 자기분석이 바뀌었습니다. 다시 분석하면 반영됩니다.",
            "分析後に求人、企業メモ、自己分析のいずれかが変わりました。再分析すると反映されます。",
          )}
        </p>
      )}
      {report && (
        <div className="analysis-groups">
          <Group
            title={t("기업이 기대하는 역량", "企業が求めていること")}
            items={report.expectations}
          />
          <Group
            title={t("내가 어필할 경험과 기여", "アピールできる経験と貢献")}
            items={report.contributions}
            empty={noBasis}
          />
          <Group
            title={t("커리어 목표와 맞는 부분", "キャリア目標との接点")}
            items={report.careerAlignment}
            empty={noBasis}
          />
          <Group
            title={t("예상 질문", "想定質問")}
            items={questions(report.expectedQuestions)}
            lang={saved.language}
          />
          <Group
            title={t("역질문", "逆質問")}
            items={questions(report.reverseQuestions)}
            lang={saved.language}
          />
        </div>
      )}
      {report && (
        <small>
          {t(
            "AI가 만든 초안입니다. 사실과 내 경험이 맞는지 확인하고 사용하세요.",
            "AIが作成した下書きです。事実と自分の経験に合っているか確認してから使ってください。",
          )}
        </small>
      )}
    </>
  );
}
