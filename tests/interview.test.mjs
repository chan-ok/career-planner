import test from "node:test";
import assert from "node:assert/strict";
import { Response } from "miniflare";
import { setup } from "./harness.mjs";
import { closingSeconds, interviewStep, lengths, maxTurns } from "../src/interview/plan.js";

const input = { consent: true, language: "ja", locale: "ko", role: "디자이너", turns: [] };
const answers = (count) =>
  Array.from({ length: count }, (_, i) => ({ question: `Q${i + 1}`, answer: `answer-${i + 1}.` }));

// A provider that records what the Worker sends and answers with fixed text.
async function room(t) {
  const sent = [];
  const app = await setup(t, true, "unit", async (req) => {
    const body = await req.json();
    sent.push(body);
    const result =
      body.text.format.name === "review" ? { feedback: "회고", reply: "" } : { question: "次の質問は？" };
    return Response.json({
      status: "completed",
      output: [
        { type: "message", content: [{ type: "output_text", text: JSON.stringify(result) }] },
      ],
    });
  });
  await app.login();
  return { ...app, sent };
}

test("the short practice keeps its five questions and interviewers", () => {
  const steps = [0, 1, 2, 3, 4].map((count) => interviewStep(0, 9999, count));
  assert.deepEqual(
    steps.map((step) => step.topic),
    ["introduction", "teamwork", "skills", "followup", "closing"],
  );
  assert.deepEqual(
    steps.map((step) => step.speaker),
    [0, 1, 2, 2, 0],
  );
  assert.deepEqual(
    steps.map((step) => step.last),
    [false, false, false, false, true],
  );
});

test("a timed interview moves through its topics and closes on time", () => {
  assert.deepEqual(lengths, [0, 30, 60, 90]);
  assert.deepEqual([30, 60, 90].map(closingSeconds), [120, 240, 300]);
  const topic = (minutes, elapsed, count = 5) => interviewStep(minutes, elapsed, count).topic;
  for (const minutes of [30, 60, 90]) {
    const total = minutes * 60;
    assert.equal(topic(minutes, 0, 0), "introduction");
    assert.equal(topic(minutes, 30, 1), "experience");
    assert.equal(topic(minutes, total * 0.3), "skills");
    assert.equal(topic(minutes, total * 0.7), "teamwork");
    assert.equal(topic(minutes, total - closingSeconds(minutes) - 1), "teamwork");
    assert.deepEqual(interviewStep(minutes, total - closingSeconds(minutes), 9), {
      topic: "closing",
      speaker: 0,
      last: true,
    });
    assert.equal(topic(minutes, total * 3), "closing");
  }
  // Even very short answers end with the candidate's own question.
  assert.equal(interviewStep(90, 60, maxTurns - 2).last, false);
  assert.equal(interviewStep(90, 60, maxTurns - 1).last, true);
});

test("every interviewer takes part in a timed interview", () => {
  const speakers = new Set();
  for (let count = 0; count < 12; count++)
    speakers.add(interviewStep(60, count * 300, count).speaker);
  assert.deepEqual([...speakers].sort(), [0, 1, 2]);
});

test("a timed question follows the clock and leaves old answers out of the request", async (t) => {
  const { send, sent } = await room(t);
  const ask = (minutes, elapsed, turns) =>
    send("panel/question", "POST", { ...input, minutes, elapsed, turns });
  const res = await ask(60, 1500, answers(9));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { question: "次の質問は？" });
  const [{ input: history, instructions }] = sent;
  assert.match(instructions, /60-minute interview.*35 minutes left/s);
  assert.match(instructions, /domain expertise/);
  assert.match(history, /Q1"/);
  assert.doesNotMatch(history, /answer-3\./);
  assert.match(history, /answer-4\./);
  assert.match(history, /answer-9\./);
  await ask(60, 3500, answers(9));
  assert.match(sent[1].instructions, /invite the candidate to ask one question/);
  await ask(30, 0, []);
  assert.match(sent[2].instructions, /short introduction/);
});

test("the short practice still sends every answer and no time limit", async (t) => {
  const { send, sent } = await room(t);
  assert.equal(
    (await send("panel/question", "POST", { ...input, turns: answers(4) })).status,
    200,
  );
  assert.match(sent[0].input, /answer-1\./);
  assert.doesNotMatch(sent[0].instructions, /minutes left/);
});

test("interview length and the number of answers are limited", async (t) => {
  const { send, sent } = await room(t);
  const status = async (action, change) =>
    (await send("panel/" + action, "POST", { ...input, ...change })).status;
  for (const change of [
    { minutes: 45, elapsed: 0 },
    { minutes: "60", elapsed: 0 },
    { minutes: 60 },
    { minutes: 60, elapsed: -1 },
    { minutes: 60, elapsed: 1.5 },
    { minutes: 60, elapsed: 0, turns: answers(maxTurns) },
  ])
    assert.equal(await status("question", change), 400, JSON.stringify(change).slice(0, 60));
  assert.equal(await status("review", { minutes: 60, elapsed: 0, turns: answers(maxTurns + 1) }), 400);
  assert.equal(sent.length, 0);
  assert.equal(
    await status("question", { minutes: 60, elapsed: 0, turns: answers(maxTurns - 1) }),
    200,
  );
  assert.equal(await status("review", { minutes: 90, elapsed: 5400, turns: answers(maxTurns) }), 200);
  assert.match(sent.at(-1).input, /answer-1\./);
  assert.match(sent.at(-1).input, /answer-60\./);
});

test("the longest interview fits into the review request", async (t) => {
  const { send, sent } = await room(t);
  const turns = Array.from({ length: maxTurns }, () => ({
    question: "問".repeat(480),
    answer: "답".repeat(2500),
  }));
  const res = await send("panel/review", "POST", { ...input, minutes: 90, elapsed: 5400, turns });
  assert.equal(res.status, 200);
  assert.equal(sent.length, 1);
});

test("a long transcript is saved in full, other records keep their limit", async (t) => {
  const { send, login } = await setup(t);
  await login();
  const answer = "답".repeat(190000);
  const res = await send("records", "POST", { kind: "interview", title: "90분 면접", answer });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).answer.length, answer.length);
  for (const row of [
    { kind: "interview", title: "너무 긴 면접", answer: "답".repeat(200001) },
    { kind: "profile", title: "긴 분석", answer: "답".repeat(45001) },
  ])
    assert.equal((await send("records", "POST", row)).status, 400, row.title);
});
