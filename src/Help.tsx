import { useState, useRef, type MouseEvent } from "react";
import { ArrowRight, CircleHelp, X } from "lucide-react";
import { useText } from "./Preferences";
import { useSession } from "./Start";
import { workspaceGroupTitles, type WorkspaceGroup } from "./shared/config/workspace-navigation";
import type { InterviewKeyState } from "./InterviewSetup";
import { useGoogleState } from "./GoogleCalendar";
import { canLeave } from "./shared/lib/navigation";
import "./help.css";
type Page = WorkspaceGroup | "login";
export function Help({
  page,
  view,
  keyState,
}: {
  page: Page;
  keyState?: InterviewKeyState;
  view?: "job" | "event" | "directory";
}) {
  const t = useText();
  const { mode } = useSession();
  const access = mode === "access";
  const google = useGoogleState();
  const [topic, select] = useState<Page | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const titles = {
    login: access ? t("소유자 로그인", "オーナーログイン") : t("시작 화면", "開始画面"),
    ...workspaceGroupTitles,
  };
  async function openSettings(event: MouseEvent<HTMLAnchorElement>) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const link = event.currentTarget;
    link.closest("dialog")?.close();
    if (await canLeave()) location.assign(link.href);
  }
  const manual: Record<Page, string[]> = {
    login: access
      ? [
          t(
            "Cloudflare Access에 허용된 소유자 계정으로 로그인하면 플래너가 바로 열립니다. 허용되지 않은 계정은 접근이 거부됩니다.",
            "Cloudflare Access で許可されたオーナーのアカウントでログインすると、プランナーがそのまま開きます。許可されていないアカウントは拒否されます。",
          ),
          t(
            "사이드 메뉴 아래의 계정에서 화면 모드를 바꾸거나 로그아웃할 수 있습니다. 로그아웃해도 저장한 기록은 유지됩니다.",
            "サイドメニュー下部のアカウントから表示モードの変更やログアウトができます。ログアウトしても保存済みの記録は残ります。",
          ),
        ]
      : [
          t(
            "표시 언어를 고르고 ‘이 기기의 플래너 열기’를 누르세요. 이 기기를 사용할 수 있는 사람은 계정 인증 없이 기록을 볼 수 있습니다.",
            "表示言語を選び「この端末のプランナーを開く」を押します。この端末を利用できる人は本人確認なしで記録を閲覧できます。",
          ),
          t(
            "사이드 메뉴 아래의 계정에서 화면 모드를 바꾸거나 세션을 종료하세요. 세션을 종료해도 기기에 저장한 기록은 유지됩니다.",
            "サイドメニュー下部のアカウントから表示モードの変更やセッションの終了ができます。終了しても保存済みの記録は残ります。",
          ),
        ],
    home: [
      t(
        "달력에서 날짜를 선택하고 일정 카드의 +를 누르세요. 날짜 옆 ‘오늘’로 돌아올 수 있습니다.",
        "日付を選び、予定の＋から登録します。「今日」で本日に戻ります。",
      ),
      t(
        "왼쪽 원을 눌러 할 일을 완료하세요. 공고 마감을 완료해도 지원 단계는 유지됩니다. 연결된 면접을 완료하면 공고를 결과 대기로 바꿀 수 있습니다.",
        "左の丸でタスクを完了にします。求人の締切を完了にしても選考段階は変わりません。求人に紐づく面接の完了後は、結果待ちに変更できます。",
      ),
      t(
        "일정 조정 중인 면접은 ‘날짜 지정’으로 예약하세요. 지원 현황 숫자를 누르면 해당 단계의 공고를 볼 수 있습니다.",
        "日程調整中の面接は「日程設定」から登録できます。応募状況の数字を押すと、その段階の求人を確認できます。",
      ),
    ],
    documents: [
      t(
        "분석 추가에서 강점·경험·지원 동기 등 주제를 고르고 제목과 내용을 저장하세요.",
        "分析を追加し、強み・経験・志望動機などの分類、タイトルと内容を保存します。",
      ),
      t(
        "카드를 눌러 수정하거나 분류와 검색으로 면접에서 쓸 사례를 찾으세요.",
        "カードから編集し、検索と分類で面接に使う経験を探します。",
      ),
    ],
    applications: [
      t(
        "칸반에서 카드의 단계를 고르거나 원하는 열로 끌어 옮기세요. ‘단계별 목록’을 켜면 세로로 볼 수 있습니다. 종료한 공고는 ‘종료 표시’를 켜고 공고를 열어 지원 단계를 변경하세요.",
        "カンバンではカードで段階を選ぶか、移動先の列へドラッグします。「段階別リスト」をオンにすると縦に並びます。終了した求人は「終了を表示」をオンにし、求人を開いて選考段階を変更します。",
      ),
      t(
        "월간·주간 캘린더에서 날짜를 선택해 일정을 추가하세요. 관련 공고를 선택하면 면접과 직무가 연결됩니다. Google에서 가져온 일정은 읽기 전용입니다.",
        "月間・週間カレンダーで日付を選んで予定を追加します。関連する求人を選ぶと面接と職種を紐づけられます。Google から取り込んだ予定は読み取り専用です。",
      ),
      t(
        "기업·공고 · 기업을 추가한 뒤 기업 옆 +로 직무별 공고를 추가하세요. 한 기업에서 여러 직무에 지원해도 따로 관리할 수 있습니다.",
        "企業・求人では企業の＋から求人を追加できます。同じ企業の複数の職種を個別に管理できます。",
      ),
      t(
        "저장한 공고를 열면 지원 단계 아래에 준비 체크리스트가 있습니다. 단계와 면접 차수마다 따로 체크하고 저장하세요.",
        "保存した求人を開くと、選考段階の下に準備チェックリストがあります。段階や面接の回ごとにチェックして保存します。",
      ),
    ],
    interviews: [
      t(
        "면접 길이(5문항 또는 30·60·90분), 언어와 직무를 고르고 전송 및 과금에 동의한 뒤 AI 면접을 시작하세요. 카메라는 선택 사항입니다.",
        "面接の長さ（5問または30・60・90分）、言語と職種を選び、送信と料金に同意して AI 面接を開始します。カメラは任意です。",
      ),
      t(
        "AI 질문을 끝까지 듣고 ‘답변 시작’을 눌러 말하세요. ‘답변 마치기’를 누르거나 2분이 지나면 음성이 전송됩니다. 종료 후 저장한 문답과 피드백, 답변 녹음은 ‘저장 기록’에서 다시 보고 들을 수 있습니다.",
        "質問を聞き終えてから「回答を開始」で話します。「回答を終了」または2分経過で音声を送信します。終了後に保存した回答とフィードバック、録音は「保存した記録」から確認できます。",
      ),
      t(
        "‘공고 분석’에서 공고를 고르고 ‘AI 분석’을 누르면 기업이 기대하는 역량, 어필할 경험, 예상 질문과 역질문을 정리합니다. 자기분석을 먼저 저장해 두면 내 경험과 연결해 줍니다.",
        "「求人分析」で求人を選び「AI分析」を押すと、企業が求めていること、アピールできる経験、想定質問と逆質問を整理します。先に自己分析を保存しておくと、自分の経験と結び付けて整理できます。",
      ),
    ],
    references: [
      t(
        "자료 추가에서 문서 분류와 제목을 입력하고 파일을 첨부합니다. 기록당 한 개, 최대 32MB입니다.",
        "資料の追加で分類とタイトルを指定し、1件につき1ファイル、最大32MBまで添付できます。",
      ),
      t(
        "이력서와 직무경력서는 저장 후 다시 열어 원본 또는 PDF로 받으세요. DOCX는 본문만 변환하므로 제출 전 확인하세요.",
        "履歴書と職務経歴書は保存後に原本または PDF を取得できます。DOCX は本文のみのため提出前に確認してください。",
      ),
    ],
    settings: [
      t(
        "표시 언어와 한국·일본 휴일을 선택하면 이 브라우저에 저장됩니다. Google 연결은 선택 사항입니다.",
        "表示言語と日韓の祝日設定はこのブラウザーに保存されます。Google 接続は任意です。",
      ),
      access
        ? t(
            "Google 캘린더를 연결한 뒤 ‘캘린더 선택’에서 읽을 캘린더를 10개까지 고르세요. ‘5분마다 자동 동기화’를 켜면 브라우저를 닫아도 5분마다 플래너와 Google의 변경이 자동으로 반영됩니다.",
            "Google カレンダーの接続後、「カレンダーを選択」で読み込むカレンダーを10件まで選べます。「5分ごとに自動同期」をオンにすると、ブラウザーを閉じていても5分ごとにプランナーと Google の変更が自動で反映されます。",
          )
        : t(
            "Google 캘린더를 연결한 뒤 ‘캘린더 선택’에서 읽을 캘린더를 10개까지 고르세요. ‘5분마다 자동 동기화’를 켜면 서버가 실행되는 동안 플래너와 Google의 변경이 자동으로 반영됩니다.",
            "Google カレンダーの接続後、「カレンダーを選択」で読み込むカレンダーを10件まで選べます。「5分ごとに自動同期」をオンにすると、サーバーの実行中はプランナーと Google の変更が自動で反映されます。",
          ),
      access
        ? t(
            "‘외부 AI 도구 연결’에서 연결 토큰을 만들고 Cloudflare Access 서비스 토큰과 함께 Claude Code나 Codex에 등록하면 AI와 대화하면서 기록을 찾고, 추가하고, 수정할 수 있습니다. 기록을 삭제할 수는 없습니다.",
            "「外部AIツールの接続」で接続トークンを作成し、Cloudflare Access のサービストークンと一緒に Claude Code や Codex に登録すると、AI との会話で記録を検索・追加・変更できます。記録の削除はできません。",
          )
        : t(
            "‘외부 AI 도구 연결’에서 이 컴퓨터의 Claude Code나 Codex를 연결하면 AI와 대화하면서 기록을 찾고, 추가하고, 수정할 수 있습니다. 서버가 실행되는 동안에만 작동하며, 기록을 삭제할 수는 없습니다.",
            "「外部AIツールの接続」でこのパソコンの Claude Code や Codex を接続すると、AI との会話で記録を検索・追加・変更できます。サーバーの実行中だけ使え、記録の削除はできません。",
          ),
      access
        ? t(
            "화면 모드는 설정과 계정 메뉴에서 바꿀 수 있습니다. 계정 메뉴에서 로그아웃해도 Google 연동과 외부 AI 도구 연결은 유지됩니다. 중단하려면 각각 연결을 해제하세요.",
            "表示モードは設定とアカウントメニューから変更できます。ログアウトしても Google 連携と外部AIツールの接続は続くため、停止するにはそれぞれの接続を解除してください。",
          )
        : t(
            "화면 모드는 설정과 계정 메뉴에서 바꿀 수 있습니다. 계정 메뉴에서 세션을 종료해도 Google 연동과 외부 AI 도구 연결은 유지됩니다. 중단하려면 각각 연결을 해제하세요.",
            "表示モードは設定とアカウントメニューから変更できます。セッションを終了しても Google 連携と外部AIツールの接続は続くため、停止するにはそれぞれの接続を解除してください。",
          ),
    ],
  };
  const first =
    topic === "applications" && view === "event"
      ? 1
      : topic === "applications" && view === "directory"
        ? 2
        : 0;
  return (
    <>
      <button
        className="help-open"
        ref={trigger}
        aria-label={t("도움말", "ヘルプ")}
        title={t("도움말", "ヘルプ")}
        aria-haspopup="dialog"
        onClick={() => select(page)}
      >
        <CircleHelp size={18} />
        <span>{t("도움말", "ヘルプ")}</span>
      </button>
      {topic && (
        <dialog
          className="help-modal"
          aria-labelledby="manual-title"
          ref={(node) => {
            if (node && !node.open) node.showModal();
          }}
          onClose={() => {
            select(null);
            trigger.current?.focus();
          }}
        >
          <div className="bar">
            <h2 id="manual-title">
              {t(titles[topic])}
              {t(" 사용 방법", "の使い方")}
            </h2>
            <button
              className="icon-button"
              aria-label={t("닫기")}
              onClick={(e) => e.currentTarget.closest("dialog")?.close()}
            >
              <X size={19} />
            </button>
          </div>
          <div className="help-body">
            <nav aria-label={t("화면별 설명서", "画面別ガイド")}>
              {(Object.keys(titles) as Page[]).map((k) => (
                <button
                  key={k}
                  aria-pressed={k === topic}
                  onClick={(e) => {
                    select(k);
                    e.currentTarget.closest("dialog")?.scrollTo(0, 0);
                  }}
                >
                  {t(titles[k])}
                </button>
              ))}
            </nav>
            <ol>
              {[first, ...manual[topic].map((_, i) => i).filter((i) => i !== first)].map((i) => (
                <li key={i}>{manual[topic][i]}</li>
              ))}
            </ol>
            <div className="help-links">
              {(topic === "applications" || topic === "settings" || topic === "home") && (
                <a className="link" href="/settings?section=calendar" onClick={openSettings}>
                  {t("Google 캘린더 설정", "Google カレンダーの設定")}
                  {google === "connected"
                    ? t(" · 연결됨", " · 接続済み")
                    : google === "reconnect"
                      ? t(" · 재연결 필요", " · 再接続が必要")
                      : google === "unconfigured"
                        ? t(" · 설정 필요", " · 設定が必要")
                        : null}
                  <ArrowRight size={16} aria-hidden />
                </a>
              )}
              {(topic === "interviews" || topic === "settings") && (
                <a className="link" href="/settings?section=interview" onClick={openSettings}>
                  {t("모의 면접 설정", "模擬面接の設定")}
                  {keyState === "ready"
                    ? t(" · 키 등록됨", " · キー設定済み")
                    : keyState === "missing"
                      ? t(" · 키 필요", " · キーが必要")
                      : keyState === "error"
                        ? t(" · 확인 실패", " · 確認できません")
                        : null}
                  <ArrowRight size={16} aria-hidden />
                </a>
              )}
              {topic === "settings" && (
                <a className="link" href="/settings?section=tools" onClick={openSettings}>
                  {t("외부 AI 도구 연결", "外部AIツールの接続")}
                  <ArrowRight size={16} aria-hidden />
                </a>
              )}
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
