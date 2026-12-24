import { useRef, useState, type FormEvent } from "react";
import type { Act, Status } from "./GoogleCalendar";
import { useText } from "./Preferences";
import { request } from "./records";
import { Checkbox } from "./shared/ui/Checkbox";
import { Switch } from "./shared/ui/Switch";

type Choice = { limit: number; calendars: { id: string; name?: string; selected: boolean }[] };

// The main calendar has no name of its own.
export function calendarNames(names: (string | null | undefined)[], t: ReturnType<typeof useText>) {
  return names.map((name) => name ?? t("기본 캘린더", "メインカレンダー")).join(", ");
}

// What a connected account syncs: the schedule and the calendars to read.
export function GoogleOptions({ value, busy, act }: { value: Status; busy: boolean; act: Act }) {
  const t = useText();
  const [choice, setChoice] = useState<Choice>();
  const [picked, pick] = useState<string[]>([]);
  const [listing, setListing] = useState<"loading" | "failed">();
  const opener = useRef<HTMLButtonElement>(null);

  async function open() {
    setListing("loading");
    try {
      const next: Choice = await request("google-calendar/calendars");
      setChoice(next);
      pick(next.calendars.filter(({ selected }) => selected).map(({ id }) => id));
      setListing(undefined);
    } catch (e) {
      setListing("failed");
      if ((e as Error).message === "reconnect") void act("status");
    }
  }
  function close() {
    setChoice(undefined);
    opener.current?.focus();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (await act("settings", { calendars: picked })) close();
  }

  return (
    <div className="google-options">
      <Switch
        label={t("5분마다 자동 동기화", "5分ごとに自動同期")}
        checked={value.auto}
        disabled={busy}
        set={(auto) => void act(auto ? "sync" : "settings", { auto })}
      />
      <small>
        {value.auto
          ? t(
              "서버가 실행되는 동안 이 화면을 닫아도 계속합니다. 이번 달과 앞뒤 한 달을 읽습니다.",
              "サーバーの実行中は、この画面を閉じても続きます。今月と前後1か月を読み込みます。",
            )
          : t("‘지금 동기화’를 누를 때만 동기화합니다.", "「今すぐ同期」を押したときだけ同期します。")}
      </small>
      <div className="setting-row">
        <span>{t("읽을 캘린더", "読み込むカレンダー")}</span>
        <b>
          {calendarNames(
            value.calendars.map(({ name }) => name),
            t,
          ) || t("선택 안 함", "未選択")}
        </b>
        <button
          ref={opener}
          type="button"
          className="link"
          aria-expanded={!!choice}
          disabled={busy || listing === "loading"}
          onClick={choice ? close : open}
        >
          {listing === "loading"
            ? t("불러오는 중…", "読み込み中…")
            : t("캘린더 선택", "カレンダーを選択")}
        </button>
      </div>
      {listing === "failed" && (
        <p role="alert">
          {t(
            "캘린더 목록을 가져오지 못했습니다. 잠시 후 다시 시도하세요.",
            "カレンダー一覧を取得できませんでした。時間をおいて再試行してください。",
          )}
        </p>
      )}
      {choice && (
        <form onSubmit={save}>
          <fieldset>
            <legend>
              {t(
                `읽을 캘린더를 ${choice.limit}개까지 고르세요. 제목·날짜·시간만 읽습니다.`,
                `読み込むカレンダーを${choice.limit}件まで選んでください。件名と日時のみ読み込みます。`,
              )}
            </legend>
            {choice.calendars.map(({ id, name }) => {
              const checked = picked.includes(id);
              return (
                <label key={id}>
                  <Checkbox
                    checked={checked}
                    disabled={!checked && picked.length >= choice.limit}
                    onChange={() =>
                      pick(checked ? picked.filter((item) => item !== id) : [...picked, id])
                    }
                  />
                  <span>{calendarNames([name], t)}</span>
                </label>
              );
            })}
          </fieldset>
          <div className="flex">
            <button className="primary" disabled={busy}>
              {t("저장")}
            </button>
            <button type="button" className="link" onClick={close}>
              {t("취소")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
