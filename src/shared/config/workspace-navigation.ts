export const workspaceGroups = {
  home: ["home"],
  documents: ["documents"],
  applications: ["applications", "companies", "jobs"],
  interviews: ["interviews"],
  references: ["references"],
  settings: ["settings"],
} as const;

export type WorkspaceGroup = keyof typeof workspaceGroups;
export type WorkspaceView = (typeof workspaceGroups)[WorkspaceGroup][number];

export const workspaceGroupTitles = {
  home: "홈",
  documents: "자기분석",
  applications: "지원 관리",
  interviews: "모의 면접",
  references: "참고 자료",
  settings: "설정",
} satisfies Record<WorkspaceGroup, string>;

export function workspacePath(group: WorkspaceGroup) {
  return group === "home" ? "/" : `/${group}`;
}

const views: readonly string[] = Object.values(workspaceGroups).flat();

export function resolveWorkspaceView(page: string): WorkspaceView {
  if (page === "mock-interview" || page === "interview-map")
    return "interviews";
  return views.includes(page) ? (page as WorkspaceView) : "home";
}

export function workspaceGroup(view: WorkspaceView): WorkspaceGroup {
  return (
    (Object.keys(workspaceGroups) as WorkspaceGroup[]).find((group) =>
      (workspaceGroups[group] as readonly WorkspaceView[]).includes(view),
    ) ?? "home"
  );
}
