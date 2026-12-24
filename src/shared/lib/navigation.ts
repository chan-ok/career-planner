export type NavigationGuard = () => Promise<boolean>;
let editor: NavigationGuard | null = null;
let interview: NavigationGuard | null = null;

export function registerEditorGuard(guard: NavigationGuard | null) {
  editor = guard;
}
export function registerInterviewGuard(guard: NavigationGuard | null) {
  interview = guard;
}
let checking = false;
export async function canLeave(editorOnly = false) {
  if (checking) return false;
  checking = true;
  try {
    if (editor && !(await editor())) return false;
    return editorOnly || !interview || (await interview());
  } finally {
    checking = false;
  }
}
