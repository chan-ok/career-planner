import test from "node:test";
import assert from "node:assert/strict";
import {
  agenda,
  canRequestResult,
  checkable,
  dateLabel,
  remainingCount,
  schedule,
  waiting,
} from "../src/schedule.ts";

const today = "2026-12-22";
const tomorrow = "2026-12-23";
const job = {
  id: "j1",
  kind: "job",
  title: "QA",
  company: "새봄",
  date: today,
  time: "17:00",
  stage: "전형 진행",
  phase: "면접",
  process: "3차 면접",
  outcome: "예정",
};
const event = {
  id: "e1",
  kind: "event",
  title: "기술 면접",
  category: "면접",
  company: job.company,
  date: today,
  time: "14:00",
  location: "본사",
  jobId: job.id,
  process: job.process,
};
const google = { title: "기본 캘린더", date: today, time: "09:00" };

test("a company name does not imply a posting, even when only one other posting is active", () => {
  const closed = { ...job, stage: "종료", outcome: "사퇴" };
  const active = { ...job, id: "j2", title: "프론트엔드", date: undefined };
  const [linked] = schedule([closed, active, event]);
  assert.equal(linked.job, closed);
  assert.equal(linked.entry.location, "본사");
  for (const jobId of [undefined, "removed"]) {
    const [unlinked] = schedule([closed, active, { ...event, jobId }]);
    assert.equal(unlinked.job, undefined);
    assert.equal(unlinked.entry.location, "본사");
  }
});

test("closing a posting removes its deadline and reply task while preserving independent events", () => {
  const closed = { ...job, stage: "종료", outcome: "사퇴", offerDate: today };
  const rows = [closed, event];
  assert.equal(remainingCount(rows, today), 1);
  assert.deepEqual(
    agenda(rows, [], "2026-12-21").upcoming.map((i) => i.entry.id),
    [event.id],
  );
  assert.equal(waiting(closed), false);
});

test("separately saved identical deadlines retain their own source and completion", () => {
  const manual = {
    ...event,
    category: "지원 마감",
    title: job.title,
    time: job.time,
    done: true,
  };
  const { tasks, done } = agenda([manual, job], [], today);
  assert.equal(tasks.length, 2);
  assert.equal(done, 1);
  assert.ok(tasks.every((item) => item.type === "마감"));
  assert.equal(tasks.find((i) => i.source === "posting").entry, job);
  assert.equal(tasks.find((i) => i.source === "event").entry, manual);
  assert.equal(remainingCount([manual, job], today), 1);
});

test("Google and local items share ascending time order and untimed items follow timed items", () => {
  const noTime = {
    ...event,
    id: "e2",
    title: "과제",
    category: "과제",
    time: undefined,
  };
  const allDay = { ...google, title: "종일", time: "" };
  const { day, days, done, tasks, imported } = agenda(
    [job, { ...event, done: true }, noTime],
    [allDay, google],
    today,
  );
  assert.equal(day, days.get(today));
  assert.deepEqual(
    day.slice(0, 3).map((i) => i.time),
    ["09:00", "14:00", "17:00"],
  );
  assert.ok(day.slice(3).every((i) => !i.time));
  assert.equal(day.length, 5);
  assert.equal(tasks.length, 3);
  assert.equal(done, 1);
  assert.equal(imported, 2);
  const external = agenda([], [google], today);
  assert.equal(external.day.length, 1);
  assert.equal(external.tasks.length, 0);
  assert.equal(external.done, 0);
});

test("upcoming starts after the selected date, combines all sources and excludes completed items", () => {
  const future = { ...event, date: tomorrow };
  const laterGoogle = { ...google, date: tomorrow };
  const rows = [job, { ...job, id: "j2", date: tomorrow, done: true }, future];
  const { upcoming } = agenda(rows, [google, laterGoogle], today);
  assert.deepEqual(
    upcoming.map((i) => i.source),
    ["google", "event"],
  );
  assert.equal(remainingCount(rows, tomorrow), 1);
  assert.deepEqual(agenda(rows, [laterGoogle], tomorrow).upcoming, []);
});

test("an interview completion can suggest a result only for its own pending round", () => {
  const accepts = (posting, meeting = event) =>
    canRequestResult(
      schedule([posting, { ...meeting, done: true }]).find(
        (item) => item.source === "event",
      ),
    );
  assert.equal(accepts(job), true);
  assert.equal(accepts({ ...job, outcome: "일정조정중" }), true);
  for (const override of [
    { stage: "종료" },
    { stage: "내정" },
    { outcome: "통과" },
    { outcome: "탈락" },
    { outcome: "결과 대기" },
    { phase: "역량 평가" },
    { process: "4차 면접" },
  ])
    assert.equal(accepts({ ...job, ...override }), false);
  for (const override of [
    { jobId: undefined },
    { category: "과제" },
    { process: undefined },
    { process: "2차 면접" },
  ])
    assert.equal(accepts(job, { ...event, ...override }), false);
});

test("a separate reply deadline opens its original posting and never changes posting completion", () => {
  const offer = { ...job, stage: "내정", offerDate: tomorrow, done: true };
  const { upcoming } = agenda([offer], [], today);
  assert.equal(upcoming.length, 1);
  const [reply] = upcoming;
  assert.equal(reply.source, "offer");
  assert.equal(reply.date, tomorrow);
  assert.equal(reply.time, undefined);
  assert.equal(reply.entry, offer);
  assert.equal(reply.entry.date, today);
  assert.equal(checkable(reply), false);
  assert.equal(remainingCount([offer], today), 0);
  assert.equal(remainingCount([offer], tomorrow), 1);
  assert.equal(
    remainingCount([{ ...offer, offerDecision: "검토 중" }], tomorrow),
    1,
  );
  for (const offerDecision of ["승낙", "거절"]) {
    const decided = { ...offer, offerDecision };
    assert.equal(remainingCount([decided], tomorrow), 0);
    assert.equal(schedule([decided]).length, 1);
  }
  const sameDay = { ...offer, date: tomorrow, done: false };
  assert.equal(new Set(schedule([sameDay]).map((i) => i.key)).size, 2);
});

test("date labels use the current locale and include a different year", () => {
  assert.equal(dateLabel(today, today, false), "오늘");
  assert.equal(dateLabel(today, today, true), "今日");
  assert.match(dateLabel(today, today, false, true), /12월 22일/);
  assert.doesNotMatch(dateLabel(tomorrow, today, true), /2026/);
  assert.match(dateLabel("2028-02-29", today, false), /2028년 2월 29일/);
  assert.match(dateLabel("2028-02-29", today, true), /2028年2月29日/);
});
