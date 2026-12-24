// Shared OpenAI requests. Never expose provider errors or the key to the browser.
export const headers = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
};
export const json = (value, status = 200) => Response.json(value, { status, headers });
export const bad = () => json({ code: "invalid" }, 400);
export const languages = { ko: "Korean", ja: "Japanese" };
export const known = (language) => typeof language === "string" && Object.hasOwn(languages, language);

export async function post(path, key, body, timeout = 42000) {
  const form = body instanceof FormData;
  const res = await fetch("https://api.openai.com/v1/" + path, {
    method: "POST",
    redirect: "manual",
    headers: {
      authorization: "Bearer " + key,
      ...(form ? {} : { "content-type": "application/json" }),
    },
    body: form ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(String(res.status));
  }
  return res.json();
}

/** Text in the shape of `schema`. Callers still check the length of every field. */
export async function respond(key, name, schema, request, timeout) {
  const result = await post(
    "responses",
    key,
    {
      model: "gpt-5.4-mini",
      store: false,
      ...request,
      text: { format: { type: "json_schema", name, strict: true, schema } },
    },
    timeout,
  );
  if (result.status !== "completed") throw Error();
  const message = result.output.find((row) => row.type === "message");
  return JSON.parse(message.content.find((c) => c.type === "output_text").text);
}

export function failure(e) {
  if (e.message === "429") return json({ code: "limit" }, 429);
  if (["401", "403"].includes(e.message)) return json({ code: "credentials" }, 502);
  return json({ code: "provider" }, 502);
}
