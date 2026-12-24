import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Plus, CalendarDays, Columns3, CheckCircle2 } from "lucide-react";
import { GoogleProvider, CalendarControls, useGoogleEvents } from "./GoogleCalendar";
import { Start } from "./Start";
import { Help } from "./Help";
import { InterviewPage } from "./interview/InterviewPage";
import { InterviewSetup, type InterviewKeyState } from "./InterviewSetup";
import { ToolConnections } from "./ToolConnections";
import { Today } from "./Today";
import { Sample } from "./Sample";
import { Preferences, Settings, useText } from "./Preferences";
import { Kanban } from "./Kanban";
import { Directory } from "./Directory";
import { WorkspaceSidebar } from "./widgets/workspace-sidebar/ui/workspace-sidebar";
import { watchSystemTheme } from "./shared/lib/theme";
import { registerEditorGuard, registerInterviewGuard } from "./shared/lib/navigation";
import { ConfirmHost } from "./shared/ui/Confirm";
import { workspaceGroupTitles } from "./shared/config/workspace-navigation";
import { request, blank, labels, type Kind, type Entry } from "./records";
import { useRecords } from "./recordActions";
import { useWorkspace } from "./useWorkspace";
import { remainingCount } from "./schedule";
import { Editor } from "./Editor";
import { Board } from "./Board";
import { Calendar } from "./Calendar";
import "./shared/styles/design-tokens.css";
import "./widgets/workspace-sidebar/ui/workspace-shell.css";
import "./style.css";
import "./feedback.css";

watchSystemTheme();
function App() {
  const t = useText();
  const { rows, ready, refresh, error, commit: persist } = useRecords();
  const { route, today, selected, select, edit, open, close, go, changeFilter } =
    useWorkspace(rows);
  const { group, view, filter } = route;
  const directory = group === "applications" && view === "directory";
  const calendar = group === "applications" && view === "calendar";
  const [keyState, setKeyState] = useState<InterviewKeyState>("loading");
  const [check, setCheck] = useState(0);
  const retry = () => setCheck((n) => n + 1);
  useEffect(() => {
    if ((group !== "interviews" && group !== "settings") || !ready) return;
    let live = true;
    setKeyState("loading");
    request("interview-status")
      .then(({ configured }) => {
        if (live) setKeyState(configured === true ? "ready" : "missing");
      })
      .catch(() => {
        if (live) setKeyState("error");
      });
    return () => {
      live = false;
    };
  }, [group, ready, check]);
  const imported = useGoogleEvents();
  const kind: Kind | null = (
    {
      home: "event",
      applications: calendar ? "event" : "job",
      documents: "profile",
      interviews: "interview",
      references: "resource",
      settings: null,
    } as const
  )[group];
  const example = directory ? "directory" : kind;
  const empty =
    example === "event"
      ? !imported.length && !rows.some((r) => r.kind === "event" || r.kind === "job")
      : example === "directory"
        ? !rows.some((r) => r.kind === "company" || r.kind === "job")
        : !rows.some((r) => r.kind === example);
  const jobs = rows.filter((e) => e.kind === "job");
  const [notice, announce] = useState<{ text: string; id?: string }>();
  const lastSaved = useRef<string | undefined>(undefined);
  useEffect(() => {
    announce(undefined);
  }, [group, view]);
  useEffect(() => {
    if (edit) announce(undefined);
  }, [edit]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => announce(undefined), 4300);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (edit || !lastSaved.current) return;
    const id = lastSaved.current;
    lastSaved.current = undefined;
    const frame = requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>('[data-record-id="' + CSS.escape(id) + '"]');
      const target = card?.matches("button")
        ? card
        : card?.querySelector<HTMLElement>(".record-body,button");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [edit]);
  async function commit(item: Entry, file?: File, remove = false) {
    const original = edit?.original?.id === item.id ? edit?.original : undefined;
    const result = await persist(item, file, remove, original);
    if (edit) lastSaved.current = remove ? undefined : result.id;
    const previous = rows.find((r) => r.id === result.id);
    const action = remove
      ? t("삭제됨", "削除済み")
      : previous && result.stage && previous.stage !== result.stage
        ? t(result.stage)
        : t("저장됨", "保存済み");
    announce({ text: result.title + " · " + action, id: remove ? undefined : result.id });
    return result;
  }
  const update = async (item: Entry) => {
    await commit(item);
  };
  const practice = (jobId?: string) => void go("interviews", { jobId });
  const add = () => {
    if (kind) open(blank(kind, kind === "event" ? { date: selected } : {}));
  };
  const listProps = { open, initialFilter: filter, onFilterChange: changeFilter };
  const agenda = { rows, selected, select, open, update, practice };
  const saved = notice?.id && rows.find((row) => row.id === notice.id);
  return (
    <div className="shell">
      <WorkspaceSidebar
        group={group}
        onNavigate={(to) => void go(to)}
        remaining={remainingCount(rows, today)}
      />
      <main
        id="workspace"
        tabIndex={-1}
        className={"workspace " + (group === "home" ? "is-home" : "")}
        data-workspace={group}
      >
        <div className="main">
          {group !== "home" && (
            <header className="workspace-header">
              <div className="workspace-heading">
                <h1>{t(workspaceGroupTitles[group])}</h1>
              </div>
              {ready && kind && kind !== "interview" && (
                <button className="primary" onClick={add}>
                  <Plus size={18} />
                  {t(labels[kind]) + " " + t("추가")}
                </button>
              )}
              <Help
                page={group}
                keyState={group === "interviews" || group === "settings" ? keyState : undefined}
                view={directory ? "directory" : calendar ? "event" : "job"}
              />
            </header>
          )}
          {error && (
            <p role="alert">
              {t(error)} <button onClick={refresh}>{t("다시 시도")}</button>
            </p>
          )}
          {!ready ? (
            !error && t("불러오는 중…")
          ) : group === "home" ? (
            <Today
              {...agenda}
              directory={(value = "") =>
                void go("applications", { view: "directory", filter: value })
              }
            />
          ) : group === "interviews" ? (
            <InterviewPage
              jobs={jobs}
              rows={rows}
              open={open}
              commit={commit}
              keyState={keyState}
              retry={retry}
              registerGuard={registerInterviewGuard}
              initialJobId={route.jobId}
              openSettings={() => void go("settings", { section: "interview" })}
            />
          ) : !kind ? (
            <div className="settings-stack">
              <Settings />
              <CalendarControls settings date={selected} />
              <div id="interview" tabIndex={-1}>
                <InterviewSetup state={keyState} retry={retry} />
              </div>
              <ToolConnections />
            </div>
          ) : (
            <>
              {group === "applications" && (
                <div className="app-nav">
                  <div className="tabs" role="group" aria-label={t("지원 관리 메뉴")}>
                    <button
                      aria-pressed={!directory}
                      onClick={() => {
                        if (directory) void go("applications", { view: "kanban" });
                      }}
                    >
                      {t("지원 현황")}
                    </button>
                    <button
                      aria-pressed={directory}
                      onClick={() => {
                        if (!directory) void go("applications", { view: "directory" });
                      }}
                    >
                      {t("기업·공고")}
                    </button>
                  </div>
                  {!directory && (
                    <div
                      className="tabs view-modes"
                      role="group"
                      aria-label={t("지원 현황 표시 방식")}
                    >
                      <button
                        aria-pressed={!calendar}
                        onClick={() => void go("applications", { view: "kanban" })}
                      >
                        <Columns3 size={15} />
                        {t("칸반")}
                      </button>
                      <button
                        aria-pressed={calendar}
                        onClick={() => void go("applications", { view: "calendar" })}
                      >
                        <CalendarDays size={15} />
                        {t("캘린더")}
                      </button>
                    </div>
                  )}
                </div>
              )}
              {empty && example && (
                <Sample kind={example} onStart={directory ? () => open(blank("company")) : add} />
              )}
              {directory ? (
                <Directory rows={rows} {...listProps} />
              ) : kind === "event" ? (
                <Calendar applications {...agenda} />
              ) : kind === "job" ? (
                <Kanban allRows={rows} rows={jobs} update={update} {...listProps} />
              ) : (
                <Board key={group} kind={kind} rows={rows} open={open} />
              )}
            </>
          )}
        </div>
      </main>
      {edit && (
        <Editor
          key={edit.key}
          item={edit.item}
          rows={rows}
          focus={edit.focus}
          registerGuard={registerEditorGuard}
          close={close}
          commit={commit}
          open={open}
        />
      )}
      <div role="status" className="save-notice" aria-live="polite">
        {!edit && notice && (
          <>
            <CheckCircle2 size={17} />
            <span>{notice.text}</span>
            {saved && (
              <button
                className="link"
                onClick={() => {
                  announce(undefined);
                  open(saved);
                }}
              >
                {t("열기", "開く")}
              </button>
            )}
          </>
        )}
      </div>
      <ConfirmHost />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <Preferences>
    <Start>
      <GoogleProvider>
        <App />
      </GoogleProvider>
    </Start>
  </Preferences>,
);
