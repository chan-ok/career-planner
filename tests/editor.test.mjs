import test from "node:test";
import assert from "node:assert/strict";
import {
  changed,
  initialDraft,
  interviewFor,
  interviewToSchedule,
  jobFields,
  maxFileSize,
  movedToFuture,
  similarDeadline,
  validLink,
  validate,
} from "../src/editor/model.ts";
import { previousStage } from "../src/stages.js";

const job = {
  kind: "job",
  id: "qa",
  company: "새봄",
  companyId: "co",
  title: "QA",
  stage: "전형 진행",
  phase: "면접",
  process: "3차 면접",
  outcome: "일정조정중",
  date: "2026-12-22",
  time: "17:00",
};

test("Interview events only reuse the explicitly linked job and round, never the job deadline", () => {
  const event = interviewFor([], job);
  assert.deepEqual(event, {
    kind: "event",
    category: "면접",
    title: "3차 면접",
    process: "3차 면접",
    company: "새봄",
    companyId: "co",
    jobId: "qa",
  });
  const saved = { ...event, date: "2026-12-30", time: "15:00", id: "s1" };
  const others = [
    { ...saved, jobId: "frontend" },
    { ...saved, process: "2차 면접" },
    { ...saved, done: true },
    { ...saved, category: "설명회" },
  ];
  assert.deepEqual(interviewFor(others, job), event);
  assert.equal(interviewFor([...others, saved], job), saved);
  assert.equal(interviewToSchedule([job], saved), job);
  for (const item of others) assert.equal(interviewToSchedule([job], item), undefined);
  assert.equal(interviewToSchedule([{ ...job, stage: "종료" }], saved), undefined);
  assert.equal(interviewToSchedule([{ ...job, outcome: "결과 대기" }], saved), undefined);
});

test("A matching deadline is suggested only for new deadline events; separate jobs and dates stay separate", () => {
  const draft = {
    kind: "event",
    category: "지원 마감",
    title: "QA",
    date: job.date,
    time: job.time,
    company: "새 봄",
  };
  assert.equal(similarDeadline([job], draft), job);
  const other = { ...job, id: "other", title: "개발" };
  assert.equal(similarDeadline([other, job], draft), job);
  assert.equal(similarDeadline([other, job], { ...draft, title: "회사 지원 마감" }), undefined);
  for (const change of [
    { jobId: "frontend" },
    { date: "2026-12-23" },
    { time: "18:00" },
    { company: "별빛" },
    { id: "existing" },
    { category: "과제" },
  ])
    assert.equal(similarDeadline([job], { ...draft, ...change }), undefined);
  assert.equal(similarDeadline([{ ...job, stage: "종료" }], draft), undefined);
});

test("Only a changed future date or time on a completed schedule asks to reopen", () => {
  const done = { ...job, done: true };
  const now = new Date(2026, 11, 22, 15);
  assert.equal(movedToFuture(done, { ...done, note: "수정" }, now), false);
  assert.equal(movedToFuture(done, { ...done, date: "2026-12-21" }, now), false);
  assert.equal(movedToFuture(job, { ...job, date: "2026-12-24" }, now), false);
  assert.equal(movedToFuture(done, { ...done, time: "18:00" }, now), true);
  assert.equal(movedToFuture(done, { ...done, date: "2026-12-24" }, now), true);
});

test("Stage-specific fields reset on a transition and survive a closed posting snapshot", () => {
  const offer = {
    ...job,
    ...jobFields({ stage: "내정", offerDecision: "검토 중", offerDate: "2027-01-03" }),
  };
  assert.equal(offer.process, undefined);
  assert.equal(offer.outcome, undefined);
  assert.equal(offer.date, job.date);
  assert.equal(offer.offerDate, "2027-01-03");
  const closed = jobFields({ stage: "종료", outcome: "사퇴" });
  assert.equal(closed.offerDate, undefined);
  assert.deepEqual(previousStage(offer, closed), jobFields(offer));
  assert.deepEqual(previousStage(job, closed), jobFields(job));
  assert.equal(previousStage(undefined, closed), undefined);
});

test("Clean close differs from unsaved typing and reverting a field clears the warning", () => {
  const initial = initialDraft({ kind: "profile", title: "" });
  assert.equal(changed(initial, { ...initial, note: "" }), false);
  assert.equal(changed(initial, { ...initial, note: "준비" }), true);
  assert.equal(changed(initial, { ...initial, category: "경험" }), true);
  assert.equal(changed(job, { ...job, companyId: undefined }), true);
  const prepared = { ...job, checks: ["a.one", "a.two"] };
  assert.equal(changed(prepared, { ...prepared, checks: ["a.two", "a.one"] }), false);
  assert.equal(changed(prepared, { ...prepared, checks: ["a.one"] }), true);
  assert.equal(changed(job, { ...job, checks: ["a.one"] }), true);
  assert.equal(changed(job, { ...job, checks: undefined }), false);
});

test("Editor rejects unsafe links, undated events and invalid file sizes with localized field errors", () => {
  const ja = (_ko, text) => text;
  assert.ok(validLink("https://example.org/posting"));
  assert.ok(!validLink("javascript:alert(1)"));
  assert.ok(!validLink("mailto:test@example.org"));
  const event = { kind: "event", title: "    ", url: "ftp://example.org", time: "09:00" };
  const errors = validate(event, undefined, ja);
  assert.ok(errors.title && errors.url && errors.time && errors.date);
  assert.match(errors.date, /日付/);
  const resource = { kind: "resource", title: "원본" };
  assert.ok(validate(resource, { size: 0 }, ja).file);
  assert.ok(validate(resource, { size: maxFileSize + 1 }, ja).file);
  assert.deepEqual(validate(resource, { size: maxFileSize }, ja), {});
  assert.ok(validate({ ...resource, note: "a".repeat(45000) }, undefined, ja).note);
});

test("editor and worker agree on dates, time and link formats", () => {
  const t = ko => ko;
  assert.ok(validate({ ...job, date: "2027-02-29" }, undefined, t).date);
  assert.ok(validate({ ...job, time: "25:15" }, undefined, t).time);
  assert.ok(!validLink("https:example.org"));
  assert.ok(!validLink("https://user:pass@example.org"));
  assert.ok(validLink(" https://例え.jp/採用?q=a&b=c "));
});
