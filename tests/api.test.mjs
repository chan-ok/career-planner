import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  Miniflare,
  FormData,
  Response,
  convertV4MiniflareOptions,
} from "miniflare";
import { setup, origin } from "./harness.mjs";
test("no deployment session and no anonymous or cross-origin reads/writes", async (t) => {
  const prod = await setup(t, false);
  assert.equal((await prod.send("session", "POST")).status, 403);
  const { send, login } = await setup(t);
  assert.equal((await send("records")).status, 401);
  assert.equal(
    (
      await send("session", "POST", undefined, {
        origin: "https://example.org",
      })
    ).status,
    403,
  );
  await login();
  assert.equal(
    (
      await send("records", "GET", undefined, {
        "sec-fetch-site": "cross-site",
      })
    ).status,
    403,
  );
  assert.equal((await send("missing")).status, 404);
  assert.equal((await send("session")).status, 200);
  assert.equal((await send("session", "DELETE")).status, 200);
  assert.equal((await send("records")).status, 401);
});
test("empty database, invalid input, create, edit, conflict, delete", async (t) => {
  const { send, login } = await setup(t);
  await login();
  const list = async () => (await send("records")).json();
  assert.deepEqual(await list(), []);
  for (const bad of [
    { kind: "unknown", title: "X" },
    { kind: "event", title: "X", date: "2025-02-29" },
    { kind: "job", title: " " },
    { kind: "resource", title: "X", url: "javascript:void(0)" },
  ])
    assert.equal((await send("records", "POST", bad)).status, 400);
  const one = await (
    await send("records", "POST", {
      kind: "event",
      title: "Test",
      date: "2028-02-29",
    })
  ).json();
  assert.ok(one.id);
  assert.deepEqual(await list(), [one]);
  const path = "records/" + one.id;
  assert.equal(
    (await send(path, "PUT", { ...one, title: "Next" })).status,
    200,
  );
  assert.equal((await send(path, "PUT", one)).status, 409);
  assert.equal((await list())[0].title, "Next");
  assert.equal((await send(path + "?rev=2", "DELETE")).status, 200);
  assert.deepEqual(await list(), []);
});
test("failed file removal preserves record and allows retry", async (t) => {
  const { send, login, mf, headers } = await setup(t);
  await login();
  const form = new FormData();
  form.set("row", JSON.stringify({ kind: "resource", title: "Retry" }));
  form.set("file", new Blob(["safe"]), "retry.txt");
  const row = await (await send("records", "POST", form)).json();
  const path = `records/${row.id}?rev=1`;
  const worker = (await import("../worker/index.js")).default;
  const failed = await worker.fetch(
    new Request(origin + "/api/" + path, {
      method: "DELETE",
      headers: headers(),
    }),
    {
      LOCAL_PREVIEW: "yes",
      DB: await mf.getD1Database("DB"),
      FILES: {
        delete: async () => {
          throw Error("unavailable");
        },
      },
    },
  );
  assert.ok(failed.status >= 500);
  assert.deepEqual(await (await send("records")).json(), [
    { ...row, removing: 1 },
  ]);
  assert.equal((await send("records/" + row.id, "PUT", row)).status, 409);
  assert.equal(await (await send("files/" + row.id)).text(), "safe");
  assert.equal((await send(path, "DELETE")).status, 200);
  assert.equal(
    (await (await mf.getR2Bucket("FILES")).list()).objects.length,
    0,
  );
});
test("R2 attachment bytes survive edit and are removed with row", async (t) => {
  const { send, login, mf } = await setup(t);
  await login();
  const form = new FormData();
  form.set("row", JSON.stringify({ kind: "resource", title: "Test" }));
  form.set("file", new Blob(["unit test"]), "note.txt");
  const row = await (await send("records", "POST", form)).json();
  assert.equal(row.fileName, "note.txt", row.message);
  const path = "records/" + row.id;
  await send(path, "PUT", { ...row, title: "Edit" });
  const file = await send("files/" + row.id);
  assert.match(file.headers.get("content-disposition"), /attachment/);
  assert.equal(await file.text(), "unit test");
  assert.equal((await send(path + "?rev=2", "DELETE")).status, 200);
  assert.equal((await send("files/" + row.id)).status, 404);
  assert.equal(
    (await (await mf.getR2Bucket("FILES")).list()).objects.length,
    0,
  );
});
test("interview status is a boolean, never a credential", async (t) => {
  for (const [key, configured] of [
    ["", false],
    ["   ", false],
    ["qa-placeholder", true],
  ]) {
    const { send, login } = await setup(t, true, key);
    assert.equal((await send("interview-status")).status, 401);
    await login();
    const res = await send("interview-status");
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { configured });
  }
});
test("profiles and resources are not tied to a company", async (t) => {
  const { send, login } = await setup(t);
  await login();
  for (const kind of ["profile", "resource", "job"]) {
    const res = await send("records", "POST", {
      kind,
      title: "fixture",
      company: "Example",
      stage: "검토중",
    });
    assert.equal(res.status, 201);
    assert.equal(
      (await res.json()).company,
      kind === "job" ? "Example" : undefined,
    );
  }
});
test("retired stage is rejected on write; old records still appear in progress", async (t) => {
  const { send, login, mf } = await setup(t);
  await login();
  const old = { kind: "job", title: "legacy", stage: "지원 완료" };
  assert.equal((await send("records", "POST", old)).status, 400);
  const db = await mf.getD1Database("DB");
  await db
    .prepare("INSERT INTO records VALUES (?,1,?,?)")
    .bind(crypto.randomUUID(), JSON.stringify(old), Date.now())
    .run();
  const [row] = await (await send("records")).json();
  assert.equal(row.stage, "전형 진행");
  assert.equal(row.title, "legacy");
});
test("progress detail validates each process, preserves rounds and clears unrelated values", async (t) => {
  const { send, login } = await setup(t);
  await login();
  const job = { kind: "job", title: "example", stage: "전형 진행" };
  const post = (detail) => send("records", "POST", { ...job, ...detail });
  assert.equal((await (await post({})).json()).phase, "서류 선고중");
  for (const process of ["코딩테스트", "적성검사", "과제"])
    assert.equal(
      (await (await post({ phase: "역량 평가", process })).json()).process,
      process,
    );
  for (const process of [
    "캐주얼 면담",
    "1차 면접",
    "2차 면접",
    "3차 면접",
    "4차 면접",
    "5차 면접",
    "최종 면접",
  ]) {
    for (const outcome of ["일정조정중", "예정", "결과 대기", "통과", "탈락"]) {
      const data = await (
        await post({ phase: "면접", process, outcome })
      ).json();
      assert.equal(data.process, process);
      assert.equal(data.outcome, outcome);
    }
  }
  for (const bad of [
    { phase: "etc" },
    { phase: "면접", process: "과제" },
    { phase: "면접", process: "최종 면접", outcome: "bad" },
    { phase: "역량 평가", process: "1차 면접" },
  ])
    assert.equal((await post(bad)).status, 400);
  const old = await (
    await post({ phase: "면접", process: "최종 면접", outcome: "통과" })
  ).json();
  const moved = await (
    await send("records/" + old.id, "PUT", { ...old, stage: "내정" })
  ).json();
  assert.equal(moved.stage, "내정");
  for (const k of ["phase", "process", "outcome"]) assert.ok(!(k in moved));
});
test("closed jobs accept withdrawal or rejection only", async (t) => {
  const { send, login } = await setup(t);
  await login();
  for (const outcome of ["사퇴", "탈락", "예정"]) {
    const res = await send("records", "POST", {
      title: "closed",
      kind: "job",
      stage: "종료",
      outcome,
    });
    if (outcome === "예정") assert.equal(res.status, 400);
    else assert.equal((await res.json()).outcome, outcome);
  }
});
test("schedule completion survives reread and can be undone without moving a job", async (t) => {
  const { send, login } = await setup(t);
  await login();
  for (const kind of ["event", "job"]) {
    const input = {
      kind,
      title: "Schedule",
      date: "2028-03-01",
      ...(kind === "job" ? { stage: "검토중" } : {}),
    };
    const row = await (await send("records", "POST", input)).json();
    const url = "records/" + row.id;
    assert.equal(
      (await send(url, "PUT", { ...row, done: "false" })).status,
      400,
    );
    const checked = await (
      await send(url, "PUT", { ...row, done: true })
    ).json();
    assert.equal(
      (await (await send("records")).json()).find((x) => x.id === row.id).done,
      true,
    );
    const undone = await (
      await send(url, "PUT", { ...checked, done: false })
    ).json();
    assert.equal(undone.done, false);
    assert.equal(undone.stage, input.stage);
  }
});
const panelInput = {
  consent: true,
  language: "ja",
  locale: "ko",
  role: "디자이너",
  turns: [],
};
test("panel checks session, key, consent, size and input before any provider call", async (t) => {
  const request = "panel/question";
  const off = await setup(t);
  assert.equal((await off.send(request, "POST", panelInput)).status, 401);
  await off.login();
  assert.equal((await off.send(request, "POST", panelInput)).status, 503);
  let calls = 0;
  const { send, login } = await setup(t, true, "unit", () => {
    calls++;
    return new Response("unreachable", { status: 500 });
  });
  await login();
  assert.equal(
    (
      await send(request, "POST", panelInput, {
        "sec-fetch-site": "cross-site",
      })
    ).status,
    403,
  );
  for (const change of [
    { consent: false },
    { language: "en" },
    { turns: [6] },
    { turns: Array(5).fill({ question: "Q", answer: "" }) },
    { role: "a".repeat(120) },
  ])
    assert.equal(
      (await send(request, "POST", { ...panelInput, ...change })).status,
      400,
    );
  // Questions carry a whole 90-minute interview; a spoken line stays small.
  for (const [action, size] of [
    ["question", 600000],
    ["review", 600000],
    ["speech", 90000],
  ])
    assert.equal(
      (await send("panel/" + action, "POST", { ...panelInput, role: "a".repeat(size) })).status,
      413,
    );
  assert.equal((await send("panel/review", "POST", panelInput)).status, 400);
  assert.equal(
    (
      await send("panel/speech", "POST", {
        ...panelInput,
        speaker: 3,
        text: "test",
      })
    ).status,
    400,
  );
  assert.equal(
    (await send("panel/transcribe", "POST", panelInput)).status,
    400,
  );
  assert.equal(calls, 0);
});
test("real worker forwards only approved fields, separates voices, transcribes audio and hides upstream errors", async (t) => {
  const outgoing = [];
  let failure = false;
  const { send, login } = await setup(t, true, "unit", async (req) => {
    const path = new URL(req.url);
    const auth = req.headers.get("authorization");
    const body = path.pathname.endsWith("/transcriptions")
      ? await req.formData()
      : await req.json();
    outgoing.push({ path, auth, body });
    if (failure) return new Response("DO NOT LEAK", { status: 401 });
    if (path.pathname.endsWith("/transcriptions"))
      return Response.json({ text: "voice transcript" });
    if (path.pathname.endsWith("/completions"))
      return Response.json({
        choices: [{ message: { audio: { data: "SUQzAQ==" } } }],
      });
    const result =
      body.text.format.name === "review"
        ? { feedback: "회고 내용", reply: "회신" }
        : {
            question: "工夫した点は？",
            translation: "개선한 부분은?",
            hint: "역할 설명",
          };
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          content: [{ type: "output_text", text: JSON.stringify(result) }],
        },
      ],
    });
  });
  await login();
  const turns = Array.from({ length: 3 }, (_, i) => ({
    question: "Q" + i,
    answer: "answer-" + i,
    private: "excluded-field",
  }));
  const response = await send("panel/question", "POST", {
    ...panelInput,
    turns,
    secretNote: "excluded-field",
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).question, "工夫した点は？");
  const first = outgoing[0];
  assert.equal(first.path.href, "https://api.openai.com/v1/responses");
  assert.equal(first.auth, "Bearer unit");
  assert.equal(first.body.store, false);
  assert.match(first.body.input, /answer-2/);
  assert.doesNotMatch(first.body.input, /excluded-field/);
  assert.match(first.body.instructions, /follow-up/i);
  for (const speaker of [0, 1, 2]) {
    const audio = await send("panel/speech", "POST", {
      ...panelInput,
      speaker,
      text: "질문입니다",
    });
    assert.equal(audio.status, 200);
    assert.equal(audio.headers.get("content-type"), "audio/mpeg");
    assert.equal((await audio.arrayBuffer()).byteLength, 4);
  }
  assert.equal(
    new Set(outgoing.slice(1).map((x) => x.body.audio.voice)).size,
    3,
  );
  const form = new FormData();
  form.set("consent", "yes");
  form.set("audio", new Blob(["test"], { type: "audio/webm" }), "record.webm");
  assert.equal(
    (await (await send("panel/transcribe", "POST", form)).json()).text,
    "voice transcript",
  );
  assert.equal(outgoing.at(-1).body.get("file").type, "audio/webm");
  assert.equal(
    (
      await (
        await send("panel/review", "POST", { ...panelInput, turns })
      ).json()
    ).feedback,
    "회고 내용",
  );
  failure = true;
  const bad = await send("panel/question", "POST", panelInput);
  assert.equal(bad.status, 502);
  assert.doesNotMatch(await bad.text(), /DO NOT LEAK|Bearer unit/);
});
test("calendar remains optional and refuses unauthenticated, unconfigured and cross-origin access", async (t) => {
  const { send, login } = await setup(t);
  assert.equal((await send("google-calendar/status")).status, 401);
  await login();
  const status = await send("google-calendar/status");
  assert.equal(status.status, 200);
  assert.equal((await status.json()).state, "unconfigured");
  assert.equal((await send("google-calendar/sync", "POST", {})).status, 503);
  assert.equal(
    (
      await send(
        "google-calendar/connect",
        "POST",
        {},
        { origin: "https://example.org" },
      )
    ).status,
    403,
  );
});
test("calendar binds OAuth to session, mirrors only owned records, keeps primary read-only and preserves cache on failures", async (t) => {
  const scope = [
    "calendar.events.readonly",
    "calendar.app.created",
    "calendar.calendarlist.readonly",
  ]
    .map((s) => "https://www.googleapis.com/auth/" + s)
    .join(" ");
  const calls = [],
    remote = new Map();
  let created = 0,
    failRead = false,
    stopAfterOne = false,
    revoked = false;
  const ok = (payload) => Response.json(payload);
  const provider = async (req) => {
    const u = new URL(req.url);
    const method = req.method;
    const path = decodeURIComponent(u.pathname);
    calls.push([method, path]);
    if (u.hostname === "oauth2.googleapis.com") {
      const body = new URLSearchParams(await req.text());
      if (revoked)
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      if (body.get("grant_type") === "authorization_code")
        return ok({
          access_token: "temp-access",
          refresh_token: "unit-refresh",
          scope,
        });
      if (body.get("refresh_token") !== "unit-refresh")
        return new Response(null, { status: 403 });
      return ok({ access_token: "unit-access", scope });
    }
    if (
      u.hostname !== "www.googleapis.com" ||
      req.headers.get("authorization") !== "Bearer unit-access"
    )
      return new Response(null, { status: 403 });
    if (path.endsWith("/users/me/calendarList/primary"))
      return ok({ id: "owner@example.invalid", primary: true });
    if (path.endsWith("/calendars") && method === "POST") {
      created++;
      return ok({ id: "dedicated" });
    }
    if (path.endsWith("/calendars/primary/events") && method === "GET") {
      if (failRead) return new Response("private", { status: 500 });
      if (!u.searchParams.has("pageToken"))
        return ok({
          items: [
            {
              id: "primary1",
              summary: "외부 일정",
              description: "never display",
              start: { date: "2027-01-02" },
              end: { date: "2027-01-04" },
            },
          ],
          nextPageToken: "two",
        });
      return ok({
        items: [
          {
            id: "primary2",
            summary: "외부 면접",
            start: { dateTime: "2027-01-02T22:00:00Z" },
            end: { dateTime: "2027-01-02T23:00:00Z" },
          },
        ],
      });
    }
    if (!path.includes("/calendars/dedicated/events"))
      return new Response(null, { status: 404 });
    if (method === "GET")
      return ok({
        items: [
          ...remote.values(),
          {
            id: "unrelated",
            summary: "other",
            start: { date: "2027-01-05" },
            end: { date: "2027-01-06" },
          },
        ],
      });
    const id = path.split("/").at(-1);
    if (method === "DELETE") {
      if (stopAfterOne && remote.size===1) return new Response(null,{status:503});
      remote.delete(id);
      return new Response(null, { status: 204 });
    }
    const data = await req.json();
    const key = method === "POST" ? data.id : id;
    if (method === "POST" && remote.has(key))
      return new Response(null, { status: 409 });
    remote.set(key, { ...data, id: key, etag: '"abc"' });
    return ok(remote.get(key));
  };
  const { send, login, mf } = await setup(t, true, "", provider, {
    GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "unit-test-secret",
  });
  await login();
  const connect = await send("google-calendar/connect", "POST");
  assert.equal(connect.status, 200);
  const url = new URL((await connect.json()).url);
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  const state = url.searchParams.get("state");
  const cookie = connect.headers.get("set-cookie").split(";")[0];
  const link =
    url.searchParams.get("redirect_uri") + "?code=unit&state=" + state;
  const callback = (c) =>
    mf.dispatchFetch(link, {
      redirect: "manual",
      headers: { cookie: c, "sec-fetch-site": "cross-site" },
    });
  assert.equal((await callback("wrong=1")).status, 303);
  assert.equal(calls.length, 0);
  const cb = await callback(cookie);
  assert.match(cb.headers.get("location"), /connected/);
  await callback(cookie);
  assert.equal(calls.length, 1);
  const db = await mf.getD1Database("DB");
  assert.doesNotMatch(
    JSON.stringify(await db.prepare("SELECT * FROM calendar_link").all()),
    /unit-refresh/,
  );
  const get = async () => await (await send("google-calendar/status")).json();
  assert.equal((await get()).state, "connected");
  const entry = await (
    await send("records", "POST", {
      kind: "event",
      title: "Interview",
      date: "2027-01-03",
      time: "10:00",
      note: "never send",
      contact: "private",
    })
  ).json();
  await send("records", "POST", {
    kind: "job",
    title: "Deadline",
    stage: "검토중",
    date: "2027-01-04",
  });
  await send("records", "POST", {
    kind: "interview",
    title: "no",
    date: "2027-01-05",
  });
  const sync = () =>
    send("google-calendar/sync", "POST", {
      month: "2027-01",
      zone: "Asia/Tokyo",
      confirmed: true,
    });
  assert.equal((await send("google-calendar/sync", "POST", {})).status, 400);
  const beforeSync = await get();
  assert.equal(beforeSync.plan.added,2);
  assert.equal(beforeSync.plan.removed,0);
  assert.equal((await send("google-calendar/sync", "POST", {
    month:"2027-01",zone:"Asia/Tokyo",confirmed:true,version:"stale-preview"
  })).status,409);
  assert.equal(remote.size,0);
  const first = await sync();
  assert.equal(first.status, 200);
  const data = await first.json();
  assert.equal(remote.size, 2);
  assert.equal((await get()).plan.added,0);
  assert.equal(data.manifest,undefined);
  assert.equal(created, 1);
  assert.ok(
    data.events.some(
      (x) =>
        x.title === "외부 면접" &&
        x.date === "2027-01-03" &&
        x.time === "07:00",
    ),
  );
  assert.equal(data.events.filter((x) => x.title === "외부 일정").length, 2);
  assert.doesNotMatch(
    JSON.stringify(data),
    /never display|unit-access|unit-refresh|example.invalid/,
  );
  assert.doesNotMatch(
    JSON.stringify([...remote.values()]),
    /never send|contact|private"\s*:\s*"private/,
  );
  assert.equal((await sync()).status, 200);
  assert.equal(created, 1);
  assert.equal(remote.size, 2);
  assert.equal(
    calls.filter(([m, path]) => m === "POST" && path.endsWith("/events"))
      .length,
    2,
  );
  const changed = await (
    await send("records/" + entry.id, "PUT", { ...entry, title: "Revised" })
  ).json();
  assert.equal((await get()).plan.updated,1);
  assert.equal((await sync()).status, 200);
  assert.ok([...remote.values()].some((x) => x.summary.includes("Revised")));
  await send("records/" + entry.id + "?rev=" + changed.rev, "DELETE");
  assert.equal((await get()).plan.removed,1);
  assert.equal((await sync()).status, 200);
  assert.equal(remote.size, 1);
  assert.equal(
    calls.filter(
      ([m, path]) =>
        m !== "GET" &&
        (path.includes("/primary/") || path.endsWith("unrelated")),
    ).length,
    0,
  );
  const job=(await (await send("records")).json()).find(row=>row.kind==="job");
  const jobPath="records/"+job.id;
  const offer=await (await send(jobPath,"PUT",{...job,stage:"내정",offerDate:"2027-01-27",offerDecision:"검토 중"})).json();
  assert.equal((await get()).plan.added,1);
  assert.equal((await sync()).status,200);
  assert.equal(remote.size,2);
  assert.ok([...remote.values()].some(x=>x.summary.includes("[내정 회신]")));
  await send(jobPath,"PUT",{...offer,stage:"종료",outcome:"사퇴"});
  assert.equal((await get()).plan.removed,2);
  stopAfterOne=true;
  assert.equal((await (await sync()).json()).message,"partial");
  assert.equal((await get()).partial,1);
  assert.equal(remote.size,1);
  stopAfterOne=false;
  assert.equal((await sync()).status,200);
  assert.equal((await get()).partial,undefined);
  assert.equal(remote.size,0);
  const snapshot = await get();
  failRead = true;
  assert.equal((await sync()).status, 502);
  assert.deepEqual((await get()).events, snapshot.events);
  revoked = true;
  assert.equal((await sync()).status, 409);
  assert.equal((await get()).state, "reconnect");
  await send("google-calendar/disconnect", "POST");
  assert.equal((await get()).state, "disconnected");
  assert.deepEqual((await get()).events, []);
});

test("closing remembers the server's last phase and offer details without trusting forged snapshots", async (t) => {
  const {send, login}=await setup(t);
  await login();
  const job={kind:"job",title:"QA",stage:"전형 진행",phase:"면접",process:"3차 면접",outcome:"예정"};
  const original=await (await send("records","POST",job)).json();
  const path="records/"+original.id;
  const put=async (row)=>(await send(path,"PUT",row)).json();
  const closed=await put({...original,stage:"종료",outcome:"사퇴",previousStage:{stage:"검토중"}});
  assert.deepEqual(closed.previousStage,{stage:job.stage,phase:job.phase,process:job.process,outcome:job.outcome});
  const edited=await put({...closed, note:"keep"});
  assert.deepEqual(edited.previousStage,closed.previousStage);
  const restored=await put({...edited,...edited.previousStage});
  assert.equal(restored.outcome,"예정");
  assert.equal(restored.previousStage,undefined);
  const offer={...restored, stage:"내정",offerDate:"2027-01-08",offerDecision:"검토 중"};
  assert.equal((await send(path,"PUT",{...offer,offerDate:"2027-02-29"})).status,400);
  const accepted=await put(offer);
  assert.equal(accepted.offerDate,offer.offerDate);
  assert.equal((await put({...accepted,stage:"종료",outcome:"사퇴"})).previousStage.offerDecision,"검토 중");
});

test("explicit company rename keeps unrelated jobs and event links, rejecting stale selections atomically", async (t) => {
  const {send,login}=await setup(t);
  await login();
  const create=async data=>(await send("records","POST",data)).json();
  const co=await create({kind:"company",title:"North"});
  const job=await create({kind:"job",title:"QA",stage:"검토중",company:co.title,companyId:co.id});
  const event=await create({kind:"event",title:"QA",date:"2027-01-04",company:"North",jobId:job.id,process:"2차 면접"});
  const get=async row=>(await send("records/"+row.id)).json();
  const rename=(rows)=>send("records/"+co.id,"PUT",{...co,title:"New Name",rename:rows});
  assert.equal((await rename([job,{...event, rev:22}])).status,409);
  assert.deepEqual(await get(co),co);
  assert.deepEqual(await get(job),job);
  assert.equal((await rename([event])).status,200);
  assert.equal((await get(co)).title,"New Name");
  assert.deepEqual(await get(job),job);
  assert.deepEqual(await get(event),{...event,companyId:co.id,company:"New Name",rev:2});
  assert.equal((await send("records","POST",{...event,jobId:co.id})).status,400);
  assert.equal((await send("records","POST",{...event,jobId:crypto.randomUUID()})).status,400);
});

test("an existing reference can gain a file once and a stale upload never replaces it", async (t) => {
  const {send,login,mf}=await setup(t);
  await login();
  const ref=await (await send("records","POST",{kind:"resource",title:"CV"})).json();
  const path="records/"+ref.id;
  const attach=async (row,content)=>{
    const form=new FormData();
    form.set("row",JSON.stringify(row));
    form.set("file",new Blob([content]),"CV.txt");
    return send(path,"PUT",form);
  };
  const attached=await (await attach(ref,"first")).json();
  assert.equal(attached.fileName,"CV.txt");
  assert.equal(attached.fileKey,undefined);
  assert.equal((await attach(ref,"second")).status,409);
  assert.equal((await attach(attached,"third")).status,400);
  const updated=await (await send(path,"PUT",{...attached,note:"note"})).json();
  assert.equal(await (await send("files/"+ref.id)).text(),"first");
  assert.equal((await send(path+"?rev="+updated.rev,"DELETE")).status,200);
  assert.equal((await (await mf.getR2Bucket("FILES")).list()).objects.length,0);
});

test("record text round-trips literally and only web links and dated times are accepted", async t => {
  const { send, login } = await setup(t);
  await login();
  const post = fields => send("records", "POST", { kind: "job", title: "  <b>QA</b>  ", stage: "검토중", ...fields });
  for (const url of ["https:example.org", "https://user:pass@example.org", "http://exam\nple.org"])
    assert.equal((await post({ url })).status, 400);
  assert.equal((await post({ time: "13:00" })).status, 400);
  const note = "1 < 2 & 3 > 2\n<b>본문</b>";
  const job = await (await post({ note, url: " https://example.org/ ", date: "2028-02-29", done: true })).json();
  const path = "records/" + job.id;
  await send(path, "PUT", { ...job, date: "" });
  const saved = await (await send(path)).json();
  assert.equal(saved.done, undefined);
  assert.equal(saved.note, note);
  assert.equal(saved.title, "<b>QA</b>");
  assert.equal(saved.url, "https://example.org/");
});

test("changing an interview event to another category drops its round", async t => {
  const { send, login } = await setup(t);
  await login();
  const entry = { kind: "event", title: "QA", date: "2027-01-20", category: "면접", process: "2차 면접" };
  const saved = await (await send("records", "POST", entry)).json();
  assert.equal(saved.process, entry.process);
  const path = "records/" + saved.id;
  assert.equal((await send(path, "PUT", { ...saved, category: "과제" })).status, 200);
  assert.equal((await (await send(path)).json()).process, undefined);
});
