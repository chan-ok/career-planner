import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CalendarControls, useGoogleEvents } from "./GoogleCalendar";
import { agenda, dateLabel, type AgendaItem } from "./schedule";
import {
  AgendaPreview,
  DayTasks,
  ScheduleSection,
  Upcoming,
  type AgendaActions,
  type AgendaData,
} from "./Agenda";
import { useText, usePreferences } from "./Preferences";
import { holidays } from "./holidays";
import { blank, iso, type Entry, type Open } from "./records";
import { isActiveJob } from "./stages.js";

type PickerProps = {
  data: AgendaData;
  selected: string;
  select: (date: string) => void;
  open: Open;
};

function DayMarkers({
  day,
  names,
  compact,
}: {
  day: AgendaItem[];
  names: string[];
  compact: boolean;
}) {
  const t = useText();
  const kinds = new Set(day.map((item) => item.type));
  return (
    <>
      {!compact && (
        <>
          {names.map((name) => (
            <em className="holiday" key={name} title={name}>
              {name}
            </em>
          ))}
          {day.slice(0, 2).map((item) => (
            <em
              key={item.key}
              data-kind={item.type}
              data-done={item.done}
              className={
                "day-entry " +
                (item.source === "google"
                  ? "gcal"
                  : item.source === "posting"
                    ? "job"
                    : "event")
              }
            >
              {item.done && "✓ "}
              {item.source === "google" && "G · "}
              {item.title || t("제목 없음", "無題")}
            </em>
          ))}
          {day.length > 2 && (
            <small className="day-overflow">+{day.length - 2}</small>
          )}
        </>
      )}
      <i className="day-markers" aria-hidden>
        {names.length > 0 && <i className="day-holiday" />}
        {(kinds.has("마감") || kinds.has("내정 회신")) && (
          <i className="day-dot due" data-kind="마감" />
        )}
        {kinds.has("Google") && <i className="day-dot" data-kind="Google" />}
        {kinds.has("과제") && <i className="day-dot" data-kind="과제" />}
        {day.some(
          (item) =>
            !["마감", "내정 회신", "Google", "과제"].includes(item.type),
        ) && <i className="day-dot" data-kind="일정" />}
      </i>
    </>
  );
}

export function useAgenda(rows: Entry[], selected: string) {
  const google = useGoogleEvents();
  return useMemo(
    () => agenda(rows, google, selected),
    [rows, google, selected],
  );
}

// Browsing a neighbouring month/week must leave the selected day and scroll position alone.
export function DatePicker({
  data,
  selected,
  select,
  open,
  compact = false,
}: PickerProps & { compact?: boolean }) {
  const today = iso();
  const t = useText();
  const { prefs, change } = usePreferences();
  const { weekly, ja } = prefs;
  const [cursor, browse] = useState(selected);
  useEffect(() => browse(selected), [selected]);
  const weekdays = ja ? "日月火水木金土" : "일월화수목금토";
  const current = new Date(cursor + "T12:00:00");
  const year = current.getFullYear(),
    month = current.getMonth();
  const offset = new Date(year, month, 1).getDay();
  const count = new Date(year, month + 1, 0).getDate();
  const weekDay = (i: number) =>
    iso(new Date(year, month, current.getDate() + i, 12));
  const dates = weekly
    ? Array.from({ length: 7 }, (_, i) => weekDay(i - current.getDay()))
    : Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, i) =>
        iso(new Date(year, month, i + 1 - offset)),
      );
  const heading = weekly ? (
    <>
      <time dateTime={dates[0]}>{dateLabel(dates[0], today, ja, true)}</time>
      {" – "}
      <time dateTime={dates[6]}>{dateLabel(dates[6], today, ja, true)}</time>
    </>
  ) : (
    current.toLocaleDateString(ja ? "ja-JP" : "ko-KR", {
      month: "long",
      year: "numeric",
    })
  );
  const move = (step: number) =>
    browse(weekly ? weekDay(step * 7) : iso(new Date(year, month + step, 1)));
  const pick = (date: string) => {
    browse(date);
    select(date);
  };
  const visible = (date: string) =>
    weekly ? dates.includes(date) : cursor.slice(0, 7) === date.slice(0, 7);
  const setWeekly = (next: boolean) => {
    if (visible(selected)) browse(selected);
    change({ weekly: next });
  };
  const showsToday = visible(today);
  const showToday = !compact || (selected === today && !showsToday);
  return (
    <>
      {!compact && <CalendarControls date={cursor} />}
      <section
        className="paper calendar"
        aria-label={t("일정 달력", "予定カレンダー")}
      >
        <div className="cal-toolbar">
          <h2 aria-live="polite">{heading}</h2>
          <div
            className="tabs view-modes"
            role="group"
            aria-label={t("달력 표시 방식", "カレンダーの表示形式")}
          >
            <button aria-pressed={!weekly} onClick={() => setWeekly(false)}>
              {t("월간", "月間")}
            </button>
            <button aria-pressed={weekly} onClick={() => setWeekly(true)}>
              {t("주간", "週間")}
            </button>
          </div>
          <div className="flex bar">
            {showToday && (
              <button className="soft" onClick={() => pick(today)}>
                {t("오늘", "今日")}
              </button>
            )}
            <button
              className="icon-button"
              aria-label={weekly ? t("이전 주", "前週") : t("이전 달", "前月")}
              onClick={() => move(-1)}
            >
              <ChevronLeft size={19} aria-hidden />
            </button>
            <button
              className="icon-button"
              aria-label={weekly ? t("다음 주", "翌週") : t("다음 달", "翌月")}
              onClick={() => move(1)}
            >
              <ChevronRight size={19} aria-hidden />
            </button>
          </div>
        </div>
        <div className="days">
          {[...weekdays].map((d) => (
            <small key={d}>{d}</small>
          ))}
          {dates.map((d, index) => {
            const day = data.days.get(d) ?? [];
            const names = holidays(d, prefs);
            const due = day.some(
              (item) => item.type === "마감" || item.type === "내정 회신",
            );
            const description = [
              d === today && t("오늘", "今日"),
              t("일정") + " " + day.length + t("건", "件"),
              due && t("마감 포함", "締切あり"),
              day.some((item) => item.source === "google") && "Google",
              ...names,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <button
                key={d}
                aria-label={d}
                aria-description={description}
                aria-current={d === today ? "date" : undefined}
                className={[
                  "day",
                  dates[index - 7] === selected && "after-selected",
                  !weekly && d.slice(0, 7) !== cursor.slice(0, 7) && "out",
                  d === today && "now",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-pressed={selected === d}
                onClick={() => pick(d)}
                onDoubleClick={() => open(blank("event", { date: d }))}
              >
                <span>{Number(d.slice(-2))}</span>
                {day.length > 0 && (
                  <small
                    className="day-count"
                    data-due={due}
                    data-many={day.length > 9}
                  >
                    {day.length}
                  </small>
                )}
                <DayMarkers day={day} names={names} compact={compact} />
              </button>
            );
          })}
        </div>
        <div className="legend">
          <span data-kind="일정">{t("일정")}</span>
          <span data-kind="마감">{t("마감")}</span>
          <span data-kind="과제">{t("과제")}</span>
          <span data-kind="Google">Google</span>
          {(prefs.jpDays || prefs.krDays) && (
            <span data-kind="휴일">{t("휴일", "祝日")}</span>
          )}
        </div>
      </section>
      {compact ? (
        <CalendarControls date={cursor} />
      ) : (
        weekly && (
          <ScheduleSection
            title={t("주간 일정", "週間予定")}
            className="week-agenda paper"
          >
            {dates.map((date, i) => {
              const items = data.days.get(date) ?? [];
              const names = holidays(date, prefs);
              return (
                <div key={date} className="week-line">
                  <button
                    aria-pressed={date === selected}
                    onClick={() => pick(date)}
                  >
                    <span>{dateLabel(date, today, ja)}</span>
                    <span>{weekdays[i]}</span>
                  </button>
                  <div>
                    {names.map((name) => (
                      <small className="holiday" key={name}>
                        {name}
                      </small>
                    ))}
                    {items.map((item, index) => (
                      <Fragment key={item.key}>
                        {!item.time && items[index - 1]?.time && (
                          <small className="all-day-label">
                            {t("종일 · 시간 미정", "終日・時刻未定")}
                          </small>
                        )}
                        <AgendaPreview item={item} open={open} />
                      </Fragment>
                    ))}
                    {!names.length && !items.length && <small>—</small>}
                  </div>
                </div>
              );
            })}
          </ScheduleSection>
        )
      )}
    </>
  );
}

export function Calendar({
  rows,
  applications = false,
  select,
  ...actions
}: AgendaActions & {
  rows: Entry[];
  applications?: boolean;
  select: (date: string) => void;
}) {
  const { selected, open } = actions;
  const t = useText();
  const data = useAgenda(rows, selected);
  const details = useRef<HTMLDivElement>(null);
  function pick(date: string) {
    select(date);
    if (matchMedia("(max-width: 760px)").matches) {
      requestAnimationFrame(() =>
        details.current?.firstElementChild?.scrollIntoView({ block: "start" }),
      );
    }
  }
  const undated = applications
    ? rows.filter((row) => isActiveJob(row) && !row.date)
    : [];
  return (
    <div className="calendar-layout">
      <div className="calendar-browser">
        <DatePicker data={data} selected={selected} select={pick} open={open} />
      </div>
      <div className="calendar-details" ref={details}>
        <DayTasks key={"tasks-" + selected} data={data} {...actions} />
        <aside className="paper calendar-next">
          <Upcoming key={selected} data={data} open={open} />
          {undated.length > 0 && (
            <ScheduleSection
              className="undated"
              title={t("마감일 미정") + " · " + undated.length}
            >
              {undated.map((item) => (
                <button
                  key={item.id}
                  className="agenda-item"
                  data-record-id={item.id}
                  onClick={() => open(item)}
                >
                  <span className="task-type">{t(item.stage || "")}</span>
                  <span className="today-text">
                    <b>{item.title}</b>
                    <small>{item.company}</small>
                  </span>
                </button>
              ))}
            </ScheduleSection>
          )}
        </aside>
      </div>
    </div>
  );
}
