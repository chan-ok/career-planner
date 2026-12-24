import { useEffect, useRef, useState } from "react";
import { Mic, Square, UserRound, Volume2 } from "lucide-react";
import { useText } from "../Preferences";
import { panelRequest } from "./api";
import { formatTime } from "./practice";
import type { Clip } from "./Recordings";

function release(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}
export function Camera({
  enabled,
  stop,
}: {
  enabled: boolean;
  stop: () => void;
}) {
  const t = useText();
  const ref = useRef<HTMLVideoElement>(null);
  const off = useRef(stop);
  off.current = stop;
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let stream: MediaStream | null = null;
    const el = ref.current!;
    async function start() {
      try {
        const value = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user" },
          audio: false,
        });
        if (disposed) {
          release(value);
          return;
        }
        stream = value;
        el.srcObject = value;
        value.getVideoTracks()[0].onended = () => {
          if (!disposed) off.current();
        };
        await el.play();
      } catch {
        if (!disposed) off.current();
      }
    }
    start();
    return () => {
      disposed = true;
      release(stream);
      el.srcObject = null;
    };
  }, [enabled]);
  return (
    <>
      <video
        hidden={!enabled}
        aria-label={t("내 카메라 화면", "自分のカメラ")}
        ref={ref}
        playsInline
        muted
        autoPlay
      />
      {!enabled && (
        <>
          <span className="self-icon">
            <UserRound size={34} />
          </span>
          <span className="cam-note">{t("카메라 꺼짐", "カメラオフ")}</span>
        </>
      )}
    </>
  );
}

// Playback must finish before the microphone can be opened. Keep the clip for local replay.
export function Voice({
  speaker,
  text,
  language,
  paused,
  children,
}: {
  speaker: number;
  text: string;
  language: string;
  paused: boolean;
  children?: React.ReactNode;
}) {
  const t = useText();
  const [state, set] = useState<
    "loading" | "playing" | "blocked" | "ready" | "error"
  >("loading");
  const [attempt, retry] = useState(0);
  const ref = useRef<HTMLAudioElement>(null);
  const suspended = useRef(paused);
  suspended.current = paused;
  useEffect(() => {
    if (paused) {
      ref.current?.pause();
      set((last) => (last === "playing" ? "blocked" : last));
    }
  }, [paused]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const audio = ref.current!;
    let url = "";
    set("loading");
    const fail = () => {
      if (!signal.aborted) set("error");
    };
    audio.onplaying = () => {
      if (suspended.current) {
        audio.pause();
        set("blocked");
      } else set("playing");
    };
    audio.onended = () => set("ready");
    audio.onerror = fail;
    audio.onpause = () => {
      if (!audio.ended) set((last) => (last === "playing" ? "blocked" : last));
    };
    panelRequest("speech", { speaker, text, language }, signal)
      .then(async (blob) => {
        if (signal.aborted) return;
        url = URL.createObjectURL(blob);
        audio.src = url;
        if (suspended.current) {
          set("blocked");
          return;
        }
        try {
          await audio.play();
        } catch {
          if (!signal.aborted) set(audio.error ? "error" : "blocked");
        }
      })
      .catch(fail);
    return () => {
      controller.abort();
      audio.onplaying = audio.onerror = audio.onended = audio.onpause = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [speaker, text, language, attempt]);
  return (
    <div className="voice-step" hidden={paused}>
      <audio hidden ref={ref} />
      {state === "loading" ? (
        <p role="status">
          {t("AI 음성을 준비하고 있습니다…", "AI音声を準備しています…")}
        </p>
      ) : state === "error" ? (
        <>
          <p role="alert">
            {t(
              "음성을 재생하지 못했습니다. 연결과 모델 권한을 확인해 주세요.",
              "音声を再生できません。接続とモデルの権限を確認してください。",
            )}
          </p>
          <button className="soft" onClick={() => retry((n) => n + 1)}>
            {t("음성 다시 요청", "音声を再取得")}
          </button>
        </>
      ) : state === "playing" ? (
        <p role="status" className="speaker-state">
          <Volume2 />
          {t("면접관이 말하고 있습니다", "面接官が話しています")}
        </p>
      ) : (
        <button
          className="soft"
          onClick={() => {
            set("playing");
            ref.current?.play().catch(() => set("error"));
          }}
        >
          <Volume2 />
          {state === "ready"
            ? t("다시 듣기", "もう一度聞く")
            : t("음성 재생", "音声を再生")}
        </button>
      )}
      {state === "ready" && children}
    </div>
  );
}

export function SpokenAnswer({
  submit,
  back,
}: {
  submit: (value: string, clip: Clip) => void;
  back: () => void;
}) {
  const t = useText();
  const [mode, set] = useState<
    "request" | "active" | "sending" | "denied" | "failed"
  >("request");
  const [seconds, tick] = useState(0);
  const [attempt, retry] = useState(0);
  const [long, tooLong] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const failed = useRef<Clip | null>(null);
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let stream: MediaStream | undefined;
    let interval: number | undefined;
    let timeout: number | undefined;
    function stop() {
      clearInterval(interval);
      clearTimeout(timeout);
      if (stream) release(stream);
    }
    async function transcribe(clip: Clip) {
      set("sending");
      const data = new FormData();
      data.set("consent", "yes");
      data.set("audio", clip.audio, "answer." + clip.audio.type.slice(6));
      try {
        const { text } = await panelRequest("transcribe", data, signal);
        if (signal.aborted) return;
        if (!text?.trim() || text.length > 2500) {
          tooLong(text?.length > 2500);
          set("failed");
          return;
        }
        submitRef.current(text, clip);
      } catch {
        if (!signal.aborted) {
          failed.current = clip;
          set("failed");
        }
      }
    }
    async function record() {
      if (failed.current) {
        await transcribe(failed.current);
        return;
      }
      set("request");
      tick(0);
      tooLong(false);
      try {
        const mime = [
          "audio/webm;codecs=opus",
          "audio/mp4",
          "audio/ogg;codecs=opus",
        ].find((type) => MediaRecorder.isTypeSupported(type));
        if (!mime) throw Error();
        stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });
        if (signal.aborted) {
          stop();
          return;
        }
        const r = new MediaRecorder(stream, {
          mimeType: mime,
          audioBitsPerSecond: 64000,
        });
        rec.current = r;
        const chunks: Blob[] = [];
        const start = Date.now();
        let bytes = 0;
        r.ondataavailable = (e) => {
          chunks.push(e.data);
          bytes += e.data.size;
          if (bytes > 7600000 && r.state === "recording") r.stop();
        };
        r.onstop = () => {
          stop();
          if (signal.aborted) return;
          if (bytes === 0 || bytes > 8388608) {
            set("failed");
            return;
          }
          void transcribe({
            audio: new Blob(chunks, { type: mime.split(";")[0] }),
            seconds: Math.max(1, Math.round((Date.now() - start) / 1000)),
          });
        };
        r.onerror = () => {
          r.onstop = null;
          stop();
          if (!signal.aborted) set("denied");
        };
        r.start(1000);
        set("active");
        interval = window.setInterval(
          () => tick(Math.floor((Date.now() - start) / 1000)),
          500,
        );
        timeout = window.setTimeout(() => {
          if (r.state === "recording") r.stop();
        }, 120000);
      } catch {
        stop();
        if (!signal.aborted) set("denied");
      }
    }
    void record();
    return () => {
      controller.abort();
      const r = rec.current;
      if (r) {
        r.ondataavailable = r.onstop = r.onerror = null;
        if (r.state !== "inactive") r.stop();
      }
      stop();
    };
  }, [attempt]);
  return (
    <div className="voice-step">
      {mode === "active" ? (
        <>
          <div className="panel-line">
            <b className="recording">
              <Mic />
              {t("답변 녹음 중", "回答を録音中")}
            </b>
            <span>{formatTime(seconds)} / 02:00</span>
          </div>
          <button
            className="primary"
            onClick={() => {
              if (rec.current?.state === "recording") rec.current.stop();
            }}
          >
            <Square />
            {t("답변 마치기", "回答を終了")}
          </button>
        </>
      ) : mode === "sending" ? (
        <p role="status">
          {t("음성 답변을 확인하고 있습니다…", "音声回答を確認しています…")}
        </p>
      ) : mode === "request" ? (
        <p role="status">{t("마이크 연결 중", "マイクに接続中")}</p>
      ) : (
        <>
          <p role="alert">
            {mode === "denied"
              ? t(
                  "마이크 권한과 녹음 장치를 확인하세요.",
                  "マイクの権限と録音機器を確認してください。",
                )
              : long
                ? t(
                    "답변이 너무 깁니다. 짧게 다시 말해 주세요.",
                    "回答が長すぎます。短く話し直してください。",
                  )
                : t(
                    "음성을 인식하지 못했습니다. 다시 시도하세요.",
                    "音声を認識できませんでした。もう一度お試しください。",
                  )}
          </p>
          {failed.current && (
            <button className="soft" onClick={() => retry((n) => n + 1)}>
              {t("전사 재시도", "文字起こしを再試行")}
            </button>
          )}
          <button
            className="primary"
            onClick={() => {
              failed.current = null;
              retry((n) => n + 1);
            }}
          >
            {mode === "denied"
              ? t("마이크 다시 연결", "マイクを再接続")
              : t("다시 녹음", "録音し直す")}
          </button>
        </>
      )}
      {mode !== "sending" && (
        <button className="link" onClick={back}>
          {t("녹음 취소", "録音をキャンセル")}
        </button>
      )}
    </div>
  );
}
