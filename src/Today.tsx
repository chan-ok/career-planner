import { useRef } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Help } from "./Help";
import { usePreferences, useText } from "./Preferences";
import { DatePicker, useAgenda } from "./Calendar";
import { DayTasks, Upcoming, type AgendaActions } from "./Agenda";
import { Sample } from "./Sample";
import { blank, iso, type Entry, type Open } from "./records";
import { dateLabel } from "./schedule";
import { matchesStage } from "./stages.js";
import { interviewFor } from "./editor/model";

type Props = AgendaActions & {
  rows: Entry[];
  select: (date: string) => void;
  directory: (filter?: string) => void;
};

function FollowUp({
  rows,
  filter,
  directory,
  open,
}: Pick<Props, "rows" | "directory"> & {
  filter: "결과 대기" | "일정조정중";
  open: Open;
}) {
  const t = useText();
  const jobs = rows.filter((row) => matchesStage(row, filter));
  if (!jobs.length) return null;
  const scheduling = filter === "일정조정중";
  return (
    <section className="paper waiting-panel">
      <div className="today-head">
        <h2>
          <button onClick={() => directory(filter)}>
            {t(filter)} <small>{jobs.length}</small>
            {jobs.length <= 3 && <ChevronRight size={16} aria-hidden />}
          </button>
        </h2>
        {jobs.length > 3 && (
          <button className="link" onClick={() => directory(filter)}>
            {t("모두 보기", "すべて表示")}{" "}
            <ChevronRight size={16} aria-hidden />
          </button>
        )}
      </div>
      {jobs.slice(0, 3).map((job) => (
        <div className="waiting-row" key={job.id}>
          <button
            className="waiting-job"
            data-record-id={job.id}
            onClick={() => open(job)}
          >
            <span className="company-avatar" aria-hidden>
              {Array.from(job.company || job.title)[0]}
            </span>
            <span className="today-text">
              <b>{job.company || job.title}</b>
              <small>
                {[
                  job.company && job.title,
                  t(job.process || job.phase || "면접"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </span>
          </button>
          <button
            className="change-status"
            aria-description={[job.company, job.title]
              .filter(Boolean)
              .join(" · ")}
            onClick={() =>
              scheduling
                ? open(interviewFor(rows, job), "schedule")
                : open(job, "status")
            }
          >
            {scheduling
              ? t("날짜 지정", "日程設定")
              : t("상태 변경", "状態を変更")}
          </button>
        </div>
      ))}
    </section>
  );
}

export function Today({ rows, select, directory, ...actions }: Props) {
  const { selected, open } = actions;
  const t = useText();
  const { prefs } = usePreferences();
  const today = iso();
  const data = useAgenda(rows, selected);
  const page = useRef<HTMLDivElement>(null);
  function pick(date: string) {
    select(date);
    if (page.current && page.current.clientWidth <= 880) window.scrollTo(0, 0);
  }
  return (
    <div className="today-page" ref={page}>
      <header className="workspace-header today-title">
        <div className="workspace-heading">
          <h1 aria-live="polite">
            {selected === today
              ? t("오늘 할 일", "今日のタスク")
              : t("선택한 날의 할 일", "選択日のタスク")}
          </h1>
          <small>{dateLabel(selected, today, prefs.ja, true)}</small>
        </div>
        {selected !== today && (
          <button className="soft" onClick={() => pick(today)}>
            {t("오늘", "今日")}
          </button>
        )}
        <Help page="home" />
      </header>
      <div className="today-layout">
        <div className="today-column">
          <DayTasks
            key={selected}
            home
            data={data}
            {...actions}
            empty={
              !data.days.size && !rows.some((row) => row.kind === "job") ? (
                <Sample
                  kind="home"
                  onStart={() => open(blank("event", { date: selected }))}
                />
              ) : null
            }
          />
          <FollowUp
            rows={rows}
            filter="일정조정중"
            directory={directory}
            open={open}
          />
          <FollowUp
            rows={rows}
            filter="결과 대기"
            directory={directory}
            open={open}
          />
        </div>
        <div className="today-column">
          <section className="paper today-status">
            <div className="today-head">
              <h2>{t("지원 현황")}</h2>
              <button className="link" onClick={() => directory()}>
                {t("기업별 보기", "企業別に見る")}{" "}
                <ArrowRight size={16} aria-hidden />
              </button>
            </div>
            <div className="today-totals">
              {["검토중", "전형 진행", "내정"].map((stage) => (
                <button key={stage} onClick={() => directory(stage)}>
                  <small>{t(stage)}</small>
                  <b>
                    {
                      rows.filter(
                        (row) => row.kind === "job" && matchesStage(row, stage),
                      ).length
                    }
                  </b>
                </button>
              ))}
            </div>
          </section>
          <aside className="paper mini-cal">
            <DatePicker
              compact
              data={data}
              open={open}
              selected={selected}
              select={pick}
            />
            <Upcoming key={selected} data={data} open={open} />
          </aside>
        </div>
      </div>
    </div>
  );
}
