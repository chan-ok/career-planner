import { useCallback, useRef, useState } from "react";
import { Board } from "../Board";
import type { InterviewKeyState } from "../InterviewSetup";
import { useText } from "../Preferences";
import type { Entry, Open } from "../records";
import { Sample } from "../Sample";
import { JobAnalysis } from "./Analysis";
import { Panel, type InterviewGuard } from "./Panel";

type Props = {
  jobs: Entry[];
  rows: Entry[];
  open: Open;
  commit: (row: Entry) => Promise<Entry>;
  keyState: InterviewKeyState;
  retry: () => void;
  registerGuard?: (guard: InterviewGuard | null) => void;
  initialJobId?: string;
  openSettings: () => void;
};
type View = "practice" | "analysis" | "history";

export function InterviewPage({
  jobs,
  rows,
  open,
  commit,
  keyState,
  retry,
  initialJobId,
  registerGuard,
  openSettings,
}: Props) {
  const t = useText();
  const [view, setView] = useState<View>("practice");
  // The lobby and the analysis work on the same posting.
  const [jobId, selectJob] = useState(initialJobId);
  const guard = useRef<InterviewGuard | null>(null);
  const register = useCallback(
    (next: InterviewGuard | null) => {
      guard.current = next;
      registerGuard?.(next);
    },
    [registerGuard],
  );
  const hasHistory = rows.some((row) => row.kind === "interview");
  const tabs: [View, string][] = [
    ["practice", t("새 면접", "新しい面接")],
    ["analysis", t("공고 분석", "求人分析")],
    ["history", t("저장 기록", "保存した記録")],
  ];

  return (
    <>
      <nav
        className="app-nav"
        aria-label={t("모의 면접 메뉴", "模擬面接メニュー")}
      >
        <div className="tabs">
          {tabs.map(([name, label]) => (
            <button
              key={name}
              aria-pressed={view === name}
              onClick={async () => {
                if (view !== name && (!guard.current || (await guard.current()))) setView(name);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>
      {view === "analysis" ? (
        <JobAnalysis {...{ rows, jobId, selectJob, keyState, retry, open, openSettings }} />
      ) : view === "history" ? (
        hasHistory ? (
          <Board kind="interview" rows={rows} open={open} />
        ) : (
          <section className="paper quiet">
            <h2>
              {t(
                "저장한 면접 기록이 없습니다.",
                "保存した面接記録はありません。",
              )}
            </h2>
            <p>
              {t(
                "면접을 마치고 ‘기록 저장’을 눌러 문답과 피드백을 남기세요.",
                "面接後に「記録を保存」で質問・回答とフィードバックを残せます。",
              )}
            </p>
          </section>
        )
      ) : (
        <>
          <Panel
            jobs={jobs}
            keyState={keyState}
            commit={commit}
            registerGuard={register}
            jobId={jobId}
            selectJob={selectJob}
            retry={retry}
            openSettings={openSettings}
          />
          {!hasHistory && <Sample kind="interview" />}
        </>
      )}
    </>
  );
}
