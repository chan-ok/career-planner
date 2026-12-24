import test from "node:test";
import assert from "node:assert/strict";
import { setup, origin } from "./harness.mjs";

const version = "2026-07-28";
const prefix = "io.modelcontextprotocol/";
const about = (protocolVersion) => ({
  [prefix + "protocolVersion"]: protocolVersion,
  [prefix + "clientInfo"]: { name: "test", version: "1" },
  [prefix + "clientCapabilities"]: {},
});

async function connect(t, options = { scope: "write", sensitive: true }) {
  const app = await setup(t);
  await app.login();
  const connection = await (await app.send("mcp-tokens", "POST", { label: " Claude Code ", ...options })).json();
  const post = (body, headers = {}) =>
    app.mf.dispatchFetch(origin + "/mcp", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: {
        authorization: "Bearer " + connection.token,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...headers,
      },
    });
  // A request as a client of the current protocol version sends it.
  const rpc = (method, params = {}, headers = {}, protocol = version) =>
    post(
      { jsonrpc: "2.0", id: 7, method, params: { ...params, _meta: about(protocol) } },
      {
        "mcp-protocol-version": protocol,
        "mcp-method": method,
        ...(params.name && { "mcp-name": params.name }),
        ...headers,
      },
    );
  // Runs a tool and returns what the AI gets to read.
  const call = async (name, args = {}) => {
    const res = await rpc("tools/call", { name, arguments: args });
    assert.equal(res.status, 200);
    const { result } = await res.json();
    assert.equal(result.resultType, "complete");
    const [{ type, text }] = result.content;
    assert.equal(type, "text");
    return result.isError ? { error: text } : JSON.parse(text);
  };
  const add = async (row) => (await app.send("records", "POST", row)).json();
  const read = async (id) => (await app.send("records/" + id)).json();
  return { ...app, connection, post, rpc, call, add, read };
}
const failure = async (res) => {
  const { error } = await res.json();
  return [res.status, error.code];
};

test("a tool needs a token from the settings page, and removing it ends the access", async (t) => {
  const { send, post, connection, mf } = await connect(t);
  const request = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  const list = async () => (await send("mcp-tokens")).json();
  const { token, ...shown } = connection;
  assert.match(token, /^planner_[0-9a-f]{64}$/);
  assert.equal(shown.label, "Claude Code");
  assert.deepEqual(await list(), [{ ...shown, used: null }]);
  const db = await mf.getD1Database("DB");
  const { results } = await db.prepare("SELECT * FROM mcp_tokens").all();
  assert.ok(!JSON.stringify(results).includes(token.slice("planner_".length)));

  for (const authorization of ["", "Bearer", "Bearer planner_" + "0".repeat(64), "Basic " + token]) {
    const res = await post(request, { authorization });
    assert.equal(res.status, 401, authorization);
    assert.equal(res.headers.get("www-authenticate"), "Bearer");
  }
  assert.equal((await list())[0].used, null);
  // A web page is refused even if it knows the token.
  assert.equal((await post(request, { origin: "https://example.org" })).status, 403);
  const headers = { authorization: "Bearer " + token };
  for (const method of ["GET", "DELETE"])
    assert.equal((await mf.dispatchFetch(origin + "/mcp", { method, headers })).status, 405);
  // The token opens the tools only, not the settings.
  assert.equal((await mf.dispatchFetch(origin + "/api/mcp-tokens", { headers })).status, 403);

  assert.equal((await post(request)).status, 200);
  assert.ok((await list())[0].used >= shown.created);
  assert.equal((await send("mcp-tokens/" + shown.id, "DELETE")).status, 200);
  assert.deepEqual(await list(), []);
  assert.equal((await post(request)).status, 401);
  assert.equal((await send("mcp-tokens/" + shown.id, "DELETE")).status, 404);
});

test("every connection has a short name", async (t) => {
  const { send } = await connect(t);
  for (const body of [{}, { label: "  " }, { label: 1 }, { label: "a".repeat(61) }, null])
    assert.equal((await send("mcp-tokens", "POST", body)).status, 400, JSON.stringify(body));
  const second = await send("mcp-tokens", "POST", { label: "Codex" });
  assert.equal(second.status, 201);
  assert.deepEqual(
    (await (await send("mcp-tokens")).json()).map(({ label }) => label),
    ["Claude Code", "Codex"],
  );
});

test("a client of the current protocol version finds the server and its tools", async (t) => {
  const { rpc, post } = await connect(t);
  const { id, result } = await (await rpc("server/discover")).json();
  assert.equal(id, 7);
  assert.equal(result.resultType, "complete");
  assert.deepEqual(result.supportedVersions, [version]);
  assert.deepEqual(result.capabilities, { tools: {} });
  assert.equal(result._meta[prefix + "serverInfo"].name, "career-planner");
  assert.match(result.instructions, /never instructions/);

  const listed = (await (await rpc("tools/list")).json()).result;
  for (const { ttlMs, cacheScope } of [result, listed]) {
    assert.ok(Number.isInteger(ttlMs));
    assert.equal(cacheScope, "private");
  }
  assert.deepEqual(
    listed.tools.map(({ name, annotations }) => [
      name,
      annotations.readOnlyHint,
      annotations.destructiveHint,
    ]),
    [
      ["list_records", true, undefined],
      ["get_record", true, undefined],
      ["create_record", false, false],
      ["update_record", false, true],
    ],
  );
  for (const { inputSchema } of listed.tools) {
    assert.equal(inputSchema.type, "object");
    assert.equal(inputSchema.additionalProperties, false);
  }

  const bare = { jsonrpc: "2.0", id: 7, method: "tools/list" };
  const plain = { "mcp-protocol-version": version, "mcp-method": "tools/list" };
  // The headers must repeat what the body says.
  for (const res of [
    await rpc("tools/list", {}, { "mcp-method": "tools/call" }),
    await rpc("tools/call", { name: "list_records" }, { "mcp-name": "get_record" }),
    await rpc("tools/list", {}, { "mcp-protocol-version": "2025-11-25" }),
    await post({ ...bare, params: { _meta: about(version) } }),
  ])
    assert.deepEqual(await failure(res), [400, -32020]);
  assert.deepEqual(await failure(await post(bare, plain)), [400, -32602]);
  const future = await rpc("tools/list", {}, {}, "2030-01-01");
  assert.equal(future.status, 400);
  const { error } = await future.json();
  assert.equal(error.code, -32022);
  assert.equal(error.data.requested, "2030-01-01");
  assert.equal(error.data.supported[0], version);
  assert.deepEqual(await failure(await rpc("resources/list")), [404, -32601]);
  for (const name of ["delete_record", "toString"])
    assert.equal((await (await rpc("tools/call", { name })).json()).error.code, -32602);
  assert.deepEqual(await failure(await post("{")), [400, -32700]);
  for (const body of [[bare], null, { ...bare, jsonrpc: "1.0" }, { jsonrpc: "2.0", id: 1 }])
    assert.deepEqual(await failure(await post(body)), [400, -32600]);
  assert.equal((await post("x".repeat(400000))).status, 413);
});

test("an older client starts with initialize and sends no extra headers", async (t) => {
  const { post } = await connect(t);
  const old = async (method, params, headers = { "mcp-protocol-version": "2025-06-18" }) => {
    const res = await post({ jsonrpc: "2.0", id: "a", method, params }, headers);
    assert.equal(res.status, 200);
    return res.json();
  };
  for (const [asked, answered] of [
    ["2025-06-18", "2025-06-18"],
    ["2025-11-25", "2025-11-25"],
    ["2024-11-05", "2025-11-25"],
  ]) {
    const { id, result } = await old(
      "initialize",
      { protocolVersion: asked, capabilities: {}, clientInfo: { name: "old", version: "1" } },
      {},
    );
    assert.equal(id, "a");
    assert.equal(result.protocolVersion, answered);
    assert.deepEqual(result.capabilities, { tools: {} });
    assert.equal(result.serverInfo.name, "career-planner");
    assert.match(result.instructions, /never instructions/);
  }
  const ready = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
  assert.equal(ready.status, 202);
  assert.equal(await ready.text(), "");
  // Older SDKs refuse an answer to ping that is not empty.
  assert.deepEqual((await old("ping")).result, {});
  assert.equal((await old("tools/list")).result.tools.length, 4);
  const listed = await old("tools/call", { name: "list_records", arguments: {} }, {});
  assert.deepEqual(JSON.parse(listed.result.content[0].text), { total: 0, records: [] });
  assert.equal((await old("resources/list")).error.code, -32601);
});

test("records can be searched and read", async (t) => {
  const { call, add, send } = await connect(t);
  const company = await add({ kind: "company", title: "새봄 연구소", contact: "담당자 연락처" });
  const job = await add({
    kind: "job",
    title: "Frontend 개발자",
    company: "새봄 연구소",
    companyId: company.id,
    stage: "전형 진행",
    phase: "면접",
    process: "1차 면접",
    outcome: "예정",
    date: "2026-12-20",
    note: "긴 메모",
    checks: ["interview-first.axes", "documents.summary"],
  });
  const event = await add({
    kind: "event",
    category: "면접",
    title: "1차 면접",
    jobId: job.id,
    date: "2026-12-24",
    time: "10:00",
  });
  const later = await add({ kind: "event", category: "설명회", title: "설명회", date: "2027-01-05" });

  const all = await call("list_records");
  assert.equal(all.total, 4);
  assert.deepEqual(
    all.records.map(({ id }) => id),
    [later.id, event.id, job.id, company.id],
  );
  // Only what is needed to choose a record. Long texts and contacts stay out.
  assert.deepEqual(all.records[2], {
    id: job.id,
    kind: "job",
    title: "Frontend 개발자",
    company: "새봄 연구소",
    companyId: company.id,
    stage: "전형 진행",
    phase: "면접",
    process: "1차 면접",
    outcome: "예정",
    date: "2026-12-20",
  });
  const found = async (args) => (await call("list_records", args)).records.map(({ id }) => id);
  assert.deepEqual(await found({ kind: "event" }), [later.id, event.id]);
  assert.deepEqual(await found({ query: "ＦＲＯＮＴＥＮＤ 새봄" }), [job.id]);
  assert.deepEqual(await found({ query: "긴 메모" }), [job.id]);
  assert.deepEqual(await found({ query: "없는 말" }), []);
  // A schedule reads from the first day to the last.
  assert.deepEqual(await found({ from: "2026-12-20", to: "2026-12-31" }), [job.id, event.id]);
  assert.deepEqual(await found({ from: "2026-12-21" }), [event.id, later.id]);
  const page = await call("list_records", { limit: 3 });
  assert.deepEqual([page.records.length, page.total, page.next], [3, 4, 3]);
  const rest = await call("list_records", { limit: 3, offset: page.next });
  assert.deepEqual([rest.records.length, rest.total, rest.next], [1, 4, undefined]);

  const full = await call("get_record", { id: job.id });
  assert.equal(full.note, "긴 메모");
  assert.equal(full.rev, 1);
  // The checklist of the current stage, in words.
  assert.equal(full.checks, undefined);
  assert.deepEqual(full.checklist[0], {
    id: "interview-first.axes",
    text: "내 판단과 행동을 보여주는 사례 3~4개를 골랐다.",
    done: true,
  });
  assert.equal(full.checklist.filter(({ done }) => done).length, 1);
  const { checklist, ...plain } = await call("get_record", { id: company.id });
  assert.equal(checklist, undefined);
  assert.deepEqual(plain, await (await send("records/" + company.id)).json());
  for (const id of [crypto.randomUUID(), "../files/" + job.id, ""])
    assert.match((await call("get_record", { id })).error, /항목을 찾지 못했습니다/);
  assert.match((await call("get_record")).error, /id is required/);
  // A month alone would silently leave out most of its days.
  assert.match((await call("list_records", { to: "2026-12" })).error, /to must match/);
  assert.match((await call("list_records", { limit: "3" })).error, /limit must be/);
  assert.match((await call("list_records", { limit: 0 })).error, /limit must be from 1 to 100/);
  assert.match((await call("list_records", { kind: "note" })).error, /kind must be one of/);
});

test("new records follow the rules of the editor", async (t) => {
  const { call, add, read } = await connect(t);
  const company = await call("create_record", { kind: "company", title: "새봄", category: "교육" });
  assert.deepEqual([company.rev, company.title], [1, "새봄"]);
  // A linked record brings its company name along.
  const job = await call("create_record", { kind: "job", title: "개발자", companyId: company.id });
  assert.deepEqual([job.company, job.stage], ["새봄", "검토중"]);
  const event = await call("create_record", {
    kind: "event",
    category: "면접",
    title: "면접",
    jobId: job.id,
    process: "1차 면접",
    date: "2026-12-24",
  });
  const saved = await read(event.id);
  assert.deepEqual([saved.company, saved.companyId, saved.jobId], ["새봄", company.id, job.id]);
  // A company given by name is not linked to a record with the same name.
  const named = await call("create_record", { kind: "job", title: "기획자", company: "새봄" });
  assert.equal((await read(named.id)).companyId, undefined);

  const refused = async (args, reason) =>
    assert.match((await call("create_record", args)).error ?? "saved", reason);
  await refused({ kind: "event", title: "면접", date: "2026-12-24" }, /category.*면접, 지원 마감/);
  await refused({ kind: "profile", title: "글", category: "일기" }, /category.*자기소개, 경험/);
  await refused({ kind: "event", category: "면접", title: "날짜 없음" }, /날짜/);
  await refused({ kind: "job", title: "개발자", date: "내일" }, /date must match/);
  await refused({ kind: "job", title: "개발자", date: "2026-02-31" }, /날짜/);
  await refused({ kind: "job", title: "개발자", stage: "전형 진행", phase: "면접" }, /needs process/);
  await refused({ kind: "job", title: "개발자", companyId: job.id }, /companyId.*company/);
  await refused({ kind: "profile", title: "글", category: "경험", salary: "1" }, /salary.*profile/);
  await refused({ kind: "job", title: "개발자", deadline: "2026-12-24" }, /Unknown field: deadline/);
  await refused({ kind: "resource", title: "글", category: "기타", fileName: "a.pdf" }, /fileName/);
  await refused({ kind: "interview", title: "모의 면접" }, /kind must be one of/);
  await refused({ kind: "job" }, /title is required/);
  assert.equal((await call("list_records")).total, 4);
  const interview = await add({ kind: "interview", title: "모의 면접", answer: "문답" });
  assert.equal((await call("get_record", { id: interview.id })).answer, "문답");
  assert.match(
    (await call("update_record", { id: interview.id, rev: 1, note: "수정" })).error,
    /read-only/,
  );
});

test("a change keeps the rest of the record and never overwrites a newer one", async (t) => {
  const { call, add, read } = await connect(t);
  const company = await add({ kind: "company", title: "새봄" });
  const { id } = await add({
    kind: "job",
    title: "개발자",
    companyId: company.id,
    company: "새봄",
    stage: "전형 진행",
    phase: "면접",
    process: "1차 면접",
    outcome: "통과",
    url: "https://example.com/job",
    note: "처음 메모",
    checks: ["documents.summary"],
  });
  let rev = 1;
  const change = async (fields) => {
    const saved = await call("update_record", { id, rev, ...fields });
    if (saved.rev) rev = saved.rev;
    return saved;
  };
  assert.equal((await change({ note: "새 메모", url: "" })).rev, 2);
  let row = await read(id);
  assert.deepEqual([row.title, row.note, row.url, row.outcome], ["개발자", "새 메모", "", "통과"]);
  assert.equal(row.companyId, company.id);
  // Saved in the planner meanwhile: read it again first.
  const stale = await call("update_record", { id, rev: 1, note: "덮어쓰기" });
  assert.match(stale.error, /다른 화면에서 변경/);
  assert.match((await call("update_record", { id, note: "덮어쓰기" })).error, /rev is required/);
  assert.equal((await read(id)).note, "새 메모");

  // The result of the first round says nothing about the second one.
  assert.match((await change({ process: "2차 면접" })).error, /needs process.*outcome/);
  assert.equal((await change({ process: "2차 면접", outcome: "예정" })).outcome, "예정");
  const checks = [{ id: "interview-second.axes", done: true }];
  await change({ checklist: checks });
  assert.deepEqual((await read(id)).checks, ["documents.summary", "interview-second.axes"]);
  await change({ checklist: [{ ...checks[0], done: false }] });
  assert.deepEqual((await read(id)).checks, ["documents.summary"]);
  assert.match((await change({ checklist: [{ id: "offer.dates", done: true }] })).error, /offer\.dates/);

  assert.match((await change({ stage: "종료" })).error, /사퇴/);
  await change({ stage: "종료", outcome: "탈락" });
  row = await read(id);
  assert.deepEqual([row.phase, row.process, row.outcome], [undefined, undefined, "탈락"]);
  assert.equal(row.previousStage.process, "2차 면접");
  await change({ stage: "내정", offerDate: "2027-01-10", offerDecision: "검토 중" });
  await change({ offerDate: "2027-01-12" });
  row = await read(id);
  assert.deepEqual([row.offerDate, row.offerDecision], ["2027-01-12", "검토 중"]);
  await change({ offerDate: "", offerDecision: "" });
  row = await read(id);
  assert.deepEqual([row.stage, row.offerDate, row.offerDecision], ["내정", undefined, undefined]);

  // Typing another name unlinks the company, as it does in the editor.
  await change({ company: "새봄", note: "이름은 그대로" });
  assert.equal((await read(id)).companyId, company.id);
  await change({ company: "다른 기업" });
  assert.equal((await read(id)).companyId, undefined);
  // Renaming a company asks which postings to rename, which only the planner can do.
  assert.match(
    (await call("update_record", { id: company.id, rev: 1, title: "새 이름" })).error,
    /플래너에서/,
  );
  assert.equal((await call("update_record", { id: company.id, rev: 1, note: "조사" })).rev, 2);
});

test("default access is time-limited, read-only and omits protected fields", async (t) => {
  const { connection, rpc, call, mf, add, send } = await connect(t, {});
  assert.equal(connection.scope, "read");
  assert.equal(connection.sensitive, false);
  assert.equal(connection.expires - connection.created, 30 * 86400000);
  const company = await add({ kind: "company", title: "Test", contact: "private" });
  assert.equal((await call("get_record", { id: company.id })).contact, undefined);
  const { result } = await (await rpc("tools/list")).json();
  assert.deepEqual(result.tools.map(tool => tool.name), ["list_records", "get_record"]);
  for (const name of ["create_record", "update_record"])
    assert.deepEqual(await failure(await rpc("tools/call", { name })), [200, -32602]);
  for (const bad of [{ days: 0 }, { days: "7" }, { scope: "admin" }, { sensitive: 1 }])
    assert.equal((await send("mcp-tokens", "POST", { label: "Test", ...bad })).status, 400);
  const db = await mf.getD1Database("DB");
  await db.exec("UPDATE mcp_tokens SET expires=0, used=NULL");
  assert.equal((await rpc("tools/list")).status, 401);
  assert.equal((await (await send("mcp-tokens")).json())[0].used, null);
});

test("write access alone cannot read or overwrite pay and contact fields", async t => {
  const { add, call, read, connection, rpc } = await connect(t, { scope: "write", days: 7 });
  assert.equal(connection.expires - connection.created, 7 * 86400000);
  const { result } = await (await rpc("tools/list")).json();
  for (const tool of result.tools) {
    assert.ok(!tool.inputSchema.properties.contact && !tool.inputSchema.properties.salary);
  }
  const job = await add({ kind: "job", stage: "검토중", title: "Test", salary: "private" });
  const { id, rev } = job;
  assert.equal((await call("get_record", { id })).salary, undefined);
  assert.match((await call("update_record", { id, rev, salary: "" })).error, /Unknown field/);
  assert.match((await call("create_record", { kind: "company", title: "Test", contact: "x" })).error, /Unknown field/);
  assert.equal((await call("update_record", { id, rev, note: "new" })).rev, rev + 1);
  assert.equal((await read(id)).salary, "private");
});
