export type Turn = { question: string; answer: string };
export type Prompt = { question: string };
export type Review = { feedback: string; reply: string };
type Content = Record<string, unknown> | FormData;

/** What to do about a failed OpenAI request, or undefined when nobody knows. */
export function aiFailure(code: string | undefined, t: (ko: string, ja: string) => string) {
  switch (code) {
    case "unconfigured":
      return t("OpenAI 키를 먼저 등록하세요.", "先に OpenAI キーを設定してください。");
    case "credentials":
      return t(
        "OpenAI 키와 모델 사용 권한을 확인하세요.",
        "OpenAI キーとモデルの権限を確認してください。",
      );
    case "limit":
      return t(
        "요청 한도에 도달했습니다. 결제 상태를 확인하거나 잠시 후 다시 시도하세요.",
        "利用上限です。支払い状況を確認するか時間をおいてください。",
      );
  }
}

export async function panelRequest(
  action: "question" | "review" | "transcribe" | "speech",
  data: Content,
  signal: AbortSignal,
) {
  const form = data instanceof FormData;
  const body = form ? data : JSON.stringify({ ...data, consent: true });
  const post = () =>
    fetch("/api/panel/" + action, {
      method: "POST",
      body,
      signal,
      headers: form ? {} : { "Content-Type": "application/json" },
    });
  const response = await post();
  if (response.status === 401)
    window.dispatchEvent(new Event("planner-expired"));
  if (!response.ok) {
    const err = await response.json().catch(() => null);
    throw Error(err?.code || "provider");
  }
  if (action === "speech") {
    if (!response.headers.get("content-type")?.includes("audio/"))
      throw Error("audio");
    return response.blob();
  }
  return response.json();
}
