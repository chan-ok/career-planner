import { useSyncExternalStore } from "react";

// public/theme-init.js sets the initial appearance before the application loads.
export type Theme = "system" | "light" | "dark";
const storageKey = "theme";
const darkQuery = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();
let override: Theme | undefined;

function storedTheme(): Theme {
  if (override) return override;
  try {
    const value = localStorage.getItem(storageKey);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia(darkQuery).matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(storageKey, theme);
    override = undefined;
  } catch {
    override = theme;
  }
  applyTheme(theme);
  listeners.forEach(notify => notify());
}

export function watchSystemTheme() {
  applyTheme(storedTheme());
  matchMedia(darkQuery).addEventListener("change", () => applyTheme(storedTheme()));
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    override = undefined;
    applyTheme(storedTheme());
    listeners.forEach(notify => notify());
  });
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

export function useTheme() {
  return useSyncExternalStore(subscribe, storedTheme, () => "system" as Theme);
}
