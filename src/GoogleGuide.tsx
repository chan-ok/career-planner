import { CopyField } from "./shared/ui/CopyField";
import { ExternalLink } from "./shared/ui/ExternalLink";
import { useText } from "./Preferences";
export function GoogleGuide() {
  const t = useText();
  return (
    <section className="setup google-guide">
      <h2>{t("Google 캘린더 연결 방법", "Google カレンダーの接続方法")}</h2>
      <p>
        {t(
          "선택 기능입니다. 플래너를 여는 것과 별도로 Google 계정의 권한을 허용합니다.",
          "任意の機能です。プランナーを開く操作とは別に Google アカウントへのアクセスを許可します。",
        )}
      </p>
      <ol>
        <li>
          <b>{t("Google Calendar API 사용 설정", "Google Calendar API を有効にする")}</b>
          <p>
            <ExternalLink href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com">
              Google Cloud Console
            </ExternalLink>
            {t(
              "에서 본인 프로젝트를 선택하고 API를 사용 설정하세요. Google Auth Platform에서 앱 이름과 대상을 설정한 뒤, 테스트 중이면 본인 계정을 테스트 사용자에 추가하세요.",
              " でプロジェクトを選び API を有効にします。Google Auth Platform でアプリ名と対象を設定し、テスト中なら自分をテストユーザーに追加します。",
            )}
          </p>
        </li>
        <li>
          <b>{t("OAuth 클라이언트 만들기", "OAuth クライアントを作成")}</b>
          <p>
            <ExternalLink href="https://console.cloud.google.com/auth/clients">
              {t("클라이언트", "クライアント")}
            </ExternalLink>
            {t(
              "에서 웹 애플리케이션을 선택합니다. 승인된 리디렉션 URI에 아래 주소를 그대로 등록하세요.",
              " でウェブアプリケーションを選び、承認済みのリダイレクト URI に以下を登録します。",
            )}
          </p>
          <CopyField
            value={location.origin + "/api/google-calendar/callback"}
            label={t("주소 복사", "アドレスをコピー")}
          />
        </li>
        <li>
          <b>{t("서버에만 인증 정보 저장", "認証情報をサーバーに保存")}</b>
          <p>
            {t(
              "로컬 실행은 프로젝트의 .dev.vars에 아래 두 값을 설정하고 npm start를 다시 실행하세요. Cloudflare 배포 시에는 Worker의 Settings → Variables and Secrets에서 같은 이름의 Secret으로 등록합니다.",
              "ローカルでは .dev.vars に次の2項目を設定し npm start を再実行します。Cloudflare では Worker の Settings → Variables and Secrets に同名の Secret として設定します。",
            )}
          </p>
          <div className="copy-field">
            <code>
              GOOGLE_CLIENT_ID
              <br />
              GOOGLE_CLIENT_SECRET
            </code>
          </div>
          <p>
            {t(
              "키나 .dev.vars 파일은 공유하거나 커밋하지 마세요.",
              "キーや .dev.vars は共有・コミットしないでください。",
            )}
          </p>
        </li>
        <li>
          <b>{t("계정 연결 후 동기화", "アカウントを接続して同期")}</b>
          <p>
            {t(
              "설정에서 Google 캘린더 연결을 누르고 권한을 허용하세요. 연결됨 표시 후 ‘지금 동기화’를 누르면 전용 캘린더에 플래너 일정, 진행 중인 공고 마감과 내정 회신 기한을 보내고, Google 캘린더의 일정은 읽기 전용으로 표시합니다.",
              "設定で Google カレンダーを接続し、権限を許可します。接続後に「今すぐ同期」を押すと、予定、進行中の求人締切、内定回答期限を専用カレンダーに送り、Google カレンダーの予定を読み取り専用で表示します。",
            )}
          </p>
          <p>
            {t(
              "처음에는 기본 캘린더만 읽습니다. 다른 캘린더도 읽으려면 ‘캘린더 선택’에서 고르고, 매번 누르지 않으려면 ‘5분마다 자동 동기화’를 켜세요.",
              "最初はメインカレンダーだけを読み込みます。ほかのカレンダーは「カレンダーを選択」で追加し、自動で同期する場合は「5分ごとに自動同期」をオンにします。",
            )}
          </p>
        </li>
      </ol>
    </section>
  );
}
