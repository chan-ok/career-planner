import { useCallback, useEffect, useRef, useState } from "react";
import { useText } from "./Preferences";
import { request, save, RecordError, type Entry, type Revision } from "./records";
import { Checkbox } from "./shared/ui/Checkbox";
import { ask } from "./shared/ui/Confirm";
import { applyGroup, mergeDraft, reconcile } from "./recordMerge";

type T = ReturnType<typeof useText>;
const topic = "planner-record-changes";
const cancelMessage = (t: T) =>
  t(
    "저장을 중단했습니다. 작성한 내용은 유지됩니다.",
    "保存を中止しました。入力内容は保持しています。",
  );

async function resolveConflict(
  base: Entry | undefined,
  draft: Entry,
  current: Entry,
  t: T,
  rows: Entry[],
) {
  const { merged, conflicts } = mergeDraft(base, draft, current);
  if (!conflicts.length) return merged;
  const keep = new Set<string>();
  function summarize(entry: Entry, fields: (keyof Entry)[]) {
    return (
      fields
        .map((key) => {
          const value = entry[key];
          if (key === "done") return value ? t("완료", "完了") : t("미완료", "未完了");
          if (key === "jobId" || key === "companyId")
            return value && rows.find((r) => r.id === value)?.title;
          if (typeof value !== "string") return "";
          return ["stage", "phase", "process", "outcome", "category", "offerDecision"].includes(key)
            ? t(value)
            : value;
        })
        .filter(Boolean)
        .join(" · ") || t("비어 있음", "未入力")
    );
  }
  const choice = await ask({
    title: t("같은 항목을 다른 화면에서 수정했습니다", "別の画面でも編集されました"),
    message: t(
      "내 입력을 사용할 항목만 선택하세요. 선택하지 않으면 최신 저장값을 사용하고, 충돌하지 않은 수정은 모두 유지합니다.",
      "入力内容を使う項目を選択してください。未選択の項目には最新の保存値を使用し、競合しない変更はすべて保持します。",
    ),
    details: (
      <div className="confirm-choice">
        {conflicts.map(({ label, fields }) => (
          <label key={label}>
            <Checkbox
              onChange={(e) => {
                if (e.target.checked) keep.add(label);
                else keep.delete(label);
              }}
            />
            <span>
              <b>{t(label)}</b>
              <br />
              {t("내 입력", "入力内容")} · {summarize(draft, fields)}
              <br />
              {t("저장된 값", "最新の保存値")} · {summarize(current, fields)}
            </span>
          </label>
        ))}
      </div>
    ),
    confirm: t("선택대로 저장", "選択して保存"),
    cancel: t("계속 작성", "編集を続ける"),
  });
  if (choice !== "confirm") throw Error(cancelMessage(t));
  for (const field of conflicts) if (keep.has(field.label)) applyGroup(merged, draft, field);
  return merged;
}

async function selectRename(base: Entry, draft: Entry, rows: Entry[], t: T) {
  const related = rows.filter(
    (row) =>
      ["event", "job"].includes(row.kind) &&
      (row.companyId ? row.companyId === base.id : row.company === base.title),
  );
  if (!related.length) return;
  const selected = new Map<string, Revision>();
  const jobs = related.filter((r) => r.kind === "job").length;
  const choice = await ask({
    title: t("기업명을 변경합니다", "企業名を変更します"),
    message:
      base.title +
      " → " +
      draft.title.trim() +
      "\n" +
      t(
        `공고 ${jobs}건 · 일정 ${related.length - jobs}건 중 새 이름을 적용할 기록을 선택하세요. 선택하지 않은 기록은 기존 이름과 연결 상태를 유지합니다.`,
        `求人${jobs}件・予定${related.length - jobs}件から新しい名前を適用する記録を選択してください。未選択の記録は以前の名前と紐付けを保持します。`,
      ),
    details: (
      <div className="confirm-choice">
        {related.map((row) => (
          <label key={row.id}>
            <Checkbox
              onChange={(e) => {
                if (e.target.checked) selected.set(row.id!, { id: row.id!, rev: row.rev! });
                else selected.delete(row.id!);
              }}
            />
            <span>
              {t(row.kind === "event" ? "일정" : "공고")} · {row.title} {row.date}
              {!row.companyId && " · " + t("이름만 일치", "名前のみ一致")}
            </span>
          </label>
        ))}
      </div>
    ),
    confirm: t("기업명 저장", "企業名を保存"),
  });
  if (choice !== "confirm") throw Error(cancelMessage(t));
  return [...selected.values()];
}

export function useRecords() {
  const t = useText();
  const [rows, setRows] = useState<Entry[]>([]);
  const [error, warn] = useState("");
  const [ready, setReady] = useState(false);
  const sequence = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const refresh = useCallback(async () => {
    const ticket = ++sequence.current;
    try {
      const all: Entry[] = await request("records");
      if (ticket !== sequence.current) return;
      setRows((prev) => reconcile(prev, all, true));
      warn("");
      setReady(true);
    } catch (err) {
      if (ticket === sequence.current) warn((err as Error).message);
    }
  }, []);
  useEffect(() => {
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    const storage = (e: StorageEvent) => {
      if (e.key === topic) void refresh();
    };
    const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(topic) : null;
    channel.current = bus;
    if (bus) bus.onmessage = refresh;
    else window.addEventListener("storage", storage);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    void refresh();
    return () => {
      sequence.current++;
      bus?.close();
      channel.current = null;
      window.removeEventListener("focus", visible);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);

  function publish(changed: Entry[], remove = false) {
    const notices = changed.map(({ id, rev }) => ({ id, rev, remove }));
    if (channel.current) channel.current.postMessage(notices);
    else {
      try {
        localStorage.setItem(topic, JSON.stringify(notices));
      } catch {
        /* Focus refresh also works when storage is blocked. */
      }
    }
    setRows((prev) =>
      remove ? prev.filter((row) => row.id !== changed[0].id) : reconcile(prev, changed),
    );
    window.dispatchEvent(new Event("planner-saved"));
    // Supersede pending reads. A new read also covers overlapping commits in
    // other tabs whose invalidation arrived before this response.
    void refresh();
  }

  async function commit(
    draft: Entry,
    file?: File,
    remove = false,
    original?: Entry,
  ): Promise<Entry> {
    const base = original || rows.find((r) => r.id === draft.id && r.rev === draft.rev);
    const path = "records/" + draft.id;
    try {
      if (remove) {
        await request(path + "?rev=" + draft.rev, "DELETE");
        publish([draft], true);
        return draft;
      }
      const store = async (item: Entry, before?: Entry) => {
        const rename =
          item.kind === "company" && before && before.title !== item.title.trim()
            ? await selectRename(before, item, rows, t)
            : undefined;
        const { related = [], ...result } = (await save(item, file, rename)) as Entry & {
          related?: Entry[];
        };
        publish([result, ...related]);
        return result;
      };
      try {
        return await store(draft, base);
      } catch (err) {
        if (!(err instanceof RecordError) || !draft.id || ![404, 409].includes(err.status))
          throw err;
        const current: Entry | null = await request(path).catch((e) => {
          if (e.status === 404) return null;
          throw e;
        });
        if (!current) {
          publish([draft], true);
          const choice = await ask({
            title: t("다른 화면에서 삭제한 기록입니다", "別の画面で削除された記録です"),
            message:
              draft.title +
              "\n" +
              t(
                "입력 내용을 새 기록으로 저장할 수 있습니다. 삭제된 첨부 파일은 복구할 수 없습니다.",
                "入力内容を新しい記録として保存できます。削除済みの添付ファイルは復元できません。",
              ),
            confirm: t("사본 저장", "コピーを保存"),
          });
          if (choice !== "confirm") throw Error(cancelMessage(t));
          return store({ ...draft, id: undefined, rev: undefined, fileName: undefined });
        }
        await refresh();
        if (current.removing) {
          err.removing = true;
          throw err;
        }
        if (current.rev === draft.rev)
          throw Error(
            t(
              "연결된 기록이 변경되어 저장을 보류했습니다. 변경할 대상을 다시 선택하세요.",
              "関連する記録が更新されました。保存先を再選択してください。",
            ),
          );
        if (file && current.fileName)
          throw Error(
            t(
              "다른 화면에서 이미 파일을 첨부했습니다. 기존 파일을 확인하세요.",
              "別の画面で添付済みです。ファイルを確認してください。",
            ),
          );
        const merged = await resolveConflict(base, draft, current, t, rows);
        return store(merged, current);
      }
    } catch (err) {
      if (remove && draft.id && err instanceof Error) {
        const fresh: Entry | undefined = await request(path).catch(() => undefined);
        if (fresh) {
          if (fresh.removing) Object.assign(err, { removing: true });
          publish([fresh]);
        } else void refresh();
      }
      if (err instanceof RecordError) err.message = t(err.message);
      throw err;
    }
  }
  return { rows, error, ready, refresh, commit };
}
