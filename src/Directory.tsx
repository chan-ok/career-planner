import { useText } from "./Preferences";
import { Building2, Plus, Search } from "lucide-react";
import { blank, type Entry, type Open } from "./records";
import { companyGroups } from "./list-model.js";
import { jaText } from "./translations";
import { useListState } from "./useListState";
import { StageFilter } from "./StageFilter";
import { Badges } from "./Kanban";
import "./lists.css";

export function Directory({
  rows,
  open,
  initialFilter,
  onFilterChange,
}: {
  rows: Entry[];
  open: Open;
  initialFilter?: string;
  onFilterChange?: (filter: string) => void;
}) {
  const t = useText();
  const [view, change] = useListState(
    "directory",
    { query: "", filter: "" },
    initialFilter,
    onFilterChange,
  );
  const groups: { key: string; name: string; firm?: Entry; offers: Entry[] }[] =
    companyGroups(rows, view, jaText);
  return (
    <>
      <div className="tools">
        <label className="search">
          <Search size={17} aria-hidden />
          <input
            type="search"
            aria-label={t("기업·공고 검색")}
            placeholder={t("기업·공고 검색")}
            value={view.query}
            onChange={(e) => change({ query: e.target.value })}
          />
        </label>
        <StageFilter value={view.filter} onChange={(filter) => change({ filter })} />
        <button className="soft" onClick={() => open(blank("company"))}>
          <Plus size={16} aria-hidden />
          {t("기업 추가")}
        </button>
      </div>
      {groups.map(({ key, name, firm, offers }) => (
        <section key={key} className="paper company-group">
          <div className="company-head">
            <Building2 size={17} aria-hidden />
            <div>
              <h3 title={name}>{name || t("기업 미지정")}</h3>
              <small>{t("공고")} {offers.length}{t("건", "件")}</small>
            </div>
            <button
              className="icon-button link"
              aria-label={`${name || t("기업 미지정")} ${t("공고 추가", "求人を追加")}`}
              onClick={() => open(blank("job", { company: name, companyId: firm?.id }))}
            >
              <Plus size={18} aria-hidden />
            </button>
          </div>
          {firm ? (
            <button
              className="link record-body"
              data-record-id={firm.id}
              aria-label={`${name} ${t("기업 정보")}`}
              onClick={() => open(firm)}
            >
              {[t("기업 정보"), firm.category && t(firm.category), firm.location].filter(Boolean).join(" · ")}
            </button>
          ) : name && (
            <button
              className="link"
              aria-label={`${name} ${t("기업 추가")}`}
              onClick={() => open(blank("company", { title: name }))}
            >
              {t("기업 추가")}
            </button>
          )}
          {offers.map((job) => (
            <button
              key={job.id}
              className="offer record-body"
              data-record-id={job.id}
              onClick={() => open(job)}
            >
              <b>{job.title}</b>
              <small>{t(job.phase || job.stage || "")}</small>
              <Badges row={job} />
              {job.date && <small>{job.date}</small>}
            </button>
          ))}
        </section>
      ))}
      {!groups.length && (view.query || view.filter) && (
        <div className="paper empty">
          {t("검색 결과가 없습니다.")}
          <button className="soft" onClick={() => change({ query: "", filter: "" })}>
            {t("검색 조건 초기화", "検索条件をリセット")}
          </button>
        </div>
      )}
    </>
  );
}
