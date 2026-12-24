import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Video,
  VideoOff,
  Mic,
  Pause,
  PhoneOff,
  Play,
  ShieldCheck,
} from "lucide-react";
import { usePreferences, useText } from "../Preferences";
import type { InterviewKeyState } from "../InterviewSetup";
import { type Entry, iso } from "../records";
import { ask } from "../shared/ui/Confirm";
import { Checkbox } from "../shared/ui/Checkbox";
import { Select } from "../shared/ui/Select";
import { aiFailure, panelRequest, type Prompt, type Review, type Turn } from "./api";
import { Camera, SpokenAnswer, Voice } from "./Devices";
import { closingSeconds, interviewStep, lengths, topics } from "./plan.js";
import { formatTime } from "./practice";
import { ClipPlayer, saveClip, type Clip } from "./Recordings";
import "./panel.css";

type Phase = "lobby" | "pending" | "question" | "answer" | "error" | "review";
type Answer = Turn & { speaker: number; clip: Clip };
export type InterviewGuard = () => Promise<boolean>;
type Props = {
  jobs: Entry[];
  keyState: InterviewKeyState;
  commit: (row: Entry) => Promise<Entry>;
  registerGuard: (guard: InterviewGuard | null) => void;
  jobId?: string;
  selectJob: (id: string) => void;
  retry: () => void;
  openSettings: () => void;
};
export function Panel({
  jobs,
  keyState,
  commit,
  registerGuard,
  jobId = "",
  selectJob,
  retry,
  openSettings,
}: Props) {
  const t = useText();
  const { prefs } = usePreferences();
  const configured = keyState === "ready";
  const locale = prefs.ja ? "ja" : "ko";
  const roles = [
    t("인사담당자", "人事担当者"),
    t("프로젝트 매니저", "プロジェクトマネージャー"),
    t("시니어 엔지니어", "シニアエンジニア"),
    t("나", "自分"),
  ];
  const headings: Record<string, string> = {
    introduction: t("자기소개", "自己紹介"),
    experience: t("경험", "経験"),
    teamwork: t("협업", "チームワーク"),
    skills: t("직무 역량", "職務能力"),
    followup: t("꼬리 질문", "深掘り"),
    closing: t("역질문", "逆質問"),
  };
  const [phase, setPhase] = useState<Phase>("lobby");
  const lobby = phase === "lobby",
    reviewing = phase === "review";

  const [approved, agree] = useState<string | null>(null);
  const available = jobs.filter(
    (job) => job.id && job.stage !== "종료" && job.outcome !== "탈락",
  );
  const choices = new Map(available.map((job) => [job.id!, job]));
  const chosen = choices.get(jobId);
  // A posting can be renamed or deleted in another tab while this lobby is open.
  const consentFor = JSON.stringify([
    chosen?.id,
    chosen?.company,
    chosen?.title,
  ]);
  const consent = approved === consentFor;
  // Freeze the role at consent. Only the title is sent to the interview service.
  const sessionJob = useRef<Entry | undefined>(undefined);
  const [language, lang] = useState<"ko" | "ja">(locale);
  const [minutes, setMinutes] = useState(0);

  const [camera, showCamera] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const cameraRetry = useRef<HTMLButtonElement>(null);
  const [interrupted, setInterrupted] = useState(false);
  const [paused, pause] = useState(false);
  const [elapsed, tick] = useState(0);
  const [turns, list] = useState<Answer[]>([]);
  const [prompt, setQuestion] = useState<Prompt>();
  // Set when a question is requested, so its interviewer and place in the
  // interview stay the same while the clock runs.
  const [step, setStep] = useState(() => interviewStep(0, 0, 0));

  const [requestReview, setRequestReview] = useState(false);
  const [report, feedback] = useState<Review>();
  const [error, warn] = useState("");
  const [saveState, setSave] = useState<
    "idle" | "saving" | "saved" | "failed" | "partial"
  >("idle");
  const [keep, setKeep] = useState(true);
  // The stored record and how many of its recordings are stored so far.
  const [stored, setStored] = useState<{ id: string; clips: number }>();
  const left = turns.length - (stored?.clips ?? 0);
  const active = useRef<AbortController | null>(null);
  const room = useRef<HTMLElement>(null);
  const submitting = useRef(false);
  const leaving = useRef(false);
  const index = turns.length;
  const { speaker, last } = step;
  const answering = phase === "answer";
  const focus =
    paused || !["question", "answer"].includes(phase)
      ? -1
      : answering
        ? 3
        : speaker;
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (!cameraError || paused) return;
    const button = cameraRetry.current;
    if (document.activeElement === document.body)
      button?.focus({ preventScroll: true });
    button?.parentElement?.scrollIntoView({ block: "nearest" });
  }, [cameraError, paused]);
  useEffect(() => {
    if (lobby || reviewing || paused) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [lobby, reviewing, paused]);
  useEffect(() => {
    if (saveState === "saved") return;
    const unload = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = true;
    };
    const hide = () => {
      if (document.hidden) {
        showCamera(false);
        if (answering) {
          setInterrupted(true);
          setPhase("question");
        }
        if (!lobby && !reviewing) pause(true);
      }
    };
    document.addEventListener("visibilitychange", hide);
    if (!lobby) window.addEventListener("beforeunload", unload);
    window.addEventListener("pagehide", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("pagehide", hide);
    };
  }, [lobby, reviewing, answering, saveState]);
  function top() {
    room.current?.scrollIntoView({ block: "start" });
  }
  function reset() {
    active.current?.abort();
    sessionJob.current = undefined;
    showCamera(false);
    setCameraError(false);
    setInterrupted(false);
    pause(false);
    agree(null);
    setSave("idle");
    setStored(undefined);
    feedback(undefined);
    warn("");
    list([]);

    tick(0);
    setQuestion(undefined);
    setPhase("lobby");
    top();
  }
  function finish() {
    active.current?.abort();
    showCamera(false);
    pause(false);
    setPhase("review");
    top();
  }
  async function load(history: Answer[], end = false) {
    active.current?.abort();
    if (saveState === "failed") setSave("idle");
    const ctrl = new AbortController();
    active.current = ctrl;
    setRequestReview(end);
    list(history);
    if (!end) setStep(interviewStep(minutes, elapsed, history.length));

    warn("");
    setQuestion(undefined);
    if (end) showCamera(false);

    setPhase("pending");
    try {
      const reply = await panelRequest(
        end ? "review" : "question",
        {
          turns: history.map(({ question, answer }) => ({ question, answer })),
          role: sessionJob.current?.title.trim().slice(0, 100) ?? "",
          language,
          locale,
          minutes,
          elapsed,
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      if (end) {
        feedback(reply);
        finish();
      } else {
        setQuestion(reply);
        setPhase("question");
      }
    } catch (e) {
      if (ctrl.signal.aborted) return;
      warn(
        aiFailure((e as Error).message, t) ??
          t(
            "AI 응답을 받지 못했습니다. 제출한 답변은 이 화면에 남아 있습니다.",
            "応答を取得できませんでした。提出済みの回答はこの画面に残っています。",
          ),
      );
      setPhase("error");
    }
  }
  function next(answer: string, clip: Clip) {
    if (!prompt || !answer.trim()) return;
    void load([...turns, { question: prompt.question, answer, speaker, clip }], last);
    top();
  }

  async function leave() {
    const result = await ask({
      title: t("면접을 종료할까요?", "面接を終了しますか？"),
      message: turns.length
        ? t(
            `제출한 답변 ${turns.length}개는 회고 화면에서 저장할 수 있습니다. 제출하지 않은 녹음은 사라집니다.`,
            `提出済みの回答${turns.length}件は振り返り画面で保存できます。未提出の録音は破棄されます。`,
          )
        : t(
            "제출한 답변이 없어 대기실로 돌아갑니다. 진행 중인 녹음은 사라집니다.",
            "提出した回答がないため待機室に戻ります。録音中の音声は破棄されます。",
          ),
      confirm: t("면접 종료", "面接終了"),
      cancel: t("계속하기", "続ける"),
      danger: answering,
    });
    if (result !== "confirm") return;
    warn("");
    if (!latest.current.index) reset();
    else finish();
  }
  // One paragraph per answer. The saved record shows each recording below its own.
  const paragraph = (text: string) => text.trim().replace(/\n\s*\n/g, "\n");
  const transcript = turns
    .map(
      ({ question, answer, speaker }, i) =>
        `${i + 1}. ${roles[speaker]} · ${paragraph(question)}\n${paragraph(answer)}`,
    )
    .join("\n\n");
  async function save() {
    if (submitting.current || saveState === "saved" || !turns.length)
      return false;
    submitting.current = true;
    setSave("saving");
    let done = stored;
    try {
      if (!done) {
        const job = sessionJob.current;
        const row = await commit({
          kind: "interview",
          category: "패널 면접",
          jobId: jobs.find((j) => j.id === job?.id)?.id,
          company: job?.company,
          date: iso(),
          title: [
            t("3인 AI 면접", "3人のAI面接"),
            language === "ja" ? "日本語" : "한국어",
            job?.title.trim().slice(0, 100),
            formatTime(elapsed),
          ]
            .filter(Boolean)
            .join(" · "),
          answer: transcript,
          note: [report?.reply, report?.feedback].filter(Boolean).join("\n\n"),
        });
        done = { id: row.id!, clips: 0 };
      }
      while (keep && done.clips < turns.length) {
        await saveClip(done.id, done.clips + 1, turns[done.clips].clip);
        done = { ...done, clips: done.clips + 1 };
      }
      setSave("saved");
      return true;
    } catch {
      setSave(done ? "partial" : "failed");
      return false;
    } finally {
      setStored(done);
      submitting.current = false;
    }
  }
  const saveError = (saveState === "failed" || saveState === "partial") && (
    <p role="alert">
      {saveState === "failed"
        ? t(
            "저장 실패. 제출한 답변은 이 화면에 남아 있습니다. 다시 저장해 주세요.",
            "保存に失敗しました。提出済みの回答はこの画面に残っています。再度保存してください。",
          )
        : t(
            `문답은 저장했지만 녹음 ${left}개를 저장하지 못했습니다. 다시 저장해 주세요.`,
            `質問と回答は保存しましたが、録音${left}件を保存できませんでした。もう一度保存してください。`,
          )}
    </p>
  );
  const hasDraft = !lobby && saveState !== "saved";
  async function canLeave(): Promise<boolean> {
    if (!hasDraft) return true;
    if (submitting.current) return false;
    if (!turns.length) {
      const choice = await ask({
        title: t("면접을 중단하고 이동할까요?", "面接を中断して移動しますか？"),
        message: t(
          "제출 전인 답변과 진행 중인 녹음은 사라집니다.",
          "未提出の回答と録音中の音声は破棄されます。",
        ),
        confirm: t("중단하고 이동", "中断して移動"),
        cancel: t("계속하기", "続ける"),
        danger: true,
      });
      if (choice !== "confirm") return false;
      return latest.current.index ? latest.current.canLeave() : true;
    }
    if (saveState === "partial") {
      const choice = await ask({
        title: t("저장하지 못한 녹음이 있습니다", "保存できていない録音があります"),
        message: t(
          `문답과 피드백은 저장했습니다. 지금 이동하면 남은 녹음 ${left}개는 사라집니다.`,
          `質問・回答とフィードバックは保存済みです。このまま移動すると残りの録音${left}件は破棄されます。`,
        ),
        confirm: t("녹음 저장하고 이동", "録音を保存して移動"),
        cancel: t("계속 보기", "このまま表示"),
        alternativeDanger: true,
        alternative: t("녹음 없이 이동", "録音なしで移動"),
      });
      if (choice === "confirm") return latest.current.save();
      return choice === "alternative";
    }
    const choice = await ask({
      title: t("면접 기록을 저장할까요?", "面接記録を保存しますか？"),
      message: keep
        ? t(
            `제출한 답변 ${turns.length}개와 녹음, 받은 피드백을 저장할 수 있습니다. 제출 전인 답변은 저장되지 않습니다.`,
            `提出済みの回答${turns.length}件と録音、受け取ったフィードバックを保存できます。未提出の回答は保存しません。`,
          )
        : t(
            `제출한 답변 ${turns.length}개와 받은 피드백을 저장할 수 있습니다. 녹음과 제출 전인 답변은 저장되지 않습니다.`,
            `提出済みの回答${turns.length}件と受け取ったフィードバックを保存できます。録音と未提出の回答は保存しません。`,
          ),
      confirm: t("저장하고 이동", "保存して移動"),
      cancel: t("계속 보기", "このまま表示"),
      alternativeDanger: true,
      alternative: t("저장하지 않고 이동", "保存せずに移動"),
    });
    if (choice === "confirm") return latest.current.save();
    if (choice === "alternative" && latest.current.index !== index)
      return latest.current.canLeave();
    return choice === "alternative";
  }
  // Speech recognition or feedback may complete while a dialog is open.
  const latest = useRef({ index, phase, canLeave, save });
  latest.current = { index, phase, canLeave, save };
  useEffect(() => {
    if (!hasDraft) return;
    leaving.current = false;
    registerGuard(async () => {
      if (!(await latest.current.canLeave())) return false;
      leaving.current = true;
      reset();
      return true;
    });
    return () => registerGuard(null);
  }, [hasDraft, registerGuard]);
  const modeTitle = t("3인 AI 음성 면접", "3人のAI音声面接");

  return (
    <section
      className="panel-room"
      ref={room}
      data-phase={phase}
      aria-label={modeTitle}
    >
      <div className="panel-line panel-top">
        <h2>
          {reviewing
            ? t("면접 돌아보기", "面接の振り返り")
            : lobby
              ? t("면접 대기실", "面接待機室")
              : modeTitle}
        </h2>
        {!lobby && (
          <span className="panel-time">
            {language === "ja" ? "日本語" : "한국어"} · {formatTime(elapsed)}
            {minutes > 0 && " / " + formatTime(minutes * 60)}
          </span>
        )}
        {lobby && (
          <small role="status">
            {
              {
                ready: t("키 등록됨 · 유효성 미확인", "キー設定済み・未検証"),
                missing: t("OpenAI 키 설정 필요", "OpenAI キー設定が必要"),
                error: t("키 확인 실패", "キーの確認に失敗"),
                loading: t("등록 여부 확인 중…", "設定状況を確認中…"),
              }[keyState]
            }
          </small>
        )}
      </div>
      {reviewing ? (
        <article className="paper panel-review">
          <h3>
            {modeTitle} · {turns.length}
            {!minutes && " / 5"} {t("답변", "回答")}
          </h3>

          {report?.reply && (
            <div className="panel-reply">
              <b>{t("인사담당자 답변 · 가상 예시", "人事の回答・架空の例")}</b>
              <p>{report.reply}</p>
              <Voice
                text={report.reply}
                speaker={0}
                language={language}
                paused={false}
              />
            </div>
          )}
          {report && (
            <div className="panel-reply">
              <b>{t("AI 답변 피드백", "AIフィードバック")}</b>
              <p>{report.feedback}</p>
            </div>
          )}
          {turns.map((item, i) => (
            <section key={i} className="panel-turn">
              <small>
                {i + 1} · {roles[item.speaker]}
              </small>
              <h3>{item.question}</h3>
              <p>{item.answer}</p>
              <ClipPlayer
                audio={item.clip.audio}
                label={t(`답변 ${i + 1} 녹음`, `回答${i + 1}の録音`)}
              />
            </section>
          ))}
          {saveError}
          {!stored && (
            <label className="panel-consent">
              <Checkbox
                checked={keep}
                disabled={saveState === "saving"}
                onChange={(e) => setKeep(e.target.checked)}
              />
              <span>
                {t(
                  `답변 녹음 ${turns.length}개도 저장`,
                  `回答の録音${turns.length}件も保存`,
                )}
              </span>
            </label>
          )}
          <div className="panel-actions">
            {saveState !== "saved" &&
              !stored &&
              !report && (
                <button
                  className="soft"
                  disabled={saveState === "saving"}
                  onClick={() => load(turns, true)}
                >
                  {t("AI 피드백 요청", "AIにフィードバックを依頼")}
                </button>
              )}
            {saveState === "saved" ? (
              <b role="status">{t("저장 완료", "保存済み")}</b>
            ) : (
              <button
                className="primary"
                disabled={saveState === "saving"}
                aria-busy={saveState === "saving"}
                onClick={save}
              >
                {saveState === "saving"
                  ? t("저장 중…", "保存中…")
                  : stored
                    ? t("녹음 다시 저장", "録音をもう一度保存")
                    : t("기록 저장", "記録を保存")}
              </button>
            )}
            <button
              className="soft"
              disabled={saveState === "saving"}
              onClick={async () => {
                if (await canLeave()) reset();
              }}
            >
              {t("대기실로", "待機室へ")}
            </button>
          </div>
          <small>
            {t(
              "저장하면 문답과 피드백, 선택한 녹음이 플래너에 남습니다. 저장하지 않으면 모두 사라집니다.",
              "保存すると質問・回答とフィードバック、選択した録音がプランナーに残ります。保存しない場合はすべて破棄されます。",
            )}
          </small>
        </article>
      ) : (
        <div className="panel-layout">
          <div className="panel-stage">
            <div className="panel-grid">
              {roles.map((name, i) => (
                <figure
                  className="panel-person"
                  data-active={focus === i}
                  key={i}
                >
                  {i === 3 ? (
                    <Camera
                      enabled={camera}
                      stop={() => {
                        showCamera(false);
                        setCameraError(true);
                      }}
                    />
                  ) : (
                    <img src={`/panel/${i}.svg`} alt="" />
                  )}
                  <figcaption>
                    {i !== 3 && <b>AI</b>}
                    {name}
                  </figcaption>
                  {focus === i && (
                    <strong>
                      {i === 3 ? t("내 차례", "回答中") : t("질문", "質問")}
                    </strong>
                  )}
                </figure>
              ))}
            </div>
            <div className="panel-controls">
              {!paused && configured && !cameraError && (
                <button
                  onClick={() => showCamera(!camera)}
                  aria-pressed={camera}
                >
                  {camera ? <VideoOff /> : <Video />}
                  {camera
                    ? t("카메라 끄기", "カメラを切る")
                    : t("카메라 켜기", "カメラをオン")}
                </button>
              )}
              {lobby ? (
                <small className="push">
                  {t("AI 합성 음성 · 마이크 필수", "AI合成音声・マイク必須")}
                </small>
              ) : (
                <>
                  <button
                    className="push"
                    onClick={async () => {
                      if (answering && !paused) {
                        const answer = await ask({
                          title: t(
                            "녹음을 취소하고 일시 정지할까요?",
                            "録音を破棄して一時停止しますか？",
                          ),
                          message: t(
                            "현재 답변의 녹음과 전사를 중단합니다. 계속할 때 이 질문에 다시 답해 주세요.",
                            "録音と文字起こしを中断します。再開時にこの質問にもう一度回答してください。",
                          ),
                          confirm: t("녹음 취소 후 정지", "録音を破棄して停止"),
                          danger: true,
                        });
                        if (
                          answer !== "confirm" ||
                          latest.current.phase !== "answer"
                        )
                          return;
                        setInterrupted(true);
                        setPhase("question");
                      }
                      showCamera(false);
                      pause(!paused);
                    }}
                  >
                    {paused ? <Play /> : <Pause />}
                    {paused
                      ? t("계속하기", "再開")
                      : t("일시 정지", "一時停止")}
                  </button>
                  <button className="panel-end" onClick={leave}>
                    <PhoneOff />
                    {t("면접 종료", "面接終了")}
                  </button>
                </>
              )}
            </div>
            {cameraError && !paused && (
              <div className="panel-camera-error">
                <p role="alert">
                  {t(
                    "카메라 권한과 연결을 확인하세요. 카메라 없이도 면접을 진행할 수 있습니다.",
                    "カメラの権限と接続を確認してください。カメラなしでも面接を続けられます。",
                  )}
                </p>
                <button
                  ref={cameraRetry}
                  className="soft"
                  onClick={() => {
                    setCameraError(false);
                    showCamera(true);
                  }}
                >
                  {t("카메라 다시 시도", "カメラを再試行")}
                </button>
                <button className="link" onClick={() => setCameraError(false)}>
                  {t("카메라 없이 계속하기", "カメラなしで続ける")}
                </button>
              </div>
            )}
          </div>
          <div className="paper panel-side">
            {saveError}
            {interrupted && (
              <p className="panel-help" role="status">
                {t(
                  `마지막 답변이 제출되지 않았습니다. 제출 완료 ${index}개. ${index + 1}번 질문(${headings[step.topic]})에 다시 답해 주세요.`,
                  `最後の回答は未提出です。提出済み${index}件。${index + 1}問目（${headings[step.topic]}）にもう一度回答してください。`,
                )}
              </p>
            )}
            {lobby ? (
              <>
                <h3>{modeTitle}</h3>
                <p>
                  {minutes
                    ? t(
                        `약 ${minutes}분 동안 답변에 맞춰 질문이 이어지고, 마지막 ${closingSeconds(minutes) / 60}분은 역질문입니다. 답변은 한 번에 2분까지이며, 면접이 길수록 API 요금이 늘어납니다.`,
                        `約${minutes}分間、回答に合わせて質問が続き、最後の${closingSeconds(minutes) / 60}分は逆質問です。回答は1回2分までで、面接が長いほどAPI料金が増えます。`,
                      )
                    : t(
                        "총 5문항입니다. 질문을 듣고 답변을 마치거나 2분이 지나면 음성이 전송됩니다.",
                        "全5問です。質問を聞き、回答を終えるか2分経過すると録音が送信されます。",
                      )}
                </p>
                {configured ? (
                  <>
                    {available.length > 0 && (
                      <div className="choice-field">
                        <small>
                          {t("지원 직무 (선택)", "応募職種（任意）")}
                        </small>
                        <Select
                          label={t("지원 직무 (선택)", "応募職種（任意）")}
                          value={chosen?.id ?? ""}
                          options={["", ...choices.keys()]}
                          optionLabel={(id) => {
                            const job = choices.get(id);
                            return job
                              ? [job.company, job.title]
                                  .filter(Boolean)
                                  .join(" · ")
                              : t("일반 면접", "一般面接");
                          }}
                          onChange={(id) => {
                            selectJob(id);
                            agree(null);
                          }}
                        />
                      </div>
                    )}
                    <div>
                      <small>{t("면접 길이", "面接の長さ")}</small>
                      <div
                        className="panel-tabs"
                        role="group"
                        aria-label={t("면접 길이", "面接の長さ")}
                      >
                        {lengths.map((value) => (
                          <button
                            key={value}
                            aria-pressed={minutes === value}
                            onClick={() => setMinutes(value)}
                          >
                            {value
                              ? t(`${value}분`, `${value}分`)
                              : t("5문항", "5問")}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <small>{t("면접 언어", "面接の言語")}</small>
                      <div
                        className="panel-tabs"
                        role="group"
                        aria-label={t("면접 언어", "面接の言語")}
                      >
                        {(["ko", "ja"] as const).map((l) => (
                          <button
                            key={l}
                            aria-pressed={language === l}
                            onClick={() => lang(l)}
                          >
                            {l === "ja" ? "日本語" : "한국어"}
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="panel-consent">
                      <Checkbox
                          checked={consent}
                          onChange={(e) =>
                            agree(e.target.checked ? consentFor : null)
                          }
                        />
                      <span>
                        {t(
                          "선택한 직무와 면접 문답·녹음 음성을 OpenAI로 보내는 데 동의합니다. API 요금이 발생합니다.",
                          "選択した職種、面接のやり取りと録音をOpenAIに送信することに同意します。API料金が発生します。",
                        )}
                      </span>
                    </label>
                    <button
                      className="primary panel-start"
                      disabled={!consent}
                      onClick={() => {
                        if (consent) {
                          sessionJob.current = chosen;
                          tick(0);
                          void load([]);
                          top();
                        }
                      }}
                    >
                      {t("AI 면접 시작", "AI面接を開始")} <ArrowRight />
                    </button>
                  </>
                ) : (
                  keyState !== "loading" && (
                    <div className="panel-actions push-down">
                      {keyState === "error" && (
                        <button className="soft" onClick={retry}>
                          {t("다시 시도", "再試行")}
                        </button>
                      )}
                      <button className="soft" onClick={openSettings}>
                        {t("모의 면접 설정 열기", "模擬面接の設定を開く")}
                        <ArrowRight aria-hidden />
                      </button>
                      <small>
                        {t(
                          "저장 기록은 키 없이 열 수 있습니다.",
                          "保存した記録はキーがなくても開けます。",
                        )}
                      </small>
                    </div>
                  )
                )}
              </>
            ) : paused ? (
              <>
                <h3>{t("일시 정지", "一時停止")}</h3>
                <p>
                  {t(
                    "카메라와 마이크를 껐습니다. 계속하면 진행 중이던 질문으로 돌아갑니다.",
                    "カメラとマイクを停止しました。再開すると質問に戻ります。",
                  )}
                </p>
              </>
            ) : phase === "pending" ? (
              <h3 role="status">
                {requestReview
                  ? t("답변을 분석하고 있습니다…", "回答を分析しています…")
                  : t(
                      "다음 질문을 준비하고 있습니다…",
                      "質問を準備しています…",
                    )}
              </h3>
            ) : phase === "error" ? (
              <>
                <p role="alert">{error}</p>
                <button
                  className="primary"
                  onClick={() => load(turns, requestReview)}
                >
                  {t("다시 시도", "再試行")}
                </button>
                {turns.length > 0 ? (
                  <button
                    className="soft"
                    onClick={() => {
                      warn("");
                      finish();
                    }}
                  >
                    {t("제출한 답변 보기", "提出済みの回答を見る")}
                  </button>
                ) : (
                  <button className="soft" onClick={reset}>
                    {t("대기실로", "待機室へ")}
                  </button>
                )}
              </>
            ) : (
              prompt && (
                <>
                  <div className="panel-line">
                    <b className="panel-tag">{headings[step.topic]}</b>
                    <small>
                      {minutes
                        ? t(`질문 ${index + 1}`, `質問${index + 1}`)
                        : `${index + 1} / 5`}
                    </small>
                  </div>
                  <div className="panel-progress" aria-hidden>
                    {topics(minutes).map((topic, i, all) => (
                      <i data-on={i <= all.indexOf(step.topic)} key={topic} />
                    ))}
                  </div>
                  <h3>
                    {answering ? t("내 차례", "自分の番") : roles[speaker]}
                  </h3>
                  <p>
                    {answering
                      ? t(
                          "마이크를 향해 평소 면접처럼 답하세요.",
                          "普段の面接と同じようにマイクに向かって話してください。",
                        )
                      : t(
                          "면접관의 질문이 끝나면 마이크를 켤 수 있습니다.",
                          "面接官の質問が終わるとマイクを使えます。",
                        )}
                  </p>
                  {answering && (
                    <SpokenAnswer
                      submit={next}
                      back={() => setPhase("question")}
                    />
                  )}
                </>
              )
            )}
            {prompt && (
              <Voice
                key={index}
                speaker={speaker}
                text={prompt.question}
                language={language}
                paused={paused || answering}
              >
                <button
                  className="primary"
                  onClick={() => {
                    setInterrupted(false);
                    setPhase("answer");
                  }}
                >
                  <Mic />
                  {last
                    ? t("역질문하기", "逆質問する")
                    : t("답변 시작", "回答を開始")}
                </button>
              </Voice>
            )}
          </div>
        </div>
      )}
      {!reviewing && (
        <small className="panel-privacy">
          <ShieldCheck size={16} />
          {t(
            "카메라 영상은 내 화면에만 표시됩니다. 탭을 바꾸면 녹음이 중단됩니다.",
            "カメラ映像は自分の画面だけに表示されます。タブを切り替えると録音が中断されます。",
          )}
        </small>
      )}
    </section>
  );
}
