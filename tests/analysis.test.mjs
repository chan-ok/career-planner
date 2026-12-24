import test from "node:test";
import assert from "node:assert/strict";
import { Response } from "miniflare";
import { setup } from "./harness.mjs";

const ask = { consent: true, locale: "ko", language: "ja" };
const point = (n) => ({ point: `항목 ${n}`, basis: `근거 ${n}` });
const question = (n) => ({ question: `質問${n}？`, purpose: `이유 ${n}` });
const list = (count, make) => Array.from({ length: count }, (_, i) => make(i + 1));
const report = {
  expectations: list(2, (n) => ({ ...point(n), certainty: n === 1 ? "confirmed" : "inferred" })),
  contributions: list(1, point),
  careerAlignment: [],
  expectedQuestions: list(2, question),
  reverseQuestions: list(1, question),
};
const completed = (value) =>
  Response.json({
    status: "completed",
    output: [
      { type: "reasoning" },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(value) }] },
    ],
  });

// `reply` decides how the provider answers the latest request.
async function room(t, { key = "unit", reply = () => completed(report) } = {}) {
  const sent = [];
  const provider = { reply };
  const app = await setup(t, true, key, async (req) => {
    const body = await req.json();
    sent.push({ url: req.url, key: req.headers.get("authorization"), body, input: JSON.parse(body.input) });
    return provider.reply(sent.length);
  });
  await app.login();
  const add = async (row) => (await app.send("records", "POST", row)).json();
  const edit = async (row, changes) =>
    (await app.send("records/" + row.id, "PUT", { ...row, ...changes })).json();
  const company = await add({
    kind: "company",
    title: "새봄",
    category: "SaaS",
    contact: "담당자 private@example.org",
    note: "조사 메모",
  });
  const job = await add({
    kind: "job",
    title: "프런트엔드",
    company: "새봄",
    companyId: company.id,
    stage: "전형 진행",
    phase: "면접",
    process: "1차 면접",
    outcome: "예정",
    requirements: "React 3년",
    salary: "비공개 희망 연봉",
    note: "공고 메모",
  });
  const path = "analysis/" + job.id;
  const load = async () => (await app.send(path)).json();
  return { ...app, sent, provider, add, edit, company, job, path, load };
}

test("an analysis asks for a session, consent, languages, a real posting and a key before any charge", async (t) => {
  const { send, sent, job, company, path } = await room(t);
  const post = (body, to = path) => send(to, "POST", body);
  assert.equal((await send(path, "POST", ask, { cookie: "" })).status, 401);
  assert.equal((await send(path, "POST", ask, { origin: "https://example.org" })).status, 403);
  for (const change of [{ consent: "yes" }, { locale: "en" }, { language: undefined }, { language: "__proto__" }])
    assert.equal((await post({ ...ask, ...change })).status, 400);
  assert.equal((await post({ ...ask, extra: "x".repeat(2000) })).status, 400);
  assert.equal((await post(ask, "analysis/" + company.id)).status, 404);
  assert.equal((await post(ask, "analysis/" + crypto.randomUUID())).status, 404);
  assert.equal((await send("analysis/" + crypto.randomUUID())).status, 404);
  assert.equal((await send(path, "DELETE")).status, 404);
  assert.deepEqual(await (await send(path)).json(), { result: null });
  assert.deepEqual(sent, []);
  const other = await room(t, { key: "" });
  const refused = await other.send(other.path, "POST", ask);
  assert.equal(refused.status, 503);
  assert.equal((await refused.json()).code, "unconfigured");
  assert.equal((await other.send("analysis/" + job.id)).status, 404);
});

test("only the posting, its company and the self-analysis are sent", async (t) => {
  const { send, sent, add, path } = await room(t);
  await add({ kind: "profile", title: "강점", category: "강점", note: "성능 개선 경험" });
  await add({ kind: "profile", title: "빈 기록", category: "기타" });
  await add({ kind: "job", title: "다른 공고", stage: "검토중", note: "다른 공고 메모" });
  await add({ kind: "company", title: "다른 기업", note: "다른 기업 메모" });
  await add({ kind: "interview", title: "지난 면접", answer: "지난 답변" });
  await add({ kind: "resource", title: "이력서 파일", note: "자료 메모" });
  assert.equal((await send(path, "POST", ask)).status, 200);
  assert.equal(sent.length, 1);
  const [{ url, key, body, input }] = sent;
  assert.equal(url, "https://api.openai.com/v1/responses");
  assert.equal(key, "Bearer unit");
  assert.equal(body.store, false);
  assert.equal(body.text.format.strict, true);
  assert.match(body.instructions, /Japanese/);
  assert.match(body.instructions, /Korean/);
  assert.deepEqual(input, {
    job: {
      title: "프런트엔드",
      status: "전형 진행 · 면접 · 1차 면접 · 예정",
      requirements: "React 3년",
      note: "공고 메모",
    },
    company: { name: "새봄", industry: "SaaS", note: "조사 메모" },
    selfAnalysis: [{ category: "강점", title: "강점", note: "성능 개선 경험" }],
  });
});

test("long notes are shortened before they are sent", async (t) => {
  const { send, sent, add, edit, job, company, path } = await room(t);
  await edit(job, { note: "가".repeat(20000), requirements: "나".repeat(20000) });
  await edit(company, { note: "다".repeat(20000) });
  for (let i = 0; i < 4; i++) await add({ kind: "profile", title: "기록 " + i, note: "라".repeat(5000) });
  assert.equal((await send(path, "POST", ask)).status, 200);
  const { input } = sent[0];
  assert.equal(input.job.note.length, 8000);
  assert.equal(input.job.requirements.length, 8000);
  assert.equal(input.company.note.length, 8000);
  assert.ok(input.selfAnalysis.length >= 2);
  assert.ok(input.selfAnalysis.reduce((sum, row) => sum + row.note.length, 0) <= 12000);
});

test("the cleaned result is stored once and opens again without a key or another request", async (t) => {
  const messy = {
    expectations: [
      { point: "  요구  ", basis: "근거", certainty: "confirmed" },
      { point: "", basis: "빈 항목", certainty: "confirmed" },
      ...list(6, (n) => ({ ...point(n), certainty: "unsure" })),
    ],
    contributions: [...list(6, point), "bad"],
    careerAlignment: [{ point: "가".repeat(900), basis: "나".repeat(900) }],
    expectedQuestions: list(9, question),
    reverseQuestions: list(9, question),
    extra: "ignored",
  };
  const { send, sent, path, load } = await room(t, { reply: () => completed(messy) });
  const started = Date.now();
  const { result } = await (await send(path, "POST", ask)).json();
  assert.equal(result.stale, false);
  assert.equal(result.language, "ja");
  assert.ok(result.generated >= started && result.generated <= Date.now());
  assert.deepEqual(Object.keys(result.report), Object.keys(report));
  assert.deepEqual(result.report.expectations[0], { point: "요구", basis: "근거", certainty: "confirmed" });
  assert.equal(result.report.expectations[1].certainty, "inferred");
  assert.deepEqual(
    Object.values(result.report).map((items) => items.length),
    [4, 4, 1, 5, 5],
  );
  assert.equal(result.report.careerAlignment[0].point.length, 220);
  assert.equal(result.report.careerAlignment[0].basis.length, 480);
  assert.deepEqual(await load(), { result });
  assert.equal(sent.length, 1);
});

test("a later change to the posting, company or self-analysis marks the result as outdated", async (t) => {
  const { send, add, edit, job, company, path, load } = await room(t);
  const stale = async () => (await load()).result.stale;
  const own = await add({ kind: "profile", title: "강점", note: "경험" });
  await add({ kind: "profile", title: "가치관", note: "협업" });
  await send(path, "POST", ask);
  assert.equal(await stale(), false);
  // Saving the same text again, checking a preparation item or editing an
  // unrelated record leaves the result valid.
  const same = await edit(own, {});
  const checked = await edit(job, { checks: ["interview-first.axes"], salary: "변경" });
  await add({ kind: "event", title: "설명회", date: "2026-12-22" });
  assert.equal(await stale(), false);
  await edit(same, { note: "다른 경험" });
  assert.equal(await stale(), true);
  await send(path, "POST", ask);
  assert.equal(await stale(), false);
  await edit(company, { note: "새 조사" });
  assert.equal(await stale(), true);
  await send(path, "POST", ask);
  await edit(checked, { requirements: "React 5년" });
  assert.equal(await stale(), true);
});

test("a failed request names its cause and keeps the previous result", async (t) => {
  const { send, provider, path, load } = await room(t);
  await send(path, "POST", ask);
  const before = await load();
  const text = (value) => ({ type: "message", content: [{ type: "output_text", text: value }] });
  for (const [reply, status, code] of [
    [() => new Response("private detail", { status: 429 }), 429, "limit"],
    [() => new Response("private detail", { status: 401 }), 502, "credentials"],
    [() => new Response("private detail", { status: 500 }), 502, "provider"],
    [() => Response.json({ status: "incomplete", output: [] }), 502, "provider"],
    [() => Response.json({ status: "completed", output: [text("not json")] }), 502, "provider"],
    [() => completed({ ...report, expectedQuestions: [] }), 502, "provider"],
    [() => completed(null), 502, "provider"],
  ]) {
    provider.reply = reply;
    const res = await send(path, "POST", ask);
    assert.equal(res.status, status);
    assert.deepEqual(await res.json(), { code });
  }
  assert.deepEqual(await load(), before);
});

test("the newest request wins and a deleted posting keeps no result", async (t) => {
  const waiting = [];
  const { send, sent, provider, job, path, load, mf } = await room(t);
  provider.reply = () => new Promise((resolve) => waiting.push(resolve));
  const until = async (count) => {
    for (let i = 0; sent.length < count; i++) {
      assert.ok(i < 1000, "the provider was not called");
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
  };
  const named = (title) => completed({ ...report, contributions: [{ point: title, basis: "근거" }] });
  const first = send(path, "POST", ask);
  await until(1);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = send(path, "POST", ask);
  await until(2);
  waiting[1](named("나중 요청"));
  await second;
  waiting[0](named("먼저 보낸 요청"));
  const late = await (await first).json();
  assert.equal(late.result.report.contributions[0].point, "나중 요청");
  assert.equal((await load()).result.report.contributions[0].point, "나중 요청");
  const third = send(path, "POST", ask);
  await until(3);
  assert.equal((await send(`records/${job.id}?rev=1`, "DELETE")).status, 200);
  waiting[2](named("삭제 뒤"));
  assert.equal((await third).status, 404);
  assert.equal((await send(path)).status, 404);
  const db = await mf.getD1Database("DB");
  assert.equal((await db.prepare("SELECT count(*) AS n FROM analyses").first()).n, 0);
});
