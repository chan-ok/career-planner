// Answer recordings of saved mock interviews: one R2 object per answer, listed in D1.
// Only called after the local origin and session checks.
import { maxTurns } from "../src/interview/plan.js";

const headers = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
};
const json = (value, status = 200) => Response.json(value, { status, headers });
const error = (status, message) => json({ message }, status);
const missing = () => error(404, "항목을 찾지 못했습니다.");
const mimes = ["audio/webm", "audio/mp4", "audio/ogg", "audio/wav"];
const limit = 8 * 1024 * 1024; // The same as one transcription upload.
const bucket = (env) => env.FILES ?? env.BUCKET;

export async function clips(req, env, record, turn) {
  const row = await env.DB.prepare(
    "SELECT json_extract(data,'$.kind') AS kind, json_extract(data,'$.removing') AS removing FROM records WHERE id=?",
  )
    .bind(record)
    .first();
  if (row?.kind !== "interview") return missing();
  if (turn === undefined) return req.method === "GET" ? list(env, record) : missing();
  if (req.method === "GET") return play(req, env, record, turn);
  if (req.method !== "PUT") return missing();
  return row.removing ? removing() : store(req, env, record, turn);
}
const removing = () => error(409, "삭제 중인 기록에는 녹음을 저장할 수 없습니다.");

async function list(env, record) {
  const { results } = await env.DB.prepare(
    "SELECT turn, mime, size, seconds FROM interview_clips WHERE record=? ORDER BY turn",
  )
    .bind(record)
    .all();
  return json(results);
}

async function store(req, env, record, turn) {
  const seconds = new URL(req.url).searchParams.get("seconds");
  const mime = req.headers.get("content-type")?.split(";")[0];
  if (turn < 1 || turn > maxTurns || !mimes.includes(mime) || !/^\d{0,4}$/.test(seconds ?? ""))
    return error(400, "녹음 형식을 확인하세요.");
  if (Number(req.headers.get("content-length")) > limit) return error(413, "녹음이 너무 깁니다.");
  const audio = await req.arrayBuffer();
  if (!audio.byteLength) return error(400, "녹음 형식을 확인하세요.");
  if (audio.byteLength > limit) return error(413, "녹음이 너무 깁니다.");
  const files = bucket(env);
  const key = "clips/" + crypto.randomUUID();
  await files.put(key, audio);
  let old, saved;
  try {
    // One transaction: `old` is exactly the recording this one replaces, and nothing
    // is added to an interview whose deletion has started.
    [old, saved] = await env.DB.batch([
      env.DB.prepare("SELECT key FROM interview_clips WHERE record=? AND turn=?").bind(record, turn),
      env.DB.prepare(
        `INSERT INTO interview_clips (record, turn, key, mime, size, seconds)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6 FROM records
        WHERE id=?1 AND json_extract(data,'$.removing') IS NULL
        ON CONFLICT(record, turn) DO UPDATE SET
          key=excluded.key, mime=excluded.mime, size=excluded.size, seconds=excluded.seconds`,
      ).bind(record, turn, key, mime, audio.byteLength, seconds ? Number(seconds) : null),
    ]);
  } finally {
    if (!saved?.meta.changes) await files.delete(key);
  }
  if (!saved.meta.changes) return removing();
  if (old.results.length) await files.delete(old.results[0].key);
  return json({ turn, mime, size: audio.byteLength, seconds: seconds ? Number(seconds) : null });
}

async function play(req, env, record, turn) {
  const clip = await env.DB.prepare(
    "SELECT key, mime, size FROM interview_clips WHERE record=? AND turn=?",
  )
    .bind(record, turn)
    .first();
  if (!clip) return missing();
  const type = { ...headers, "content-type": clip.mime, "accept-ranges": "bytes" };
  // Safari plays audio only when it can request it in parts.
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "") ?? [];
  const files = bucket(env);
  if (!from && !to) {
    const file = await files.get(clip.key);
    if (!file) return missing();
    return new Response(file.body, { headers: { ...type, "content-length": String(clip.size) } });
  }
  const start = from ? Number(from) : Math.max(0, clip.size - Number(to));
  const end = from && to ? Math.min(Number(to), clip.size - 1) : clip.size - 1;
  if (start > end)
    return new Response(null, {
      status: 416,
      headers: { ...type, "content-range": `bytes */${clip.size}` },
    });
  const length = end - start + 1;
  const file = await files.get(clip.key, { range: { offset: start, length } });
  if (!file) return missing();
  return new Response(file.body, {
    status: 206,
    headers: {
      ...type,
      "content-length": String(length),
      "content-range": `bytes ${start}-${end}/${clip.size}`,
    },
  });
}

// Remove every stored recording of an interview record. Called before the record is deleted.
export async function removeClips(env, record) {
  const { results } = await env.DB.prepare("SELECT key FROM interview_clips WHERE record=?").bind(record).all();
  if (results.length) await bucket(env).delete(results.map((row) => row.key));
  await env.DB.prepare("DELETE FROM interview_clips WHERE record=?").bind(record).run();
}
