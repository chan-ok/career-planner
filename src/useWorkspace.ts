import { useEffect, useRef, useState } from "react";
import { iso, type EditorFocus, type Entry, type Open } from "./records";
import { canLeave } from "./shared/lib/navigation";
import {
  workspacePath,
  workspaceGroup,
  resolveWorkspaceView,
  type WorkspaceGroup,
} from "./shared/config/workspace-navigation";
import { stageFilters } from "./stages.js";

type View = "directory" | "calendar" | "kanban";
type Route = { group: WorkspaceGroup; view: View; filter?: string; jobId?: string };
type Destination = Partial<Omit<Route, "group">> & { section?: "calendar" | "interview" };
type Edit = { item: Entry; original?: Entry; focus?: EditorFocus; key: number };

function readRoute(): Route {
  const path = location.pathname.slice(1).replace(/\/$/, "") || location.hash.slice(1);
  const group = workspaceGroup(resolveWorkspaceView(path));
  const params = new URLSearchParams(location.search);
  const mode = params.get("view");
  const filter = params.get("filter");
  const canonical = workspacePath(group) + location.search;
  if (location.pathname + location.search + location.hash !== canonical)
    history.replaceState(history.state, "", canonical);
  return {
    group,
    view: mode === "directory" || mode === "calendar" ? mode : "kanban",
    filter: filter !== null && stageFilters.includes(filter) ? filter : undefined,
    jobId: history.state?.jobId,
  };
}

function selectedDate() {
  const value = history.state?.selected;
  return typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) ? value : iso();
}

export function useWorkspace(rows: Entry[]) {
  const [route, setRoute] = useState(readRoute);
  const [today, setToday] = useState(() => iso());
  const [selected, setSelected] = useState(selectedDate);
  const [edit, setEdit] = useState<Edit>();
  const editor = useRef<Edit | undefined>(undefined);
  const serial = useRef(0);
  const lastView = useRef(route.view);
  const returning = useRef(false);
  const current = useRef({ url: location.href, state: history.state });
  function remember() {
    current.current = { url: location.href, state: history.state };
  }
  function select(date: string) {
    history.replaceState({ ...history.state, selected: date }, "");
    remember();
    setSelected(date);
  }

  useEffect(() => {
    if (history.state?.editing) history.replaceState({ ...history.state, editing: false }, "");
    remember();
    let day = iso();
    const rollover = () => {
      const next = iso();
      if (next === day) return;
      if (!history.state?.selected || history.state.selected === day) select(next);
      setToday(next);
      day = next;
    };
    const timer = window.setInterval(rollover, 60000);
    window.addEventListener("focus", rollover);
    async function back() {
      const from = current.current;
      if (returning.current) {
        returning.current = false;
        remember();
        return;
      }
      if (document.querySelector(".planner-confirm[open]") || !(await canLeave(!!editor.current))) {
        history.pushState(from.state, "", from.url);
        return;
      }
      const wasEditing = !!editor.current;
      if (wasEditing) {
        editor.current = undefined;
        setEdit(undefined);
      }
      const next = readRoute();
      if (next.group === "applications") lastView.current = next.view;
      if (history.state?.editing) history.replaceState({ ...history.state, editing: false }, "");
      setRoute(next);
      setSelected(selectedDate());
      if (!wasEditing) window.scrollTo(0, 0);
      remember();
    }
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("popstate", back);
      window.removeEventListener("focus", rollover);
      window.clearInterval(timer);
    };
  }, []);

  const open: Open = (item, focus) => {
    if (!editor.current) history.pushState({ ...history.state, editing: true }, "");
    const original = item.id ? rows.find((r) => r.id === item.id && r.rev === item.rev) : undefined;
    editor.current = { item, original, focus, key: ++serial.current };
    setEdit(editor.current);
    remember();
  };
  function close() {
    editor.current = undefined;
    setEdit(undefined);
    if (history.state?.editing) {
      returning.current = true;
      history.back();
    }
  }
  async function go(
    group: WorkspaceGroup,
    { view = lastView.current, filter, jobId, section }: Destination = {},
  ) {
    if (!(await canLeave())) return;
    const dest = new URL(workspacePath(group), location.origin);
    if (group === "applications") {
      lastView.current = view;
      if (view !== "kanban") dest.searchParams.set("view", view);
      if (filter !== undefined) dest.searchParams.set("filter", filter);
    }
    if (section) dest.searchParams.set("section", section);
    if (location.href !== dest.href) history.pushState({ selected, jobId }, "", dest);
    setRoute({ group, view, filter, jobId });
    remember();
    window.scrollTo(0, 0);
  }
  function changeFilter(filter: string) {
    const dest = new URL(location.href);
    dest.searchParams.set("filter", filter);
    history.replaceState(history.state, "", dest);
    setRoute((prev) => ({ ...prev, filter }));
    remember();
  }
  return { route, today, selected, select, edit, open, close, go, changeFilter };
}
