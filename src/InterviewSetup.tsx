import { KeyRound, RefreshCw } from "lucide-react";
import { useText } from "./Preferences";
import { useSession } from "./Start";
import { ExternalLink } from "./shared/ui/ExternalLink";

export type InterviewKeyState = "loading" | "ready" | "missing" | "error";
type Props = {
  state: InterviewKeyState;
  retry: () => void;
};

export function InterviewSetup({ state, retry }: Props) {
  const t = useText();
  const { mode } = useSession();
  const access = mode === "access";
  const status = {
    loading: t(
      "키 등록 여부를 확인하고 있습니다.",
      "キーの設定状況を確認しています。",
    ),
    ready: t(
      "키 등록됨 · 첫 요청에서 유효성을 확인합니다.",
      "キー設定済み・初回リクエスト時に有効性を確認します。",
    ),
    missing: access
      ? t(
          "AI 면접과 공고 분석을 사용하려면 서버에 키를 등록하세요.",
          "AI面接と求人分析を使うにはサーバーにキーを設定してください。",
        )
      : t(
          "AI 면접과 공고 분석을 사용하려면 이 기기에 키를 등록하세요.",
          "AI面接と求人分析を使うにはこの端末にキーを設定してください。",
        ),
    error: t(
      "키 등록 여부를 확인하지 못했습니다.",
      "キーの設定状況を確認できませんでした。",
    ),
  };

  return (
    <section
      className="paper setup interview-setup"
      aria-labelledby="interview-setup-title"
    >
      <h2 className="flex" id="interview-setup-title">
        <KeyRound size={19} className="setup-icon" aria-hidden />
        {t("모의 면접 설정", "模擬面接の設定")}
      </h2>
      <p role={state === "error" ? "alert" : "status"}>{status[state]}</p>
      <p>
        {t(
          "면접에는 마이크와 음성 재생이 필요합니다. 카메라는 선택 사항이며 저장 기록은 키 없이도 열 수 있습니다.",
          "面接にはマイクと音声再生が必要です。カメラは任意です。保存した記録はキーがなくても開けます。",
        )}
      </p>
      {state !== "ready" && state !== "loading" && (
        <ol>
          <li>
            <ExternalLink href="https://platform.openai.com/api-keys">
              OpenAI API Keys
            </ExternalLink>
            {t(
              "에서 키를 발급합니다. API 사용료가 발생합니다.",
              " でキーを作成します。APIの利用には料金が発生します。",
            )}
          </li>
          {access ? (
            <>
              <li>
                {t(
                  "Cloudflare Worker의 Settings → Variables and Secrets에서 ",
                  "Cloudflare Worker の Settings → Variables and Secrets で ",
                )}
                <code>OPENAI_API_KEY</code>
                {t(
                  "를 Secret으로 등록하거나 ",
                  " を Secret として設定するか、",
                )}
                <code>wrangler secret put OPENAI_API_KEY</code>
                {t(
                  "를 실행하세요. 키는 공유하거나 커밋하지 마세요.",
                  " を実行してください。キーは共有・コミットしないでください。",
                )}
              </li>
              <li>
                {t(
                  "적용 후 아래 ‘등록 여부 다시 확인’을 누르세요.",
                  "反映後に下の「設定状況を再確認」を押します。",
                )}
              </li>
            </>
          ) : (
            <>
              <li>
                {t("프로젝트 폴더의 ", "プロジェクト直下の ")}
                <code>.dev.vars</code>
                {t("에 ", " に ")}
                <code>OPENAI_API_KEY</code>
                {t(
                  " 값을 설정하세요. 키나 파일을 공유하지 마세요.",
                  " を設定してください。キーやファイルを共有しないでください。",
                )}
              </li>
              <li>
                <code>npm start</code>
                {t(
                  "로 로컬 서버를 다시 시작한 뒤 등록 여부를 확인하세요.",
                  " でローカルサーバーを再起動してから設定状況を確認します。",
                )}
              </li>
            </>
          )}
        </ol>
      )}
      <button className="soft" disabled={state === "loading"} onClick={retry}>
        <RefreshCw size={16} aria-hidden />
        {t("등록 여부 다시 확인", "設定状況を再確認")}
      </button>
    </section>
  );
}
