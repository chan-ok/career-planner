import { useEffect, useState } from "react";

const prefix = "planner.list.";
type State = Record<string, string | boolean>;

// Query text stays in tab storage. History holds just a lookup key so going
// back can restore the old search without leaking it to the URL or another tab.
export function clearListState() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch {
    /* Storage is optional. */
  }
}

function read<T extends State>(key: string, defaults: T, filter?: string): T {
  try {
    const entry = history.state?.listState?.[key];
    const saved = JSON.parse(
      (entry && sessionStorage.getItem(prefix + entry)) ||
        (filter === undefined && sessionStorage.getItem(prefix + key)) ||
        "{}",
    );
    const valid = Object.entries(defaults).filter(
      ([field, value]) => typeof saved[field] === typeof value,
    );
    return {
      ...defaults,
      ...Object.fromEntries(valid.map(([field]) => [field, saved[field]])),
      ...(filter === undefined ? {} : { filter }),
    };
  } catch {
    return { ...defaults, ...(filter === undefined ? {} : { filter }) };
  }
}

export function useListState<T extends State>(
  key: string,
  defaults: T,
  filter?: string,
  onFilterChange?: (value: string) => void,
) {
  const [state, set] = useState(() => read(key, defaults, filter));
  useEffect(() => {
    const restore = () => set(read(key, defaults, filter));
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [key, filter]);
  function change(patch: Partial<T>) {
    const next = { ...state, ...patch };
    set(next);
    if (typeof patch.filter === "string") onFilterChange?.(patch.filter);
    try {
      const listState = history.state?.listState ?? {};
      const entry = listState[key] ?? crypto.randomUUID();
      sessionStorage.setItem(prefix + key, JSON.stringify(next));
      sessionStorage.setItem(prefix + entry, JSON.stringify(next));
      if (!listState[key]) {
        history.replaceState({ ...history.state, listState: { ...listState, [key]: entry } }, "");
      }
    } catch {
      /* Keep in-memory filtering available even with storage blocked. */
    }
  }
  return [state, change] as const;
}
