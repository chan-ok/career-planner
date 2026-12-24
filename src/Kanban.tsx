import { useText } from "./Preferences";
import { Switch } from "./shared/ui/Switch";
import { ExternalLink } from "./shared/ui/ExternalLink";
import { Plus, Search } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { blank, type Entry, type Open, stages } from "./records";
import {
  boardColumn, boardColumns, columnFields, proposeMove,
  stageSnapshot, visibleBoardColumns,
} from "./stages.js";
import { Select } from "./shared/ui/Select";
import { StageFilter } from "./StageFilter";
import { boardResults, previewText } from "./list-model.js";
import { jaText } from "./translations";
import { interviewFor } from "./editor/model";
import { useListState } from "./useListState";
import "./lists.css";

export function Badges({ row }: { row: Entry }) {
  const t = useText();
  const tags = [row.process, row.outcome, row.offerDecision].filter(Boolean);
  return tags.length ? (
    <span className="process-tags">
      {tags.map((tag) => (
        <span key={tag} className="tag" data-value={tag}>
          {row.phase === "면접" && (tag === "탈락" || tag === "통과")
            ? t(`면접 ${tag}`, `面接${t(tag)}`)
            : t(tag!)}
        </span>
      ))}
    </span>
  ) : null;
}

const destinations = ["검토중", ...boardColumns.filter(columnFields), "내정", "종료"];
const currentColumn = (row: Entry) =>
  row.stage === "전형 진행" ? boardColumn(row) : row.stage ?? stages[0];
const defaults = {
  query: "", filter: "", showClosed: false, hideEmpty: true, listView: false,
};

export function Kanban({
  rows, allRows = rows, open, update, initialFilter, onFilterChange,
}: {
  rows: Entry[];
  allRows?: Entry[];
  open: Open;
  update: (e: Entry) => Promise<void>;
  initialFilter?: string;
  onFilterChange?: (filter: string) => void;
}) {
  const t = useText();
  const changeStage = t("단계 변경", "選考段階を変更");
  const [view, change] = useListState("kanban", defaults, initialFilter, onFilterChange);
  const { query, filter, hideEmpty, listView } = view;
  const showClosed = filter === "종료" || view.showClosed;
  const [undo, setUndo] = useState<Entry>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const feedback = useRef<HTMLDivElement>(null);
  const { visible: list, hidden }: { visible: Entry[]; hidden: number } =
    boardResults(rows, view, jaText);
  const columns = stages.filter(
    (stage) =>
      (showClosed || stage !== "종료") &&
      (!hideEmpty || list.some((e) => e.stage === stage)),
  );
  const undoTarget = undo && rows.find((row) =>
    row.id === undo.id && row.rev === (undo.rev ?? 0) + 1,
  );
  const label = (column: string) => t(columnFields(column)?.process ?? column);

  async function save(next: Entry, previous?: Entry) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await update(next);
      setUndo(previous);
      requestAnimationFrame(() => {
        const card = document.querySelector<HTMLElement>(
          `.board [data-record-id="${CSS.escape(next.id!)}"] .record-body`,
        );
        (card ?? feedback.current)?.focus();
      });
    } catch (cause) {
      setError(t((cause as Error).message || "다시 시도"));
    } finally {
      setBusy(false);
    }
  }

  function move(row: Entry, stage: string, column?: string) {
    if (busy) return;
    const move = proposeMove(row, stage, column);
    if (!move) return;
    const next = { ...row, ...move.target };
    if (move.edit) open(next, "status");
    else void save(next, row);
  }

  function drop(ev: DragEvent, stage: string, column?: string) {
    ev.preventDefault();
    ev.stopPropagation();
    const row = rows.find((e) => e.id === ev.dataTransfer.getData("text/plain"));
    if (row) move(row, stage, column);
  }

  function card(e: Entry) {
    const context = [e.company, e.title].filter(Boolean).join(" · ");
    const current = currentColumn(e);
    const appointment = e.phase === "면접" && e.outcome === "예정"
      ? interviewFor(allRows, e)
      : undefined;
    return (
      <article
        className="paper record"
        draggable={!busy}
        data-record-id={e.id}
        key={e.id}
        onDragStart={(ev) => ev.dataTransfer.setData("text/plain", e.id!)}
      >
        <button className="record-body" onClick={() => open(e)}>
          {e.company && <small>{e.company}</small>}
          <b>{e.title}</b>
          <Badges row={e} />
          {appointment?.date && (
            <small>{[t("면접"), appointment.date, appointment.time].filter(Boolean).join(" ")}</small>
          )}
          {e.stage === "내정" && e.offerDate && (!e.offerDecision || e.offerDecision === "검토 중")
            ? <small>{t("회신 기한", "回答期限")} {e.offerDate}</small>
            : e.date && e.stage !== "종료" && <small>{t("마감")} {e.date}</small>}
          {e.note && <p>{previewText(e.note)}</p>}
        </button>
        <div className="card-tools">
          <Select
            label={`${context} ${changeStage}`}
            triggerLabel={changeStage}
            value={current}
            options={destinations.includes(current) ? destinations : [current, ...destinations]}
            optionLabel={label}
            onChange={(target) => stages.includes(target)
              ? move(e, target)
              : move(e, "전형 진행", target)}
          />
          {e.url && (
            <ExternalLink href={e.url} context={context}>
              {t("공고 열기", "求人を開く")}
            </ExternalLink>
          )}
        </div>
      </article>
    );
  }

  function lane(stage: string, items: Entry[], column?: string) {
    const fields = column ? columnFields(column) : {};
    const add = () => open(blank("job", { stage, ...fields }));
    return (
      <div
        className="lane"
        key={column ?? stage}
        data-phase={column}
        onDragOver={(ev) => (fields ? ev.preventDefault() : ev.stopPropagation())}
        onDrop={(ev) => drop(ev, stage, column)}
      >
        {column && (
          <div className="bar">
            <b>{t(column)} <small>{items.length}</small></b>
            {fields && (
              <button
                className="icon-button"
                aria-label={`${label(column)} ${t("공고 추가", "求人を追加")}`}
                onClick={add}
              >
                <Plus size={15} aria-hidden />
              </button>
            )}
          </div>
        )}
        {items.length > 0 && (
          <div className="lane-cards">{items.map(card)}</div>
        )}
        {!items.length && fields && (
          <button className="drop" onClick={add}
            aria-label={`${label(column ?? stage)} · ${t("공고 추가", "求人を追加")}`}>
            + {t("공고 추가", "求人を追加")}
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="tools kanban-tools">
        <label className="search">
          <Search size={17} aria-hidden />
          <input
            type="search"
            aria-label={t("공고 검색")}
            placeholder={t("기업·공고·전형 검색")}
            value={query}
            onChange={(e) => change({ query: e.target.value })}
          />
        </label>
        <StageFilter value={filter} onChange={(value) => change({
          filter: value, showClosed: value === "종료",
        })} />
        <small>{list.length}{t("건", "件")}</small>
        <div className="flex switches">
          <Switch label={t("단계별 목록", "段階別リスト")} checked={listView}
            set={(value) => change({ listView: value })} />
          <Switch label={t("빈 열 숨기기")} checked={hideEmpty}
            set={(value) => change({ hideEmpty: value })} />
          <Switch label={t("종료 표시")} checked={showClosed}
            set={(value) => change({ showClosed: value, filter: value || filter === "종료" ? "" : filter })} />
        </div>
      </div>
      <div className="board-feedback" ref={feedback} tabIndex={-1} role="status">
        {busy && t("저장 중")}
        {error && <p role="alert">{error}</p>}
        {undo && undoTarget && (
          <>
            <span>{undo.title} · {label(currentColumn(undoTarget))}</span>
            <button className="link" disabled={busy}
              onClick={() => save({ ...undoTarget, ...stageSnapshot(undo) })}>
              {t("실행 취소", "元に戻す")}
            </button>
          </>
        )}
      </div>
      {hidden > 0 && (query.trim() || !list.length) && (
        <div className="hidden-jobs">
          {!list.length && !query.trim() && t("모든 공고가 종료되었습니다.", "すべての求人が終了しています。")}
          <button className="soft" onClick={() => change({ showClosed: true })}>
            {t(`종료 공고 ${hidden}건 보기`, `終了した求人${hidden}件を表示`)}
          </button>
        </div>
      )}
      {!list.length && !hidden && (query.trim() || filter) ? (
        <div className="paper empty">
          <h2>{t("검색 결과가 없습니다")}</h2>
          <button className="soft" onClick={() => change({ query: "", filter: "" })}>
            {t("검색 조건 초기화", "検索条件をリセット")}
          </button>
        </div>
      ) : columns.length > 0 && (
        <div className="board job-board" role="region" tabIndex={0}
          aria-label={t("지원 현황", "応募状況")} data-layout={listView ? "list" : "board"}>
          {columns.map((stage) => {
            const items = list.filter((e) => e.stage === stage);
            const active = stage === "전형 진행";
            const sub = visibleBoardColumns(items, !hideEmpty);
            return (
              <section
                key={stage}
                data-stage={stage}
                style={{ flexGrow: active ? sub.length : 1 }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(ev) => drop(ev, stage)}
              >
                <div className="bar">
                  <div className="stage-heading">
                    <h3>
                      <i className={"dot s" + stages.indexOf(stage)} />
                      {t(stage)} <small>{items.length}</small>
                    </h3>
                  </div>
                  <button className="icon-button"
                    aria-label={`${t(stage)} ${t("공고 추가", "求人を追加")}`}
                    onClick={() => open(blank("job", { stage }))}
                  >
                    <Plus size={16} aria-hidden />
                  </button>
                </div>
                {active ? (
                  <div className="lanes">
                    {sub.map((column) =>
                      lane(stage, items.filter((e) => boardColumn(e) === column), column),
                    )}
                  </div>
                ) : lane(stage, items)}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
