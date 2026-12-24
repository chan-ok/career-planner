import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowRight, Monitor, LogOut, ShieldCheck } from "lucide-react";
import { LanguagePicker, useText } from "./Preferences";
import { canLeave } from "./shared/lib/navigation";
import { clearListState } from "./useListState";
import { Help } from "./Help";
import "./start.css";

export type SessionInfo = { mode: "local" | "access"; email?: string };
type AccessIssue = "" | "forbidden" | "misconfigured" | "unavailable";

const SessionContext = createContext<SessionInfo>({ mode: "local" });
export function useSession() {
  return useContext(SessionContext);
}

const key = "planner.preview.active";
const accessLogout = "/cdn-cgi/access/logout";
const likelyAccess = () =>
  location.protocol === "https:" && !["127.0.0.1", "localhost"].includes(location.hostname);

function remembered() {
  try {
    return sessionStorage.getItem(key) === "yes";
  } catch {
    return false;
  }
}
function remember(active: boolean) {
  try {
    if (active) sessionStorage.setItem(key, "yes");
    else sessionStorage.removeItem(key);
  } catch {
    /* sign in again on refresh when storage is blocked */
  }
}

export function Start({ children }: { children: ReactNode }) {
  const t = useText();
  const [session, setSession] = useState<SessionInfo>(() => ({
    mode: likelyAccess() ? "access" : "local",
  }));
  const [state, set] = useState<"checking" | "out" | "entering" | "in">(() =>
    remembered() || likelyAccess() ? "checking" : "out",
  );
  const [error, warn] = useState(false);
  const [expired, setExpired] = useState(false);
  const [accessIssue, setAccessIssue] = useState<AccessIssue>("");
  const attempt = useRef(0);

  async function verifySession(showChecking = false) {
    const turn = ++attempt.current;
    if (showChecking) set("checking");
    warn(false);
    try {
      const r = await fetch("/api/session", { cache: "no-store" });
      if (turn !== attempt.current) return;
      const isJson = r.headers.get("content-type")?.includes("application/json");
      const body = isJson ? await r.json() : null;
      if (turn !== attempt.current) return;
      if (body?.mode === "access") {
        if (r.ok && body.email) {
          setSession({ mode: "access", email: body.email });
          setAccessIssue("");
          setExpired(false);
          set("in");
          return;
        }
        setSession({ mode: "access" });
        setAccessIssue(
          body.code === "forbidden"
            ? "forbidden"
            : body.code === "misconfigured"
              ? "misconfigured"
              : r.status >= 500
                ? "unavailable"
                : "",
        );
        set("out");
        return;
      }
      if (!r.ok && r.status !== 401) throw Error();
      setSession({ mode: "local" });
      setAccessIssue("");
      const active = r.ok && body?.local === true;
      if (active && remembered()) set("in");
      else {
        if (remembered()) {
          remember(false);
          clearListState();
          setExpired(true);
        }
        set("out");
      }
    } catch {
      if (turn !== attempt.current) return;
      if (likelyAccess()) setAccessIssue("unavailable");
      warn(true);
      set("out");
    }
  }

  useEffect(() => {
    const reset = () => {
      attempt.current++;
      remember(false);
      clearListState();
      setExpired(true);
      set("out");
    };
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("planner-session")
        : null;
    if (channel) channel.onmessage = reset;
    window.addEventListener("planner-expired", reset);
    if (remembered() || likelyAccess()) void verifySession();
    return () => {
      attempt.current++;
      channel?.close();
      window.removeEventListener("planner-expired", reset);
    };
  }, []);

  async function enter() {
    attempt.current++;
    warn(false);
    setExpired(false);
    set("entering");
    try {
      const r = await fetch("/api/session", { method: "POST" });
      const body = await r.json().catch(() => null);
      if (body?.mode === "access") {
        await verifySession(true);
        return;
      }
      if (!r.ok || !body?.local) throw Error();
      setSession({ mode: "local" });
      remember(true);
      set("in");
    } catch {
      warn(true);
      set("out");
    }
  }

  const access = session.mode === "access";
  return (
    <SessionContext.Provider value={session}>
      {state === "in" ? (
        children
      ) : state === "checking" ? (
        <div className="start-check" role="status">
          <img src="/mark.svg" alt="" width="52" />
          {t("세션 확인 중…", "セッションの確認中…")}
        </div>
      ) : (
        <main className="start-screen">
          <header>
            <div>
              <img src="/mark.svg" width="36" height="36" alt="" />
              {t("캐리어 플래너")}
            </div>
            <Help page="login" />
          </header>
          <div className="start-card">
            <section className="start-art" aria-hidden="true">
              <p>CAREER PLANNER</p>
              <h2>
                {t("오늘의 준비부터", "今日の準備から")}
                <br />
                {t("다음 커리어까지.", "次のキャリアへ。")}
              </h2>
              <svg viewBox="0 0 520 360" preserveAspectRatio="xMidYMax slice">
                <circle cx="372" cy="106" r="54" fill="#ffdeb0" />
                <path
                  d="M0 184L70 151 116 161 210 141 330 182 446 157 520 161V360H0"
                  fill="#539ba8"
                />
                <path d="M0 185Q130 169 236 189T520 179V360H0" fill="#167e99" />
                <path d="M0 237Q145 201 296 220T520 201V360H0" fill="#126080" />
                <path d="M0 275Q125 237 270 267T520 230V360H0" fill="#0b4469" />
                <g stroke="#ffedcb" strokeWidth="4" strokeLinecap="round">
                  <path d="M354 196h40m-58 9h75m-53 10h24m-34 12h44m-38 14h22" />
                </g>
                <g fill="#fffcf4">
                  <path d="M195 217V59L90 217Q136 199 195 217" />
                  <path fill="#81e9e1" d="M204 94V218L279 218Q234 168 204 94" />
                  <path d="M77 222H295L259 249H113Z" />
                  <path d="M204 58l43 12-43 11Z" fill="#ffbd89" />
                </g>
                <path
                  d="M0 248Q103 262 183 249T362 264 520 252V360H0Z"
                  fill="#093854"
                />
                <g
                  stroke="#68dae5"
                  strokeWidth="3"
                  fill="none"
                  strokeLinecap="round"
                >
                  <path d="M91 267h95m21 0h47m-123 12h24m117 19h55m-199 14h57m214-29h35" />
                </g>
                <g
                  stroke="#306479"
                  strokeWidth="3"
                  fill="none"
                  strokeLinecap="round"
                >
                  <path d="M274 54q8-3 16 5 4-10 16-11m8-17q8-2 12 4 3-7 10-8" />
                </g>
              </svg>
            </section>
            <section className="start-copy">
              <img src="/mark.svg" alt="" width="54" height="54" />
              <h1>
                {access
                  ? t("소유자 로그인", "オーナーログイン")
                  : t("이 기기의 플래너", "この端末のプランナー")}
              </h1>
              <p>
                {t(
                  "지원 현황과 일정을 확인하고 다음 면접을 준비하세요.",
                  "応募状況と予定を確認し、次の面接に備えましょう。",
                )}
              </p>
              <div className="start-language">
                <span>{t("언어", "言語")}</span>
                <LanguagePicker />
              </div>
              {expired && (
                <p role="status">
                  {access
                    ? t(
                        "로그인 세션이 만료되었습니다. 다시 로그인하면 저장한 기록을 확인할 수 있습니다.",
                        "ログインセッションの有効期限が切れました。再度ログインすると保存済みの記録を確認できます。",
                      )
                    : t(
                        "세션이 종료되었습니다. 저장한 기록은 다시 열면 확인할 수 있습니다.",
                        "セッションが終了しました。開き直すと保存済みの記録を確認できます。",
                      )}
                </p>
              )}
              {access ? (
                <>
                  {accessIssue === "forbidden" ? (
                    <a className="primary start-action" href={accessLogout}>
                      {t("다른 계정으로 로그인", "別のアカウントでログイン")}
                      <ArrowRight size={19} />
                    </a>
                  ) : accessIssue === "misconfigured" || accessIssue === "unavailable" ? (
                    <button
                      className="primary"
                      onClick={() => void verifySession(true)}
                    >
                      {t("다시 확인", "再確認")}
                      <ArrowRight size={19} />
                    </button>
                  ) : (
                    <a className="primary start-action" href="/">
                      {t("Cloudflare Access로 로그인", "Cloudflare Access でログイン")}
                      <ArrowRight size={19} />
                    </a>
                  )}
                  {accessIssue === "forbidden" && (
                    <p role="alert">
                      {t(
                        "허용된 계정이 아닙니다. 소유자 계정으로 다시 로그인해 주세요.",
                        "許可されたアカウントではありません。オーナーのアカウントで再度ログインしてください。",
                      )}
                    </p>
                  )}
                  {accessIssue === "misconfigured" && (
                    <p role="alert">
                      {t(
                        "Cloudflare Access 설정(CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD)을 확인해 주세요.",
                        "Cloudflare Access の設定（CF_ACCESS_TEAM_DOMAIN、CF_ACCESS_AUD）を確認してください。",
                      )}
                    </p>
                  )}
                  {(error || accessIssue === "unavailable") && (
                    <p role="alert">
                      {t(
                        "서버 또는 Cloudflare Access 인증 상태를 확인하지 못했습니다. 다시 시도해 주세요.",
                        "サーバーまたは Cloudflare Access の認証状態を確認できませんでした。もう一度お試しください。",
                      )}
                    </p>
                  )}
                  <small>
                    <ShieldCheck size={17} />
                    {t(
                      "Cloudflare Access로 보호되는 개인 플래너입니다. 허용된 계정만 열 수 있습니다.",
                      "Cloudflare Access で保護された個人用プランナーです。許可されたアカウントのみ開けます。",
                    )}
                  </small>
                </>
              ) : (
                <>
                  <button
                    className="primary"
                    onClick={enter}
                    disabled={state === "entering"}
                    aria-busy={state === "entering"}
                  >
                    {state === "entering"
                      ? t("열고 있습니다…", "開いています…")
                      : t("이 기기의 플래너 열기", "この端末のプランナーを開く")}
                    <ArrowRight size={19} />
                  </button>
                  {error && (
                    <p role="alert">
                      {t(
                        "로컬 서버에 연결하지 못했습니다. 실행 상태를 확인해 주세요.",
                        "ローカルサーバーに接続できません。起動状態を確認してください。",
                      )}
                    </p>
                  )}
                  <small>
                    <Monitor size={17} />
                    {t(
                      "기록은 이 기기에 저장됩니다. 계정 인증 없이 열 수 있으니 공용 기기에서는 개인 정보를 입력하지 마세요.",
                      "記録はこの端末に保存されます。本人確認なしで開けるため、共用端末では個人情報を入力しないでください。",
                    )}
                  </small>
                </>
              )}
            </section>
          </div>
        </main>
      )}
    </SessionContext.Provider>
  );
}

export function Logout() {
  const t = useText();
  const { mode } = useSession();
  const [error, warn] = useState(false);
  const [busy, wait] = useState(false);
  if (mode === "access") {
    return (
      <a
        className="account-logout"
        href={accessLogout}
        onClick={async (event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          if (!(await canLeave())) return;
          clearListState();
          if (typeof BroadcastChannel !== "undefined") {
            const c = new BroadcastChannel("planner-session");
            c.postMessage("out");
            c.close();
          }
          location.assign(accessLogout);
        }}
      >
        <LogOut size={16} aria-hidden />
        {t("로그아웃", "ログアウト")}
      </a>
    );
  }
  return (
    <>
      <button
        className="account-logout"
        disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          if (!(await canLeave())) return;
          wait(true);
          try {
            const res = await fetch("/api/session", { method: "DELETE" });
            if (!res.ok && res.status !== 401) throw Error();
            remember(false);
            clearListState();
            if (typeof BroadcastChannel !== "undefined") {
              const c = new BroadcastChannel("planner-session");
              c.postMessage("out");
              c.close();
            }
            location.replace("/");
          } catch {
            wait(false);
            warn(true);
          }
        }}
      >
        <LogOut size={16} />
        {busy ? t("세션 종료 중…", "終了中…") : t("세션 종료", "セッションを終了")}
      </button>
      {error && (
        <p role="alert">
          {t("세션을 종료하지 못했습니다.", "セッションを終了できませんでした。")}
        </p>
      )}
    </>
  );
}
