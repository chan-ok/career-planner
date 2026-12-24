import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Select } from "./shared/ui/Select";
import { Switch } from "./shared/ui/Switch";
import { ThemePicker } from "./widgets/workspace-sidebar/ui/theme-picker";
import { koLabel } from "./stages.js";
import { jaText } from "./translations";
const defaults = { ja: false, krDays: false, jpDays: false, weekly: false };
type Prefs = typeof defaults;
const key = "planner.preferences.v1";
function read() {
  try {
    const data = JSON.parse(localStorage.getItem(key) || "{}") ?? {};
    return {
      prefs: {
        ja: data.ja === true,
        krDays: data.krDays === true,
        jpDays: data.jpDays === true,
        weekly: data.weekly === true,
      },
      stored: true,
    };
  } catch {
    return { prefs: defaults, stored: false };
  }
}
const Context = createContext({
  prefs: defaults,
  change: (_patch: Partial<Prefs>) => {},
  stored: true,
});
export function Preferences({ children }: { children: ReactNode }) {
  const [{ prefs, stored }, set] = useState(read);
  useEffect(() => {
    document.documentElement.lang = prefs.ja ? "ja" : "ko";
    document.title = prefs.ja ? "キャリアプランナー" : "캐리어 플래너";
  }, [prefs.ja]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) set(read());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function change(patch: Partial<Prefs>) {
    // Always start with the last saved preferences, even before a storage event arrives.
    const latest = read();
    const next = { ...(stored && latest.stored ? latest.prefs : prefs), ...patch };
    try {
      localStorage.setItem(key, JSON.stringify(next));
      set({ prefs: next, stored: true });
    } catch {
      set({ prefs: next, stored: false });
    }
  }
  return (
    <Context.Provider value={{ prefs, stored, change }}>
      {children}
    </Context.Provider>
  );
}
export function usePreferences() {
  return useContext(Context);
}
export function useText() {
  const { prefs } = usePreferences();
  return (ko: string, ja?: string) =>
    prefs.ja ? (ja ?? (Object.hasOwn(jaText, ko) ? jaText[ko] : ko)) : koLabel(ko);
}
export function LanguagePicker() {
  const { prefs, change } = usePreferences();
  const t = useText();
  return (
    <Select
      label={t("언어", "言語")}
      options={["한국어", "日本語"]}
      value={prefs.ja ? "日本語" : "한국어"}
      onChange={(value) => change({ ja: value === "日本語" })}
    />
  );
}
export function Settings() {
  const { prefs, change, stored } = usePreferences();
  const t = useText();
  const section = new URLSearchParams(location.search).get("section");
  useEffect(() => {
    if (!section || !["calendar", "interview", "tools"].includes(section)) return;
    const target = document.getElementById(section);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }, [section]);
  return (
    <section className="paper settings">
      <h2>{t("표시", "表示")}</h2>
      <div className="setting-row">
        <span>{t("언어", "言語")}</span>
        <LanguagePicker />
      </div>
      <div className="setting-row">
        <span>{t("화면 모드")}</span>
        <ThemePicker />
      </div>
      <h2>{t("캘린더", "カレンダー")}</h2>
      <p>
        {t(
          "월간·주간 보기는 홈과 지원 관리에 함께 적용됩니다.",
          "月間・週間の切り替えはホームと応募管理で共通です。",
        )}
      </p>
      <Switch
        label={t("일본 휴일 표시", "日本の祝日を表示")}
        checked={prefs.jpDays}
        set={(jpDays) => change({ jpDays })}
      />
      <Switch
        label={t("한국 휴일 표시", "韓国の祝日を表示")}
        checked={prefs.krDays}
        set={(krDays) => change({ krDays })}
      />
      <p>
        {t(
          "휴일은 각 나라의 원어로 표시합니다. 일본 1970–2050년, 한국 2018–2027년 자료를 사용합니다.",
          "祝日名は各国の言語で表示します。日本は1970～2050年、韓国は2018～2027年のデータを使用します。",
        )}
      </p>
      <small role="status">
        {stored
          ? t(
              "변경 사항은 이 브라우저에 자동 저장됩니다.",
              "変更はこのブラウザに自動保存されます。",
            )
          : t(
              "브라우저 저장이 차단되어 현재 화면에만 적용됩니다.",
              "保存が許可されていないため、この画面にのみ適用されます。",
            )}
      </small>
    </section>
  );
}
