import { Check, ChevronDown, CircleCheck, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { usePreferences, useText } from "./Preferences";
import { ExternalLink } from "./shared/ui/ExternalLink";
import { blank, iso, type Entry, type Open } from "./records";
import { holidays } from "./holidays";
import {
  agenda,
  canRequestResult,
  checkable,
  dateLabel,
  type AgendaItem,
} from "./schedule";
import "./today.css";

export type AgendaData = ReturnType<typeof agenda>;
export type AgendaActions = {
  selected: string;
  open: Open;
  update: (entry: Entry) => Promise<void>;
  practice: (jobId?: string) => void;
};

function useItemLabels(item: AgendaItem) {
  const t = useText();
  const { entry, source, job } = item;
  const title = item.title || t("제목 없음", "無題");
  const time =
    item.time ||
    (source === "google" ? t("종일", "終日") : t("시간 미정", "時刻未定"));
  const type =
    source === "posting"
      ? t("공고 마감", "求人締切")
      : source === "offer"
        ? t("내정 회신", "内定返答")
        : item.type === "마감"
          ? t("지원 마감", "応募期限")
          : t(item.type);
  const context = (
    source === "google"
      ? [item.calendar, t("읽기 전용", "閲覧のみ")]
      : [
          entry?.company || job?.company,
          job?.title,
          source === "event" && entry?.location,
        ]
  )
    .filter(Boolean)
    .join(" · ");
  return { time, title, type, context };
}

// Both calendar views use the same source colours, date order and completion state.
export function AgendaPreview({
  item,
  open,
  upcoming = false,
}: {
  item: AgendaItem;
  open: Open;
  upcoming?: boolean;
}) {
  const { prefs } = usePreferences();
  const t = useText();
  const { time, title, type, context } = useItemLabels(item);
  const content = (
    <>
      <span className="task-type" data-kind={item.type}>
        {type}
      </span>
      <span className="today-text">
        <b className="task-title">
          {item.done && <Check size={14} aria-hidden />} {title}
        </b>
        <small>
          {[upcoming && dateLabel(item.date, iso(), prefs.ja), time, context]
            .filter(Boolean)
            .join(" · ")}
        </small>
      </span>
    </>
  );
  const classes = "agenda-item" + (upcoming ? " home-upcoming" : "");
  const entry = item.entry;
  return entry ? (
    <button
      className={classes}
      data-record-id={entry.id}
      data-done={item.done}
      aria-description={item.done ? t("완료", "完了") : undefined}
      onClick={() =>
        open(entry, item.source === "offer" ? "status" : undefined)
      }
    >
      {content}
    </button>
  ) : (
    <div className={classes + " google-item"}>{content}</div>
  );
}

function Task({
  item,
  open,
  practice,
  pending,
  toggle,
  index,
}: Pick<AgendaActions, "open" | "practice"> & {
  item: AgendaItem;
  pending: boolean;
  toggle: (entry: Entry) => void;
  index: number;
}) {
  const t = useText();
  const { time, title, type, context } = useItemLabels(item);
  const { entry, job, source } = item;
  const content = (
    <>
      <span className="time-tag">
        <b>{time}</b>
        <span className="task-type" data-kind={item.type}>
          {type}
        </span>
      </span>
      <span className="today-text">
        <b className="task-title">{title}</b>
        {context && <small>{context}</small>}
      </span>
    </>
  );
  if (!entry)
    return (
      <div className="today-row google-item">
        <div className="task-main">{content}</div>
      </div>
    );
  const interview = item.type === "면접";
  const href =
    entry.url && (source === "posting" || item.type === "과제")
      ? entry.url
      : undefined;
  return (
    <div className="today-row" data-done={item.done}>
      {checkable(item) && (
        <button
          className="check-task"
          role="checkbox"
          aria-checked={item.done}
          aria-label={[
            `${index + 1}.`,
            title,
            type,
            time,
            context,
            t("완료", "完了"),
          ]
            .filter(Boolean)
            .join(" · ")}
          disabled={pending}
          aria-busy={pending}
          onClick={() => toggle(entry)}
        >
          <span>
            {item.done && <Check size={15} strokeWidth={3} aria-hidden />}
          </span>
        </button>
      )}
      <button
        className="task-main"
        data-record-id={entry.id}
        onClick={() => open(entry, source === "offer" ? "status" : undefined)}
        disabled={pending}
      >
        {content}
      </button>
      {interview && !item.done && (
        <button
          className="soft"
          onClick={() => practice(job?.id)}
          disabled={pending}
        >
          {t("모의 면접")}
        </button>
      )}
      {href && (
        <ExternalLink href={href} context={title}>
          {source === "posting"
            ? t("공고 열기", "求人を開く")
            : t("제출 링크", "提出リンク")}
        </ExternalLink>
      )}
    </div>
  );
}

export function DayTasks({
  data,
  selected,
  open,
  update,
  practice,
  empty,
  home = false,
}: AgendaActions & {
  data: AgendaData;
  empty?: ReactNode;
  home?: boolean;
}) {
  const t = useText();
  const { prefs } = usePreferences();
  const [hidden, hide] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [prompt, ask] = useState<string>();
  const { day, done, tasks, imported } = data;
  const shown = day.filter((item) => !hidden || !item.done);
  const firstUntimed = shown.find((item) => !item.time);
  const resultJob = day.find(
    (item) => item.key === prompt && item.done && canRequestResult(item),
  )?.job;
  async function change(entry: Entry, after: () => void) {
    if (!entry.id || pending.includes(entry.id)) return;
    const id = entry.id;
    setPending((ids) => [...ids, id]);
    setMessage("");
    try {
      await update(entry);
      after();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? t(error.message)
          : t("저장하지 못했습니다.", "保存できませんでした。"),
      );
    } finally {
      setPending((ids) => ids.filter((x) => x !== id));
    }
  }

  return (
    <section className="today-tasks agenda paper" aria-label={t("일정")}>
      <div className="today-head">
        <h2>
          {home ? t("일정") : dateLabel(selected, iso(), prefs.ja, true)}
          <small>
            {day.length}
            {t("건", "件")}
            {imported > 0 && ` · Google ${imported}`}
          </small>
        </h2>
        <div className="today-tools">
          {done > 0 && (
            <button
              className="link"
              aria-pressed={hidden}
              onClick={() => hide(!hidden)}
            >
              {hidden
                ? t("완료 보기", "完了を表示")
                : t("완료 숨기기", "完了を非表示")}
            </button>
          )}
          <button
            className="link day-add icon-button"
            aria-label={t("선택한 날에 추가")}
            title={t("일정 추가", "予定を追加")}
            onClick={() => open(blank("event", { date: selected }))}
          >
            <Plus size={20} aria-hidden />
          </button>
        </div>
      </div>
      {tasks.length > 0 && (
        <div
          className="task-meter"
          role="progressbar"
          aria-label={t("완료한 일정", "完了した予定")}
          aria-valuemin={0}
          aria-valuenow={done}
          aria-valuemax={tasks.length}
        >
          <small>
            {done} / {tasks.length} {t("완료", "完了")}
          </small>
          <span>
            <i style={{ width: `${(100 * done) / tasks.length}%` }} />
          </span>
        </div>
      )}
      {holidays(selected, prefs).map((name) => (
        <p className="holiday" key={name}>
          {name}
        </p>
      ))}
      {message && <p role="alert">{message}</p>}
      {resultJob?.id && (
        <div className="result-action" role="status">
          <span>
            {resultJob.title} ·{" "}
            {t(
              "면접을 결과 대기로 변경할까요?",
              "面接を結果待ちに変更しますか？",
            )}
          </span>
          <button
            className="link"
            disabled={pending.includes(resultJob.id)}
            onClick={() =>
              change({ ...resultJob, outcome: "결과 대기" }, () =>
                ask(undefined),
              )
            }
          >
            {t("결과 대기로 변경", "結果待ちに変更")}
          </button>
          <button className="link" onClick={() => ask(undefined)}>
            {t("그대로 두기", "そのままにする")}
          </button>
        </div>
      )}
      {shown.map((item, index) => (
        <div key={item.key} className="task-slot">
          {firstUntimed === item && (
            <small className="all-day-label">
              {t("종일 · 시간 미정", "終日・時刻未定")}
            </small>
          )}
          <Task
            item={item}
            index={index}
            open={open}
            practice={practice}
            pending={pending.includes(item.entry?.id ?? "")}
            toggle={(entry) =>
              change({ ...entry, done: !item.done }, () => {
                if (canRequestResult(item))
                  ask(item.done ? undefined : item.key);
              })
            }
          />
        </div>
      ))}
      {!shown.length &&
        (empty ?? (
          <div className="quiet">
            <CircleCheck size={22} aria-hidden />
            {day.length
              ? t("할 일을 모두 마쳤습니다.", "すべて完了しました。")
              : t("등록한 일정이 없습니다.")}
          </div>
        ))}
    </section>
  );
}

export function ScheduleSection({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className: string;
}) {
  const [compact] = useState(() => matchMedia("(max-width: 760px)"));
  const [expanded, show] = useState(() => !compact.matches);
  useEffect(() => {
    const resize = () => show(!compact.matches);
    compact.addEventListener("change", resize);
    return () => compact.removeEventListener("change", resize);
  }, [compact]);
  return (
    <section className={className}>
      <h3>
        <button
          className="schedule-toggle"
          aria-expanded={expanded}
          onClick={() => show(!expanded)}
        >
          {title} <ChevronDown size={16} aria-hidden />
        </button>
      </h3>
      {expanded && children}
    </section>
  );
}

export function Upcoming({ data, open }: { data: AgendaData; open: Open }) {
  const t = useText();
  const [all, showAll] = useState(false);
  const { upcoming } = data;
  return (
    <ScheduleSection
      className="upcoming"
      title={t("다가오는 일정", "今後の予定") + ` · ${upcoming.length}`}
    >
      <small>
        {t("선택한 날 이후 · 완료 제외", "選択日の翌日から・完了分を除く")}
      </small>
      {(all ? upcoming : upcoming.slice(0, 4)).map((item) => (
        <AgendaPreview key={item.key} item={item} open={open} upcoming />
      ))}
      {!upcoming.length && (
        <p>{t("예정된 일정이 없습니다.", "今後の予定はありません。")}</p>
      )}
      {upcoming.length > 4 && (
        <button
          className="link"
          aria-expanded={all}
          onClick={() => showAll(!all)}
        >
          {all
            ? t("접기", "折りたたむ")
            : t("다가오는 일정 모두 보기", "今後の予定をすべて表示")}
        </button>
      )}
    </ScheduleSection>
  );
}
