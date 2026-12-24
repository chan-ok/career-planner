import { useText } from "./Preferences";
import { Select } from "./shared/ui/Select";
import { ExternalLink } from "./shared/ui/ExternalLink";
import { Paperclip, Search } from "lucide-react";
import { stages, labels, type Entry, type Kind, type Open } from "./records";
import { categories } from "./Editor";
import { matchesRecord, previewText, shortFilename } from "./list-model.js";
import { useListState } from "./useListState";
import { jaText } from "./translations";
import "./lists.css";

export function Board({ kind, rows, open }: {
  kind: Kind;
  rows: Entry[];
  open: Open;
}) {
  const t = useText();
  const [{ query, filter }, change] = useListState(kind, { query: "", filter: "" });
  const all = rows.filter((e) => e.kind === kind);
  const list = all.filter((e) =>
    matchesRecord(e, query, jaText) &&
    (!filter || (kind === "job" ? e.stage : e.category) === filter),
  );
  const options =
    kind === "job"
      ? stages
      : kind in categories
        ? categories[kind as keyof typeof categories]
        : [];
  const searchLabel = [
    kind === "interview" ? t("저장 기록", "保存した記録") : t(labels[kind]), t("검색"),
  ].join(" ");
  function card(e: Entry) {
    return (
      <article className="paper record" key={e.id} data-record-id={e.id}>
        <button className="record-body" onClick={() => open(e)}>
          <small>
            {[
              e.company,
              e.category && t(e.category),
              e.stage && t(e.stage),
              e.date,
              e.location,
            ].filter(Boolean).join(" · ") || t(labels[kind])}
          </small>
          <b>{e.title}</b>
          {(e.answer || e.note) && <p>{previewText(e.answer || e.note)}</p>}
          {e.fileName && (
            <small className="file-caption" title={e.fileName}>
              <Paperclip size={13} aria-hidden />
              <span>{shortFilename(e.fileName)}</span>
            </small>
          )}
        </button>
        {e.url && (
          <ExternalLink href={e.url} context={[e.company, e.title].filter(Boolean).join(" · ")}>
            {t("링크 열기")}
          </ExternalLink>
        )}
      </article>
    );
  }
  if (!all.length) return null;
  return (
    <>
      <div className="tools">
        <label className="search">
          <Search size={17} aria-hidden />
          <input
            type="search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={query}
            onChange={(e) => change({ query: e.target.value })}
          />
        </label>
        {options.length > 0 && (
          <Select
            label="분류 필터"
            value={filter}
            options={["", ...options, ...(kind === "interview" ? ["패널 면접"] : [])]}
            onChange={(filter) => change({ filter })}
          />
        )}
        <small>{list.length}{t("건", "件")}</small>
      </div>
      {list.length ? (
        <div className="records">{list.map(card)}</div>
      ) : (
        <div className="paper empty">
          <h2>{t("검색 결과가 없습니다")}</h2>
          <button className="soft" onClick={() => change({ query: "", filter: "" })}>
            {t("검색 조건 초기화", "検索条件をリセット")}
          </button>
        </div>
      )}
    </>
  );
}
