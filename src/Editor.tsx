import { useEffect, useRef, useState } from "react";
import { X, Trash2 } from "lucide-react";
import { useText } from "./Preferences";
import { Drawer } from "./shared/ui/Drawer";
import { ask } from "./shared/ui/Confirm";
import { labels, type Entry, type EditorFocus, type Open } from "./records";
import { rounds } from "./stages.js";
import type { ContinueWith } from "./StageFields";
import { Transcript } from "./interview/Recordings";
import { RecordFields } from "./editor/RecordFields";
import {
  changed,
  initialDraft,
  interviewFor,
  interviewToSchedule,
  movedToFuture,
  similarDeadline,
  validate,
  type Errors,
} from "./editor/model";
import "./editor/editor.css";

export { categories } from "./editor/model";

type Props = {
  item: Entry;
  rows: Entry[];
  focus?: EditorFocus;
  open: Open;
  close: () => void;
  registerGuard: (guard: (() => Promise<boolean>) | null) => void;
  commit: (row: Entry, file?: File, remove?: boolean) => Promise<Entry>;
};

function InterviewRecord({ item }: { item: Entry }) {
  const t = useText();
  return (
    <>
      <section className="wide">
        <small>
          {[item.company, item.category && t(item.category), item.date].filter(Boolean).join(" · ")}
        </small>
        <h3>{item.title}</h3>
      </section>
      {item.id && item.fileName && !item.removing && (
        <section>
          <h3>{t("녹음", "録音")}</h3>
          <audio controls aria-label={item.title} src={"/api/files/" + item.id} />
        </section>
      )}
      <Transcript item={item} />
      {item.note && (
        <section>
          <h3>{t("회고 · 개선할 점")}</h3>
          <p>{item.note}</p>
        </section>
      )}
    </>
  );
}

export function Editor({ item, rows, focus, open, close, registerGuard, commit }: Props) {
  const t = useText();
  // A Kanban drop may carry a proposed stage. Keep the actual saved stage
  // separate so restoring a closed posting never discards its saved history.
  const [original] = useState(() => rows.find((row) => item.id && row.id === item.id) ?? item);
  const [initial] = useState(() =>
    initialDraft(
      !item.id && item.jobId && item.title === item.process ? { ...item, title: t(item.title) } : item,
    ),
  );
  const [draft, setDraft] = useState(initial);
  const [file, setFile] = useState<File>();
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<{ message: string; deleting: boolean }>();
  const [pending, setPending] = useState<"save" | "remove">();
  const [locked, setLocked] = useState(!!item.removing);
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const escapeInSelect = useRef(false);
  const busy = !!pending;
  const interview = item.kind === "interview";
  const dirty = !!file || changed(initial, draft);
  const name = t(labels[item.kind]);
  const heading = interview ? t("저장 기록", "保存した記録") : name + " " + (item.id ? t("수정") : t("추가"));
  const context =
    !item.id &&
    [
      item.company,
      item.process ? t(item.process) : item.phase ? t(item.phase) : item.stage && t(item.stage),
      item.date,
    ]
      .filter(Boolean)
      .join(" · ");

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const target =
      focus &&
      node.querySelector<HTMLElement>(
        '[data-editor="' + focus + '"] :is(.choice,input:not([type=hidden]),textarea)',
      );
    if (target) target.focus();
    else if (original.id) node.querySelector<HTMLElement>("#editor-heading")?.focus();
    else if (!matchMedia("(max-width: 600px), (pointer: coarse)").matches && !interview)
      node.querySelector<HTMLInputElement>("[name=title]")?.focus();
    return () => node.close();
  }, [focus, interview, original.id]);

  useEffect(() => {
    registerGuard(mayLeave);
    return () => registerGuard(null);
  });
  useEffect(() => {
    if (!dirty) return;
    function beforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  function update(fields: Partial<Entry>) {
    const next = { ...draft, ...fields };
    setDraft(next);
    if (Object.keys(errors).length) setErrors(validate(next, file, t));
  }
  function attach(next?: File) {
    setFile(next);
    setErrors(({ file: _file, ...rest }) => ({ ...rest, file: validate(draft, next, t).file }));
  }
  async function mayLeave() {
    if (inFlight.current) return false;
    if (!dirty) return true;
    if (locked)
      return (
        (await ask({
          title: t("저장하지 않은 변경을 버릴까요?", "未保存の変更を破棄しますか？"),
          message: t(
            "삭제 중단으로 기록이 잠겨 저장할 수 없습니다.",
            "削除が中断した記録はロックされているため保存できません。",
          ),
          confirm: t("변경 버리기", "変更を破棄"),
          danger: true,
        })) === "confirm"
      );
    const answer = await ask({
      title: t("변경사항을 저장할까요?", "変更を保存しますか？"),
      message: draft.title.trim() || heading,
      confirm: t("저장"),
      alternative: t("변경 버리기", "変更を破棄"),
      alternativeDanger: true,
      cancel: t("계속 작성", "編集を続ける"),
    });
    if (answer === "confirm") return save();
    return answer === "alternative";
  }
  async function dismiss() {
    if (await mayLeave()) close();
  }

  function report(error: unknown, deleting: boolean) {
    if (error instanceof Error && "removing" in error && error.removing) setLocked(true);
    const reason = error instanceof Error ? t(error.message) : "";
    const action = deleting
      ? t("삭제하지 못했습니다. 다시 시도해 주세요.", "削除できませんでした。もう一度お試しください。")
      : t(
          "입력 내용은 이 화면에 남아 있습니다. 수정하거나 저장을 다시 시도하세요.",
          "入力内容はこの画面に残っています。修正するか、もう一度保存してください。",
        );
    setFailure({ message: [reason, action].filter(Boolean).join(" "), deleting });
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>(".editor-failure")?.focus());
  }

  async function remove() {
    if (inFlight.current) return;
    const target = locked ? (rows.find((r) => r.id === item.id && r.removing) ?? item) : item;
    const detail = target.fileName
      ? t("첨부 파일도 삭제됩니다.", "添付ファイルも削除されます。") + " " + target.fileName
      : interview
        ? t(
            "저장한 문답과 답변 녹음을 함께 삭제하며 되돌릴 수 없습니다.",
            "保存した質問・回答と録音を一緒に削除します。元に戻せません。",
          )
        : t("이 기록을 삭제하면 되돌릴 수 없습니다.", "削除した記録は元に戻せません。");
    if (
      (await ask({
        title: name + t(" 삭제", "を削除"),
        message: [target.company, target.title].filter(Boolean).join(" · ") + "\n" + detail,
        confirm: locked ? t("삭제 다시 시도", "削除を再試行") : name + t(" 삭제", "を削除"),
        danger: true,
      })) !== "confirm"
    )
      return;
    inFlight.current = true;
    setPending("remove");
    setFailure(undefined);
    try {
      await commit(target, undefined, true);
      close();
    } catch (error) {
      report(error, true);
    } finally {
      setPending(undefined);
      inFlight.current = false;
    }
  }

  async function save(proceed?: ContinueWith): Promise<boolean> {
    if (inFlight.current || locked || interview) return false;
    const issues = validate(draft, file, t);
    setErrors(issues);
    if (Object.keys(issues).length) {
      requestAnimationFrame(() => dialog.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
      return false;
    }
    const row = { ...draft };
    if (original.stage === "종료" && row.stage !== "종료") {
      const description = [row.process || row.phase || row.stage, row.outcome]
        .map((v) => v && t(v))
        .filter(Boolean)
        .join(" · ");
      if (
        (await ask({
          title: t("공고를 다시 진행할까요?", "応募を再開しますか？"),
          message: [row.title, t(original.outcome || "종료") + " → " + description].join("\n"),
          confirm: t("종료 해제 후 저장", "終了を解除して保存"),
        })) !== "confirm"
      )
        return false;
    }
    const match = similarDeadline(rows, row);
    if (match) {
      const result = await ask({
        title: t("같은 날에 비슷한 공고 마감이 있습니다.", "同じ日に似た応募締切があります。"),
        message:
          [match.company, match.title, match.date, match.time].filter(Boolean).join(" · ") +
          "\n" +
          t(
            "기존 마감을 사용하면 작성 중인 일정과 메모는 따로 저장되지 않습니다.",
            "既存の締切を使うと、入力中の予定とメモは別途保存されません。",
          ),
        confirm: t("기존 마감 사용", "既存の締切を使う"),
        alternative: t("별도 일정으로 저장", "別の予定として保存"),
      });
      if (result === "cancel") return false;
      if (result === "confirm") return true;
    }
    if (movedToFuture(original, row)) {
      const choice = await ask({
        title: t("다시 할 일로 전환할까요?", "未完了に戻しますか？"),
        message: [row.title, row.date, row.time].filter(Boolean).join(" · "),
        confirm: t("다시 할 일로 전환", "未完了に戻す"),
        alternative: t("완료 유지", "完了のまま保存"),
      });
      if (choice === "cancel") return false;
      row.done = choice === "alternative";
    }
    inFlight.current = true;
    setPending("save");
    setFailure(undefined);
    try {
      const saved = await commit(row, file);
      const job = interviewToSchedule(rows, saved);
      if (job) {
        try {
          await commit({ ...job, outcome: "예정" });
        } catch {
          await ask({
            title: t("면접 일정은 저장했습니다.", "面接予定を保存しました。"),
            message: t(
              "공고 상태를 바꾸지 못했습니다. 지원 관리에서 확인하세요.",
              "求人の状態を更新できませんでした。応募管理で確認してください。",
            ),
            confirm: t("확인", "確認"),
          });
        }
      }
      if (typeof proceed === "object" && saved.stage === "내정" && saved.offerDecision === "승낙") {
        registerGuard(null);
        open(proceed.review, "status");
        return false;
      }
      if (proceed && saved.stage === "전형 진행" && saved.phase === "면접") {
        const nextRound = rounds[rounds.indexOf(saved.process || "") + 1];
        if (proceed === "schedule" && ["일정조정중", "예정"].includes(saved.outcome || "")) {
          registerGuard(null);
          open(interviewFor(rows, saved), "schedule");
          return false;
        }
        if (proceed === "next-round" && saved.outcome === "통과" && nextRound) {
          registerGuard(null);
          open({ ...saved, process: nextRound, outcome: "일정조정중" }, "status");
          return false;
        }
      }
      return true;
    } catch (error) {
      report(error, false);
      return false;
    } finally {
      setPending(undefined);
      inFlight.current = false;
    }
  }
  async function submit(action?: ContinueWith) {
    if (await save(action)) close();
  }

  return (
    <Drawer
      ref={dialog}
      aria-labelledby="editor-heading"
      data-record-editor=""
      onKeyDownCapture={(e) => {
        if (e.key === "Escape") {
          // The select removes its open attribute before the native dialog's
          // cancel event. Remember where this particular key press began.
          escapeInSelect.current = !!dialog.current?.querySelector(".choice[data-popup-open]");
        }
      }}
      onKeyUpCapture={(e) => {
        if (e.key === "Escape") escapeInSelect.current = false;
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (escapeInSelect.current) {
          escapeInSelect.current = false;
          return;
        }
        // The pointer can open a list in the same frame as Escape. Allow
        // the trigger to publish its open state before dismissing the editor.
        if (document.activeElement?.matches(".choice")) {
          requestAnimationFrame(() => {
            if (dialog.current && !dialog.current.querySelector(".choice[data-popup-open]")) void dismiss();
          });
        } else void dismiss();
      }}
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="bar">
          <div>
            <h2 id="editor-heading" tabIndex={-1}>{heading}</h2>
            {context && <small title={context}>{context}</small>}
          </div>
          <button
            type="button"
            className="icon-button"
            disabled={busy}
            aria-label={t("닫기")}
            onClick={dismiss}
          >
            <X aria-hidden size={20} />
          </button>
        </div>
        {failure && !locked && (
          <div className="editor-failure" role="alert" tabIndex={-1}>
            {failure.message}{" "}
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => (failure.deleting ? remove() : submit())}
            >
              {t("다시 시도")}
            </button>
          </div>
        )}
        {locked && (
          <div className="editor-failure" role="alert" tabIndex={-1}>
            {t(
              "첨부 삭제가 중단되어 편집할 수 없습니다. 삭제를 다시 시도하세요.",
              "添付の削除が中断したため編集できません。削除を再試行してください。",
            )}
          </div>
        )}
        <div className="fields" inert={busy || locked}>
          {interview ? (
            <InterviewRecord item={item} />
          ) : (
            <RecordFields
              {...{ rows, original, draft, dialog, update, file, errors, attach }}
              proceed={submit}
            />
          )}
        </div>
        <footer>
          {item.id && (
            <button
              type="button"
              className="danger"
              disabled={busy}
              aria-busy={pending === "remove"}
              onClick={remove}
            >
              <Trash2 size={16} aria-hidden />
              {pending === "remove"
                ? t("삭제 중", "削除中")
                : locked
                  ? t("삭제 다시 시도", "削除を再試行")
                  : t("삭제")}
            </button>
          )}
          {!interview && (
            <>
              <button type="button" className="soft" disabled={busy} onClick={dismiss}>
                {t("취소")}
              </button>
              <button
                type="submit"
                className="primary"
                disabled={busy || locked}
                aria-busy={pending === "save"}
              >
                {pending === "save" ? t("저장 중") : t("저장")}
              </button>
            </>
          )}
        </footer>
      </form>
    </Drawer>
  );
}
