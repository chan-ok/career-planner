import { accessConfig, verifyAccess } from "./access.js";
import { google, callback, autoSync } from "./google-calendar.js";
import { panel } from "./interview.js";
import { mcp, tokens } from "./mcp.js";
import { analysis } from "./analysis.js";
import { clips, removeClips } from "./clips.js";
import {
  stages,
  phases,
  assessments,
  rounds,
  outcomes,
  reasons,
  previousStage,
} from "../src/stages.js";
const local = "http://127.0.0.1:8791";
const limit = 32 * 1024 * 1024;
const headers = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
};
const json = (value, status = 200, extra = {}) =>
  Response.json(value, { status, headers: { ...headers, ...extra } });
const error = (status, message) => json({ message }, status);
const missing = () => error(404, "항목을 찾지 못했습니다.");
const conflict = () => error(409, "다른 화면에서 변경되었습니다. 최신 기록을 확인하세요.");
function withoutCompany(row) {
  if (row.kind === "profile" || row.kind === "resource") delete row.company;
  return row;
}
function unpack(row) {
  const data = withoutCompany(JSON.parse(row.data));
  delete data.fileKey;
  // Read legacy jobs without mutating stored data until the next edit.
  if (data.kind === "job" && data.stage === "지원 완료") data.stage = "전형 진행";
  if (data.kind === "job" && data.stage === "전형 진행") data.phase ??= phases[0];
  return { ...data, id: row.id, rev: row.rev };
}

const validId = (id) =>
  typeof id === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const validDay = (day) =>
  typeof day === "string" &&
  /^\d{4}-\d\d-\d\d$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;

function sanitize(input, prev) {
  if (
    !input ||
    !["company", "job", "event", "profile", "interview", "resource"].includes(input.kind)
  )
    return;
  if (prev && input.kind !== prev.kind) return;
  const row = { kind: input.kind };
  for (const prop of [
    "title",
    "date",
    "time",
    "category",
    "company",
    "role",
    "stage",
    "url",
    "note",
    "answer",
    "location",
    "contact",
    "salary",
    "requirements",
  ]) {
    if (input[prop] === undefined) continue;
    if (typeof input[prop] !== "string") return;
    row[prop] = input[prop].trim();
  }
  // A 90-minute interview transcript is much longer than any other record.
  const room = row.kind === "interview" ? 200000 : 45000;
  if (!row.title || row.title.length > 240 || JSON.stringify(row).length > room) return;
  if (
    row.url &&
    (!URL.canParse(row.url) || !["http:", "https:"].includes(new URL(row.url).protocol))
  )
    return;
  if (row.kind === "event" && !row.date) return;
  if (input.done !== undefined && (row.kind === "event" || row.kind === "job")) {
    if (typeof input.done !== "boolean") return;
    row.done = input.done;
  }
  if (row.date && !validDay(row.date)) return;
  if (["job", "event"].includes(row.kind) && input.companyId) {
    if (!validId(input.companyId)) return;
    row.companyId = input.companyId;
  }
  if (["event", "interview"].includes(row.kind) && input.jobId) {
    if (!validId(input.jobId)) return;
    row.jobId = input.jobId;
  }
  if (row.kind === "event" && input.process) {
    if (!rounds.includes(input.process)) return;
    row.process = input.process;
  }
  // Preparation checklist: item ids such as "documents.summary".
  if (row.kind === "job" && input.checks !== undefined) {
    if (
      !Array.isArray(input.checks) ||
      input.checks.length > 300 ||
      input.checks.some((c) => typeof c !== "string" || !/^[a-z][a-z-]{0,30}\.[a-z][a-z0-9-]{0,40}$/.test(c))
    )
      return;
    if (input.checks.length) row.checks = [...new Set(input.checks)].sort();
  }
  if (row.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.time)) return;
  if (row.kind === "job") {
    if (!stages.includes(row.stage)) return;
    if (row.stage === "전형 진행") {
      row.phase = input.phase ?? phases[0];
      if (!phases.includes(row.phase)) return;
      if (row.phase === "역량 평가") {
        if (!assessments.includes(input.process)) return;
        row.process = input.process;
      } else if (row.phase === "면접") {
        if (!rounds.includes(input.process) || !outcomes.includes(input.outcome)) return;
        row.process = input.process;
        row.outcome = input.outcome;
      }
    } else if (row.stage === "내정") {
      if (input.offerDate) {
        if (!validDay(input.offerDate)) return;
        row.offerDate = input.offerDate;
      }
      if (input.offerDecision) {
        if (!["검토 중", "승낙", "거절"].includes(input.offerDecision)) return;
        row.offerDecision = input.offerDecision;
      }
    } else if (row.stage === "종료") {
      row.previousStage = previousStage(prev, row);
      if (!reasons.includes(input.outcome)) return;
      row.outcome = input.outcome;
    }
  }
  if (prev?.fileName) Object.assign(row, { fileName: prev.fileName, mime: prev.mime });
  if (JSON.stringify(row).length > room) return;
  return withoutCompany(row);
}

// A single guarded statement updates exactly the records selected in the
// rename dialog. If a related record changed, no part of the rename is applied.
async function renameCompany(db, prev, data, selected) {
  const rows = JSON.stringify(selected.map(({ id, rev }) => ({ id, rev })));
  const { results } = await db
    .prepare(
      `
    WITH wanted AS (
      SELECT json_extract(value,'$.id') AS id, json_extract(value,'$.rev') AS rev FROM json_each(?1)
    ), eligible AS MATERIALIZED (
      SELECT r.id FROM records r JOIN wanted w ON r.id=w.id AND r.rev=w.rev
      WHERE json_extract(r.data,'$.kind') IN ('job','event')
        AND (json_extract(r.data,'$.companyId')=?2 OR
          (json_extract(r.data,'$.companyId') IS NULL AND json_extract(r.data,'$.company')=?3))
    )
    UPDATE records SET data=CASE WHEN id=?2 THEN ?4
      ELSE json_set(data,'$.companyId',?2,'$.company',?5) END, rev=rev+1,updated=?6
    WHERE (id=?2 OR id IN (SELECT id FROM eligible))
      AND (SELECT count(DISTINCT id) FROM eligible)=?7
      AND EXISTS(SELECT 1 FROM records WHERE id=?2 AND rev=?8)
    RETURNING *
  `,
    )
    .bind(
      rows,
      prev.id,
      prev.title,
      JSON.stringify(data),
      data.title,
      Date.now(),
      selected.length,
      prev.rev,
    )
    .all();
  if (!results.length) return conflict();
  const company = results.find((row) => row.id === prev.id);
  return json({ ...unpack(company), related: results.filter((r) => r !== company).map(unpack) });
}

function dispatch(req, env, url, method, session) {
  if (url.pathname.startsWith("/api/google-calendar/")) return google(req, env, url, session);
  if (url.pathname === "/api/mcp-tokens" || url.pathname.startsWith("/api/mcp-tokens/"))
    return tokens(req, env, url);
  const analysisRoute = url.pathname.match(/^\/api\/analysis\/([a-f0-9-]{36})$/);
  if (analysisRoute) return analysis(req, env, analysisRoute[1]);
  const clipRoute = url.pathname.match(/^\/api\/clips\/([a-f0-9-]{36})(?:\/(\d{1,3}))?$/);
  if (clipRoute) return clips(req, env, clipRoute[1], clipRoute[2] && Number(clipRoute[2]));
  if (method === "GET" && url.pathname === "/api/interview-status") {
    return json({
      configured: typeof env.OPENAI_API_KEY === "string" && env.OPENAI_API_KEY.trim().length > 0,
    });
  }
  const interview = url.pathname.match(/^\/api\/panel\/(question|review|speech|transcribe)$/);
  if (interview && method === "POST") return panel(req, env, interview[1]);
  return records(req, env);
}

async function handle(req, env) {
  const { DB } = env,
    url = new URL(req.url),
    h = req.headers,
    method = req.method,
    access = accessConfig(env);
  if (access) {
    if (url.protocol !== "https:")
      return error(403, "HTTPS 연결에서만 사용할 수 있습니다.");
    const expected = url.origin;
    if (url.pathname === "/mcp") {
      const auth = await verifyAccess(req, access, { allowService: true });
      if (!auth.ok)
        return json({ mode: "access", code: auth.code, message: auth.message }, auth.status);
      return mcp(req, env, expected, (m, id, row) => {
        if (id !== undefined && !validId(id)) return missing();
        const path = "/api/records" + (id ? "/" + id : "");
        return records(
          new Request(expected + path, { method: m, body: JSON.stringify(row) }),
          env,
        );
      });
    }
    if (method === "GET" && url.pathname === "/api/google-calendar/callback") {
      const auth = await verifyAccess(req, access);
      if (!auth.ok)
        return json({ mode: "access", code: auth.code, message: auth.message }, auth.status);
      return callback(req, env, url, auth.session);
    }
    if (
      h.get("sec-fetch-site") !== "same-origin" ||
      (method !== "GET" && h.get("origin") !== expected)
    )
      return error(403, "같은 사이트의 요청만 허용합니다.");
    const auth = await verifyAccess(req, access);
    if (!auth.ok)
      return json({ mode: "access", code: auth.code, message: auth.message }, auth.status);
    if (url.pathname === "/api/session") {
      if (method === "GET") return json({ mode: "access", local: false, email: auth.email });
      return error(403, "운영 환경에서는 로컬 세션을 발급하지 않습니다.");
    }
    return dispatch(req, env, url, method, auth.session);
  }
  const expected = env.LOCAL_PREVIEW === "qa" ? "http://127.0.0.1:8792" : local;
  if (!["yes", "qa"].includes(env.LOCAL_PREVIEW) || url.origin !== expected)
    return error(403, "로컬 앱에서만 사용할 수 있습니다.");
  if (method === "GET" && url.pathname === "/api/google-calendar/callback")
    return callback(req, env, url);
  // External AI tools authenticate with their own bearer token, never the browser session.
  if (url.pathname === "/mcp")
    return mcp(req, env, expected, (method, id, row) => {
      if (id !== undefined && !validId(id)) return missing();
      const path = "/api/records" + (id ? "/" + id : "");
      return records(new Request(expected + path, { method, body: JSON.stringify(row) }), env);
    });
  if (
    h.get("sec-fetch-site") !== "same-origin" ||
    (method !== "GET" && h.get("origin") !== expected)
  )
    return error(403, "로컬 앱에서만 사용할 수 있습니다.");
  // Preview only: a same-origin browser on this machine can start a session.
  if (url.pathname === "/api/session" && method === "POST") {
    const token = crypto.randomUUID();
    await DB.batch([
      DB.prepare("DELETE FROM sessions WHERE expires <= ?").bind(Date.now()),
      DB.prepare("INSERT INTO sessions VALUES (?,?)").bind(token, Date.now() + 86400000),
    ]);
    return json({ mode: "local", local: true }, 200, {
      "set-cookie": `planner_local=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=86400`,
    });
  }
  const token = h.get("cookie")?.match(/(?:^|;\s*)planner_local=([\w-]+)/)?.[1];
  if (
    !token ||
    !(await DB.prepare("SELECT 1 FROM sessions WHERE token=? AND expires>?")
      .bind(token, Date.now())
      .first())
  )
    return json(
      { mode: "local", local: false, message: "세션이 만료되었습니다. 새로고침하세요." },
      401,
    );
  if (url.pathname === "/api/session") {
    if (method === "GET") return json({ mode: "local", local: true });
    if (method === "DELETE") {
      await DB.prepare("DELETE FROM sessions WHERE token=?").bind(token).run();
      return json({ mode: "local", local: false }, 200, {
        "set-cookie": "planner_local=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0",
      });
    }
  }
  return dispatch(req, env, url, method, token);
}

async function records(req, env) {
  const { DB } = env,
    FILES = env.FILES ?? env.BUCKET,
    url = new URL(req.url),
    h = req.headers,
    method = req.method;
  const route = url.pathname.match(/^\/api\/(records|files)(?:\/([a-f0-9-]{36}))?$/);
  if (!route) return missing();
  const [, resource, id] = route;
  const found = id && (await DB.prepare("SELECT * FROM records WHERE id=?").bind(id).first());
  if (id && !found) return missing();
  const prev = found && unpack(found);
  const fileKey = found && (JSON.parse(found.data).fileKey || id);
  if (resource === "files") {
    if (method !== "GET" || !prev?.fileName) return missing();
    const file = await FILES.get(fileKey);
    if (!file) return missing();
    const audio = prev.kind === "interview" && /^audio\/(webm|ogg|mp4|wav)$/.test(prev.mime);
    return new Response(file.body, {
      headers: {
        ...headers,
        "content-security-policy": "default-src 'none'; sandbox",
        "content-type": audio ? prev.mime : "application/octet-stream",
        "content-length": String(file.size),
        "content-disposition": `${audio ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(prev.fileName)}`,
      },
    });
  }
  if (method === "GET" && id) return json(prev);
  if (method === "GET" && !id) {
    const { results } = await DB.prepare(
      "SELECT * FROM records ORDER BY updated DESC, rowid DESC",
    ).all();
    return json(results.map(unpack));
  }
  if (method === "DELETE" && id) {
    const rev = Number(url.searchParams.get("rev"));
    if (rev !== prev.rev) return conflict();
    const recordings = prev.kind === "interview";
    if (prev.fileName || recordings) {
      // Keep the metadata and block edits (and new interview recordings) until R2
      // confirms removal. A retry can resume an interrupted delete; object removal
      // is idempotent.
      const claim = await DB.prepare(
        "UPDATE records SET data=json_set(data,'$.removing',1) WHERE id=? AND rev=?",
      )
        .bind(id, rev)
        .run();
      if (!claim.meta.changes) return conflict();
      try {
        if (prev.fileName) await FILES.delete(fileKey);
        if (recordings) await removeClips(env, id);
      } catch {
        return error(
          503,
          "파일 삭제를 완료하지 못했습니다. 같은 항목에서 삭제를 다시 눌러 주세요.",
        );
      }
    }
    const [result] = await DB.batch([
      DB.prepare("DELETE FROM records WHERE id=? AND rev=?").bind(id, rev),
      DB.prepare("DELETE FROM analyses WHERE job=? AND NOT EXISTS (SELECT 1 FROM records WHERE id=?)").bind(id, id),
    ]);
    if (!result.meta.changes) return conflict();
    return json({ deleted: true });
  }
  if (method !== (id ? "PUT" : "POST")) return missing();
  if (Number(h.get("content-length")) > limit + 200000)
    return error(413, "첨부 한도는 32MB입니다.");
  let input, file;
  try {
    if (h.get("content-type")?.startsWith("multipart/form-data")) {
      const form = await req.formData();
      input = JSON.parse(form.get("row"));
      file = form.get("file");
    } else input = await req.json();
  } catch {
    return error(400, "입력 형식 오류");
  }
  const data = sanitize(input, prev);
  if (!data) return error(400, "제목, 날짜, 링크 또는 본문 길이를 확인하세요.");
  if (id && (input.rev !== prev.rev || prev.removing)) return conflict();
  for (const [prop, kind] of [
    ["jobId", "job"],
    ["companyId", "company"],
  ]) {
    if (data[prop] && data[prop] !== prev?.[prop]) {
      const link = await DB.prepare(
        "SELECT id FROM records WHERE id=? AND json_extract(data,'$.kind')=?",
      )
        .bind(data[prop], kind)
        .first();
      if (!link) return error(400, "연결할 공고 또는 기업이 없습니다.");
    }
  }
  if (file) {
    if (
      (id && (prev.fileName || data.kind !== "resource")) ||
      !["resource", "interview"].includes(data.kind) ||
      !file.name ||
      !file.size ||
      file.size > limit
    )
      return error(400, "빈 파일이 아닌 32MB 이하 파일을 등록하세요.");
    data.fileName = file.name;
    data.mime = file.type.split(";")[0];
  }
  if (id) {
    if (input.rename?.length) {
      if (
        data.kind !== "company" ||
        !Array.isArray(input.rename) ||
        input.rename.some((r) => !validId(r?.id) || !Number.isSafeInteger(r.rev))
      )
        return error(400, "연결할 공고 또는 기업이 없습니다.");
      return renameCompany(DB, prev, data, input.rename);
    }
    // Stage a new attachment under its own key. A competing edit must never
    // overwrite the winner's object, even when both uploads start at rev 1.
    const key = file ? crypto.randomUUID() : fileKey;
    if (file) await FILES.put(key, file.stream());
    const stored = key === id ? data : { ...data, fileKey: key };
    let updated;
    try {
      updated = await DB.prepare(
        "UPDATE records SET data=?,rev=rev+1,updated=? WHERE id=? AND rev=? AND json_extract(data,'$.removing') IS NULL",
      )
        .bind(JSON.stringify(stored), Date.now(), id, input.rev)
        .run();
    } finally {
      if (file && !updated?.meta.changes) await FILES.delete(key);
    }
    return updated.meta.changes ? json({ ...data, id, rev: input.rev + 1 }) : conflict();
  }
  const key = crypto.randomUUID();
  if (file) await FILES.put(key, file.stream());
  try {
    await DB.prepare("INSERT INTO records VALUES (?,1,?,?)")
      .bind(key, JSON.stringify(data), Date.now())
      .run();
  } catch (err) {
    if (file) await FILES.delete(key);
    throw err;
  }
  return json({ ...data, id: key, rev: 1 }, 201);
}
export default {
  async fetch(req, env) {
    try {
      return await handle(req, env);
    } catch {
      return error(
        500,
        accessConfig(env) ? "저장소를 확인해 주세요." : "로컬 저장소를 확인해 주세요.",
      );
    }
  },
  // Cron trigger (wrangler.jsonc). Runs Google Calendar sync only when enabled in settings.
  async scheduled(controller, env) {
    await autoSync(env, controller.scheduledTime);
  },
};
