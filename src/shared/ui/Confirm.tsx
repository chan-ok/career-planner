import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useText } from "../../Preferences";
import "./confirm.css";

type Result = "cancel" | "alternative" | "confirm";
type Prompt = {
  title: string;
  message: string;
  confirm: string;
  cancel?: string;
  alternative?: string;
  danger?: boolean;
  alternativeDanger?: boolean;
  details?: ReactNode;
};
type Question = Prompt & { resolve: (answer: Result) => void };
let show: ((entry: Question) => void) | undefined;

// Only one choice can be active. Double clicks must not enqueue a second
// destructive action behind the first one.
export function ask(prompt: Prompt): Promise<Result> {
  return new Promise((resolve) => {
    if (!show) return resolve("cancel");
    show({ ...prompt, resolve });
  });
}

export function ConfirmHost() {
  const t = useText();
  const [entry, setEntry] = useState<Question>();
  const active = useRef<Question | undefined>(undefined);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    show = (next) => {
      if (active.current) return next.resolve("cancel");
      active.current = next;
      setEntry(next);
    };
    return () => {
      show = undefined;
      active.current?.resolve("cancel");
      active.current = undefined;
    };
  }, []);
  useLayoutEffect(() => {
    if (!entry) return;
    const node = dialog.current!;
    node.showModal();
    cancel.current?.focus({ preventScroll: true });
    return () => node.close();
  }, [entry]);
  if (!entry) return null;
  function finish(result: Result) {
    const previous = active.current;
    if (!previous) return;
    dialog.current?.close();
    active.current = undefined;
    setEntry(undefined);
    previous.resolve(result);
  }
  return (
    <dialog
      ref={dialog}
      className="planner-confirm"
      aria-labelledby="confirm-heading"
      aria-describedby="confirm-message"
      onCancel={(e) => {
        e.preventDefault();
        finish("cancel");
      }}
    >
      <h2 id="confirm-heading">{entry.title}</h2>
      <p id="confirm-message">{entry.message}</p>
      {entry.details}
      <div className="confirm-actions">
        <button ref={cancel} type="button" onClick={() => finish("cancel")}>
          {entry.cancel || t("취소")}
        </button>
        {entry.alternative && (
          <button
            type="button"
            className={entry.alternativeDanger ? "discard" : "soft"}
            onClick={() => finish("alternative")}
          >
            {entry.alternative}
          </button>
        )}
        <button
          type="button"
          className={entry.danger ? "discard" : "primary"}
          onClick={() => finish("confirm")}
        >
          {entry.confirm}
        </button>
      </div>
    </dialog>
  );
}
