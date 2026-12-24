import type { Entry } from "./records";
import { isActiveJob } from "./stages.js";
export { waiting } from "./stages.js";

/** `calendar` is only set for calendars other than the main one. */
type GoogleEvent = { title: string; date: string; time: string; calendar?: string };
export type AgendaItem = {
  key: string;
  date: string;
  time?: string;
  title: string;
  type: string;
  done: boolean;
  source: "event" | "posting" | "offer" | "google";
  calendar?: string;
  entry?: Entry;
  job?: Entry;
};

function localSchedule(rows: Entry[]) {
  const jobs = new Map(
    rows
      .filter((row) => row.kind === "job" && row.id)
      .map((row) => [row.id, row]),
  );
  const items: AgendaItem[] = [];
  for (const row of rows) {
    const job = isActiveJob(row);
    if (!job && row.kind !== "event") continue;
    if (row.date) {
      items.push({
        key: "task-" + row.id,
        date: row.date,
        time: row.time,
        title: row.title,
        type:
          job || row.category === "지원 마감" ? "마감" : row.category || "일정",
        source: job ? "posting" : "event",
        entry: row,
        job:
          row.kind === "event" && row.jobId ? jobs.get(row.jobId) : undefined,
        done: !!row.done,
      });
    }
    // Keep the original posting intact. Its deadline and its offer are independent.
    if (
      job &&
      row.stage === "내정" &&
      row.offerDate &&
      (!row.offerDecision || row.offerDecision === "검토 중")
    ) {
      items.push({
        key: "offer-" + row.id,
        date: row.offerDate,
        title: row.title,
        type: "내정 회신",
        source: "offer",
        entry: row,
        done: false,
      });
    }
  }
  return items;
}

export function schedule(rows: Entry[], google: GoogleEvent[] = []) {
  const items = localSchedule(rows);
  google.forEach((event, i) => {
    items.push({
      ...event,
      key: "google-" + i,
      type: "Google",
      source: "google",
      done: false,
    });
  });
  return items.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time || "24:00").localeCompare(b.time || "24:00") ||
      a.title.localeCompare(b.title) ||
      a.key.localeCompare(b.key),
  );
}

export function remainingCount(rows: Entry[], today: string) {
  return localSchedule(rows).filter((item) => item.date === today && !item.done)
    .length;
}

export function agenda(rows: Entry[], google: GoogleEvent[], selected: string) {
  const items = schedule(rows, google);
  const days = new Map<string, AgendaItem[]>();
  for (const item of items) {
    if (!days.has(item.date)) days.set(item.date, []);
    days.get(item.date)!.push(item);
  }
  const day = days.get(selected) ?? [];
  const tasks = day.filter(checkable);
  return {
    days,
    day,
    tasks,
    done: tasks.filter((item) => item.done).length,
    imported: day.filter((item) => item.source === "google").length,
    upcoming: items.filter((item) => item.date > selected && !item.done),
  };
}

export function checkable(item: AgendaItem) {
  return item.source === "posting" || item.source === "event";
}

// Do not update an earlier round or replace a final decision after marking an event done.
export function canRequestResult(item: AgendaItem) {
  const job = item.job;
  return (
    item.type === "면접" &&
    job?.stage === "전형 진행" &&
    job.phase === "면접" &&
    (job.outcome === "예정" || job.outcome === "일정조정중") &&
    !!job.process &&
    item.entry?.process === job.process
  );
}

export function dateLabel(
  date: string,
  today: string,
  ja: boolean,
  weekday = false,
) {
  if (date === today && !weekday) return ja ? "今日" : "오늘";
  return new Date(date + "T12:00:00").toLocaleDateString(
    ja ? "ja-JP" : "ko-KR",
    {
      year: date.slice(0, 4) !== today.slice(0, 4) ? "numeric" : undefined,
      month: "long",
      day: "numeric",
      weekday: weekday ? "short" : undefined,
    },
  );
}
