import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarDays, RefreshCw } from "lucide-react";
import { request, iso } from "./records";
import { usePreferences, useText } from "./Preferences";
import { ask } from "./shared/ui/Confirm";
import { GoogleGuide } from "./GoogleGuide";
import { GoogleOptions, calendarNames } from "./GoogleOptions";
import "./google-calendar.css";
type Text = ReturnType<typeof useText>;
type Remote = { title: string; date: string; time: string; calendar?: string };
export type Status = {
  state: "loading" | "unconfigured" | "disconnected" | "connected" | "reconnect" | "error";
  lastSync?: number;
  partial?: number;
  stale?: boolean;
  plan?: { added: number; updated: number; removed: number; version: string; unknown?: boolean };
  month?: string;
  events: Remote[];
  auto: boolean;
  /** Why the last automatic run failed. */
  autoIssue?: string | null;
  /** The calendars to read. The main one has no name. */
  calendars: { id: string; name?: string }[];
  /** Names of chosen calendars that could not be read. */
  unread: (string | null)[];
};
type Action = "status" | "connect" | "sync" | "disconnect" | "settings";
type Options = { month?: string; auto?: boolean; calendars?: string[] };
export type Act = (action: Action, options?: Options) => Promise<boolean>;
const initial: Status = {
  state: "loading",
  events: [],
  auto: false,
  calendars: [{ id: "primary" }],
  unread: [],
};
const Context = createContext<{
  value: Status;
  busy: string;
  message: string;
  act: Act;
}>({ value: initial, busy: "", message: "", act: async () => false });
function range(month: string) {
  const pivot = new Date(month + "-01T00:00:00Z");
  const day = (offset: number, date: number) =>
    new Date(Date.UTC(pivot.getUTCFullYear(), pivot.getUTCMonth() + offset, date))
      .toISOString()
      .slice(0, 10);
  return [day(-1, 1), day(2, 0)];
}
function counts(plan: Status["plan"], t: Text) {
  if (!plan || plan.unknown)
    return t(
      "이전 전송 내역이 없어 건수를 확인할 수 없습니다.",
      "前回の送信明細がなく件数を確認できません。",
    );
  return t(
    `추가 ${plan.added}건 · 변경 ${plan.updated}건 · 삭제 ${plan.removed}건`,
    `追加${plan.added}件・更新${plan.updated}件・削除${plan.removed}件`,
  );
}
// The same consent covers a single sync and, with `auto`, every later one.
function confirmSync(value: Status, month: string, zone: string, auto: boolean, t: Text) {
  const names = calendarNames(
    value.calendars.map(({ name }) => name),
    t,
  );
  const period = auto
    ? t("이번 달과 앞뒤 한 달", "今月と前後1か月")
    : range(month).join(" – ");
  return ask({
    title: auto
      ? t("5분마다 자동으로 동기화할까요?", "5分ごとに自動で同期しますか？")
      : t("Google 캘린더와 동기화할까요?", "Google カレンダーと同期しますか？"),
    message: [
      auto &&
        t(
          "지금 한 번 동기화하고, 이후에는 서버가 실행되는 동안 5분마다 확인 없이 반복합니다. 언제든지 끌 수 있습니다.",
          "今すぐ1回同期し、その後はサーバーの実行中、5分ごとに確認なしで繰り返します。いつでもオフにできます。",
        ),
      t("가져오기", "取得") +
        ` · ${period} (${zone})\n` +
        (names
          ? t(
              `${names}의 제목과 시간을 플래너에 저장합니다. 이전에 가져온 범위는 교체됩니다.`,
              `${names}の件名と日時をプランナーに保存し、前回の取得範囲を置き換えます。`,
            )
          : t("읽을 캘린더를 선택하지 않았습니다.", "読み込むカレンダーを選択していません。")),
      t(
        `내보내기 · 전체 기간
일정, 진행 중인 공고 마감, 내정 회신 기한의 제목·기업·날짜·시간을 전용 캘린더에 반영합니다. 종료·삭제된 항목의 앱 사본은 제거합니다.`,
        `送信 · 全期間
予定、進行中の求人締切、内定回答期限の件名・企業・日時を専用カレンダーに反映し、終了・削除済みのコピーを削除します。`,
      ),
      t("지난 전송 이후 플래너에서 바뀐 항목", "前回送信後にプランナーで変更された項目") +
        "\n" +
        counts(value.plan, t),
    ]
      .filter(Boolean)
      .join("\n\n"),
    confirm: auto
      ? t("자동 동기화 시작", "自動同期を開始")
      : t("동기화 시작", "同期を開始"),
  });
}
function explain(code: string, t: Text) {
  switch (code) {
    case "stale":
      return t(
        "전송할 항목이 달라졌습니다. 변경 건수를 확인하고 다시 시작하세요.",
        "送信内容が変わりました。件数を確認して再実行してください。",
      );
    case "partial":
      return t("동기화가 중단됐습니다.", "同期が中断されました。");
    case "busy":
      return t(
        "진행 중인 작업이 있습니다. 잠시 후 상태를 확인하세요.",
        "処理中です。しばらくしてから確認してください。",
      );
    case "reconnect":
      return t(
        "Google 권한이 만료되었습니다. 다시 연결하세요.",
        "権限が切れました。再接続してください。",
      );
    case "confirm":
      return t(
        "연결한 계정이나 전용 캘린더가 바뀌었습니다. ‘지금 동기화’로 보낼 내용을 확인하면 이어집니다.",
        "接続したアカウントまたは専用カレンダーが変わりました。「今すぐ同期」で送信内容を確認すると再開します。",
      );
    case "calendars":
      return t(
        "선택한 캘린더를 읽지 못했습니다. 설정에서 읽을 캘린더를 다시 선택하세요.",
        "選択したカレンダーを読み込めません。設定で読み込むカレンダーを選び直してください。",
      );
    case "many":
      return t(
        "가져올 일정이 3,000건을 넘습니다. 설정에서 읽을 캘린더를 줄이세요.",
        "取得する予定が3,000件を超えています。設定で読み込むカレンダーを減らしてください。",
      );
    case "quota":
      return t(
        "Google 요청 한도에 도달했습니다. 잠시 후 다시 시도하세요.",
        "Google のリクエスト上限に達しました。時間をおいて再試行してください。",
      );
    case "conflict":
      return t(
        "참석자 또는 반복 설정이 추가된 앱 일정을 확인하세요.",
        "参加者・繰り返しが設定された予定を確認してください。",
      );
    default:
      return t(
        "처리하지 못했습니다. 연결과 Google 권한을 확인하고 다시 시도하세요.",
        "処理できません。接続と権限を確認して再試行してください。",
      );
  }
}
export function GoogleProvider({ children }: { children: ReactNode }) {
  const [value, update] = useState(initial),
    [busy, working] = useState(""),
    [message, notify] = useState("");
  const t = useText();
  const inFlight = useRef(false);
  const version = useRef(0);
  const pending = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const receive = (status: Status) => update({ ...initial, ...status });

  async function checkStatus(keepMessage = false) {
    if (inFlight.current) {
      pending.current = true;
      return;
    }
    const id = ++version.current;
    try {
      const status: Status = await request("google-calendar/status");
      if (id === version.current) {
        receive(status);
        if (!keepMessage) notify("");
      }
    } catch {
      if (id === version.current) update((old) => ({ ...old, state: "error", stale: true }));
    }
  }
  useEffect(() => {
    const at = new URL(location.href);
    const outcome = at.searchParams.get("calendar");
    if (outcome) {
      at.searchParams.delete("calendar");
      history.replaceState(history.state, "", at);
      if (outcome !== "connected")
        notify(
          outcome === "denied"
            ? t("Google 연결을 취소했습니다.", "接続をキャンセルしました。")
            : t(
                "Google 연결 실패. 리디렉션 주소와 권한을 확인한 뒤 다시 연결하세요.",
                "接続できません。リダイレクト URI と権限を確認してください。",
              ),
        );
    }
    const bus =
      typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("planner-google") : null;
    channel.current = bus;
    const onMessage = (event: MessageEvent) => {
      if (event.data === "disconnect") update({ ...initial, state: "disconnected" });
      void checkStatus();
    };
    const onSave = () => {
      bus?.postMessage("update");
      void checkStatus();
    };
    const visible = () => {
      if (document.hidden) return;
      notify("");
      void checkStatus(true);
    };
    // An external AI tool may have changed records while this window stayed visible.
    const focus = () => void checkStatus(true);
    if (bus) bus.onmessage = onMessage;
    window.addEventListener("planner-saved", onSave);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", visible);
    void checkStatus(!!outcome);
    return () => {
      version.current++;
      bus?.close();
      channel.current = null;
      window.removeEventListener("planner-saved", onSave);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);
  // The schedule runs on the server, so look for its results from time to time.
  useEffect(() => {
    if (!value.auto) return;
    const id = setInterval(() => {
      if (!document.hidden) void checkStatus(true);
    }, 60000);
    return () => clearInterval(id);
  }, [value.auto]);
  const act: Act = async (action, options = {}) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    version.current++;
    notify("");
    const { auto, calendars } = options;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const month = (!auto && options.month) || iso().slice(0, 7);
    try {
      if (action === "sync" && (await confirmSync(value, month, zone, !!auto, t)) !== "confirm")
        return false;
      if (
        action === "disconnect" &&
        (await ask({
          title: t("Google 연결을 해제할까요?", "Google との接続を解除しますか？"),
          message: t(
            "플래너의 연결 정보와 가져온 일정을 지우고 자동 동기화를 끕니다. Google에 있는 캘린더와 일정은 유지됩니다.",
            "プランナーの接続情報と取得済み予定を消し、自動同期をオフにします。Google 上のカレンダーと予定は残ります。",
          ),
          confirm: t("연결 해제", "接続を解除"),
          danger: true,
        })) !== "confirm"
      )
        return false;
      working(action);
      const body =
        action === "sync"
          ? { confirmed: true, version: value.plan?.version, month, zone, auto }
          : action === "settings"
            ? options
            : undefined;
      const result = await request(
        "google-calendar/" + action,
        action === "status" ? "GET" : "POST",
        body && JSON.stringify(body),
      );
      if (action === "connect") {
        const dest = new URL(result.url);
        if (dest.origin !== "https://accounts.google.com" || dest.pathname !== "/o/oauth2/v2/auth")
          throw Error();
        location.assign(dest.href);
        return true;
      }
      receive(result);
      if (action !== "status") channel.current?.postMessage(action);
      if (action === "sync")
        notify(
          auto
            ? t(
                `자동 동기화를 켰습니다 · Google에 ${result.changed}건 변경`,
                `自動同期をオンにしました · Google 側で${result.changed}件変更`,
              )
            : t(
                `동기화 완료 · Google에 ${result.changed}건 변경`,
                `同期完了 · Google 側で${result.changed}件変更`,
              ),
        );
      if (action === "settings")
        notify(
          !calendars
            ? t("자동 동기화를 껐습니다.", "自動同期をオフにしました。")
            : value.auto
              ? t(
                  "저장했습니다. 다음 자동 동기화부터 반영됩니다.",
                  "保存しました。次回の自動同期から反映されます。",
                )
              : t(
                  "저장했습니다. ‘지금 동기화’를 누르면 반영됩니다.",
                  "保存しました。「今すぐ同期」を押すと反映されます。",
                ),
        );
      if (action === "disconnect")
        notify(t("플래너에서 연결을 해제했습니다.", "プランナーから切断しました。"));
      return true;
    } catch (err) {
      const code = (err as Error).message;
      if (code === "reconnect") update({ ...initial, state: "reconnect" });
      if (action === "status") update((previous) => ({ ...previous, stale: true, state: "error" }));
      if (["stale", "partial", "reconnect"].includes(code)) {
        const latest = await request("google-calendar/status").catch(() => undefined);
        if (latest) receive(latest);
        channel.current?.postMessage("update");
      }
      notify(explain(code, t));
      return false;
    } finally {
      working("");
      inFlight.current = false;
      if (pending.current) {
        pending.current = false;
        void checkStatus(true);
      }
    }
  };
  return <Context.Provider value={{ value, busy, act, message }}>{children}</Context.Provider>;
}
export function useGoogleState() {
  return useContext(Context).value.state;
}
export function useGoogleEvents() {
  return useContext(Context).value.events;
}
export function CalendarControls({
  settings = false,
  date = iso(),
}: {
  settings?: boolean;
  date?: string;
}) {
  const { value, busy, act, message } = useContext(Context);
  const { prefs } = usePreferences();
  const t = useText();
  const state = value.state;
  const labels = {
    loading: t("연결 확인 중…", "接続確認中…"),
    unconfigured: t("설정 필요", "設定が必要"),
    disconnected: t("연결 안 됨", "未接続"),
    connected: t("연결됨", "接続済み"),
    reconnect: t("재연결 필요", "再接続が必要"),
    error: t("확인 실패", "確認できません"),
  };
  const imported = value.month && range(value.month);
  const plan = value.plan;
  const pending = plan && !plan.unknown && plan.added + plan.updated + plan.removed;
  const linked = state === "connected";
  const needsAccount = state === "disconnected" || state === "reconnect";
  return (
    <section
      id={settings ? "calendar" : undefined}
      tabIndex={settings ? -1 : undefined}
      className={settings ? "paper google-settings" : "google-strip"}
      aria-label={t("Google 캘린더", "Google カレンダー")}
    >
      <div className="google-line">
        <div className="google-title">
          <CalendarDays size={17} />
          <b>{t("Google 캘린더", "Google カレンダー")}</b>
          <span className={linked ? "tag google-ok" : "tag"}>{labels[state]}</span>
        </div>
        <div className="google-actions">
          {settings && needsAccount && (
            <button className="primary" disabled={!!busy} onClick={() => act("connect")}>
              {state === "reconnect"
                ? t("다시 연결", "再接続")
                : t("Google 캘린더 연결", "Google カレンダーを接続")}
            </button>
          )}
          {!settings && !linked && state !== "loading" && (
            <a className="link" href="/settings?section=calendar">
              {t("연결 방법", "接続方法")}
            </a>
          )}
          {(settings || state === "error") && (
            <button className="link" disabled={!!busy} onClick={() => act("status")}>
              {t("연결 상태 확인", "接続状態を確認")}
            </button>
          )}
          <button
            className="soft"
            aria-busy={busy === "sync"}
            disabled={!linked || !!busy}
            onClick={() => act("sync", { month: date.slice(0, 7) })}
          >
            <RefreshCw size={15} />
            {busy === "sync" ? t("동기화 중…", "同期中…") : t("지금 동기화", "今すぐ同期")}
          </button>
          {settings && (linked || state === "reconnect") && (
            <button className="link" disabled={!!busy} onClick={() => act("disconnect")}>
              {t("연결 해제", "接続を解除")}
            </button>
          )}
        </div>
      </div>
      {(linked || value.stale) && (
        <small>
          {[
            value.lastSync
              ? t("마지막 동기화", "最終同期") +
                " " +
                new Date(value.lastSync).toLocaleString(prefs.ja ? "ja-JP" : "ko-KR")
              : linked && t("아직 동기화하지 않았습니다.", "まだ同期していません。"),
            value.lastSync && imported && imported.join(" – "),
            !settings && value.auto && t("5분마다 자동 동기화", "5分ごとに自動同期"),
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
      )}
      {linked && !!value.partial && (
        <p className="google-pending">
          {t(
            `직전 동기화에서 ${value.partial}건만 반영됐습니다. 다시 동기화하면 남은 변경을 확인합니다.`,
            `前回は${value.partial}件のみ反映されました。再同期で残りの変更を確認します。`,
          )}
        </p>
      )}
      {linked && !value.partial && !!pending && (
        <p className="google-pending">
          {t(
            `플래너에 저장됨 · Google 미반영 ${pending}건`,
            `プランナーに保存済み · Google 未反映${pending}件`,
          )}
        </p>
      )}
      {linked && imported && (date < imported[0] || date > imported[1]) && (
        <p className="google-pending">
          {t("Google에서 가져오지 않은 기간입니다.", "Google から取得していない期間です。")}
        </p>
      )}
      {linked && value.unread.length > 0 && (
        <p className="google-pending">
          {t("읽지 못한 캘린더", "読み込めなかったカレンダー") +
            " · " +
            calendarNames(value.unread, t) +
            t(" · 이전에 가져온 일정을 표시합니다.", " · 前回取得した予定を表示しています。")}
        </p>
      )}
      {linked && value.auto && value.autoIssue && value.autoIssue !== "partial" && (
        <p className="google-pending">
          {t("자동 동기화 실패", "自動同期に失敗") +
            " · " +
            (value.autoIssue === "google"
              ? t(
                  "Google 캘린더에 접근하지 못했습니다. 5분 뒤 다시 시도합니다.",
                  "Google カレンダーにアクセスできませんでした。5分後に再試行します。",
                )
              : explain(value.autoIssue, t))}
        </p>
      )}
      {settings && state === "reconnect" && value.auto && (
        <p className="google-pending">
          {t("다시 연결하면 자동 동기화도 이어집니다.", "再接続すると自動同期も再開します。")}
        </p>
      )}
      {value.stale && (
        <p className="google-pending">
          {value.lastSync
            ? t(
                "연결 확인 실패 · 마지막으로 가져온 일정을 표시합니다.",
                "接続確認に失敗しました。前回取得した予定を表示しています。",
              )
            : t("연결 상태를 확인하지 못했습니다.", "接続状態を確認できませんでした。")}
        </p>
      )}
      <div role="status">{message}</div>
      {settings && linked && <GoogleOptions value={value} busy={!!busy} act={act} />}
      {settings && <GoogleGuide />}
    </section>
  );
}
