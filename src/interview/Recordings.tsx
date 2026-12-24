import { Fragment, useEffect, useState } from "react";
import { useText } from "../Preferences";
import { request, type Entry } from "../records";
import { formatTime } from "./practice";

export type Clip = { audio: Blob; seconds: number };
type SavedClip = { turn: number; seconds: number | null };

export const saveClip = (record: string, turn: number, { audio, seconds }: Clip) =>
  request(`clips/${record}/${turn}?seconds=${seconds}`, "PUT", audio);

/** An answer that is still only in this tab. */
export function ClipPlayer({ audio, label }: { audio: Blob; label: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(audio);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [audio]);
  return <audio controls src={url} aria-label={label} />;
}

// Panel saves one paragraph per answer ("3. 시니어 엔지니어 · question\nanswer"), so
// each recording can sit below its own question.
export function Transcript({ item }: { item: Entry }) {
  const t = useText();
  const [clips, setClips] = useState<SavedClip[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!item.id || item.removing) return;
    let live = true;
    request("clips/" + item.id)
      .then((list) => live && setClips(list))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [item.id, item.removing]);
  const parts = clips.length ? (item.answer ?? "").split("\n\n") : [item.answer ?? ""];
  const player = ({ turn, seconds }: SavedClip) => (
    <audio
      key={turn}
      controls
      preload="none"
      src={`/api/clips/${item.id}/${turn}`}
      aria-label={
        t(`답변 ${turn} 녹음`, `回答${turn}の録音`) + (seconds ? " " + formatTime(seconds) : "")
      }
    />
  );
  if (!item.answer && !clips.length) return null;
  return (
    <section>
      <h3>{t("면접 문답", "面接のやり取り")}</h3>
      {failed && (
        <p role="alert">
          {t(
            "녹음 목록을 불러오지 못했습니다. 기록을 다시 열어 주세요.",
            "録音の一覧を読み込めませんでした。記録を開き直してください。",
          )}
        </p>
      )}
      {parts.map((text, i) => (
        <Fragment key={i}>
          <p>{text}</p>
          {clips.filter((clip) => clip.turn === i + 1).map(player)}
        </Fragment>
      ))}
      {clips.filter((clip) => clip.turn > parts.length).map(player)}
    </section>
  );
}
