import test from "node:test";
import assert from "node:assert/strict";
import { applyGroup, mergeDraft, reconcile } from "../src/recordMerge.ts";

const job = {
  id: "one",
  rev: 1,
  kind: "job",
  title: "QA",
  stage: "전형 진행",
  phase: "면접",
  process: "3차 면접",
  outcome: "예정",
  note: "original",
};
test("independent changes survive concurrent saves even if one field was cleared", () => {
  const latest = { ...job, title: "Mobile QA", rev: 2, done: true };
  const result = mergeDraft(job, { ...job, note: "" }, latest);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.merged, { ...latest, note: "" });
});
test("conflicting transitions are reviewed as a unit without overwriting the new revision", () => {
  const latest = { ...job, rev: 2, process: "4차 면접", note: "received" };
  const mine = { ...job, stage: "종료", phase: undefined, process: undefined, outcome: "사퇴" };
  const { merged, conflicts } = mergeDraft(job, mine, latest);
  assert.equal(conflicts.length, 1);
  assert.deepEqual(merged, latest);
  applyGroup(merged, mine, conflicts[0]);
  assert.deepEqual(merged, { ...mine, rev: 2, note: "received" });
});
test("an interview round cannot silently follow a different job or a changed event type", () => {
  const event = {
    kind: "event", title: "Interview", category: "면접", company: "A",
    jobId: "first", process: "2차 면접", rev: 1,
  };
  const mine = { ...event, process: "3차 면접", location: "online" };
  for (const edit of [{ jobId: "second" }, { category: "과제", process: undefined }]) {
    const latest = { ...event, ...edit, rev: 2, note: "updated" };
    const { merged, conflicts } = mergeDraft(event, mine, latest);
    assert.equal(conflicts.length, 1);
    assert.deepEqual(merged, { ...latest, location: "online" });
    applyGroup(merged, mine, conflicts[0]);
    assert.deepEqual(merged, { ...mine, rev: 2, note: "updated" });
  }
});
test("refresh preserves position, rejects stale versions and removes deleted rows", () => {
  const second = { ...job, id: "two" };
  const newer = { ...job, rev: 2 };
  const added = { ...job, id: "three" };
  assert.deepEqual(reconcile([newer, second], [second, job, added], true), [added, newer, second]);
  assert.deepEqual(reconcile([newer, second], [job], true), [newer]);
});
