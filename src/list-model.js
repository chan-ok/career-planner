import { boardColumn, koLabel, matchesStage, waiting } from "./stages.js";

export function searchKey(value) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
}

// Match display labels as well as persisted values in both languages.
// User-authored text must never be passed to a translation function.
export function matchesRecord(row, query, japanese) {
  const term = searchKey(query);
  if (!term) return true;
  const labels = [
    row.stage, row.phase, row.process, row.outcome, row.category, row.offerDecision,
    row.stage === "전형 진행" && boardColumn(row),
    waiting(row) && "결과 대기",
  ].filter(Boolean);
  return [
    [row.company, row.title].filter(Boolean).join(" "), row.location, row.note, row.answer, row.fileName,
    ...labels.flatMap((label) => [label, koLabel(label), Object.hasOwn(japanese, label) && japanese[label]]),
  ].some((value) => value && searchKey(value).includes(term));
}

export function boardResults(rows, { query, filter, showClosed }, japanese) {
  const matching = rows.filter((row) =>
    matchesStage(row, filter) && matchesRecord(row, query, japanese),
  );
  const visible = showClosed || filter === "종료"
    ? matching
    : matching.filter((row) => row.stage !== "종료");
  return { visible, hidden: matching.length - visible.length };
}

// Legacy jobs only know a company name. Preserve their name-based grouping
// without assigning them arbitrarily to one of several same-named companies.
export function companyGroups(rows, { query, filter }, japanese) {
  const firms = rows.filter((row) => row.kind === "company");
  const groups = new Map();
  const names = new Map();
  for (const firm of firms) {
    const key = firm.id;
    groups.set(key, { key, name: firm.title, firm, offers: [] });
    names.set(firm.title, names.has(firm.title) ? null : key);
  }
  for (const job of rows) {
    if (job.kind !== "job" || !matchesStage(job, filter)) continue;
    const name = job.company || "";
    const key = job.companyId || names.get(name) || "legacy:" + name;
    if (!groups.has(key)) groups.set(key, { key, name, offers: [] });
    const group = groups.get(key);
    if (matchesRecord(job, query, japanese) ||
        (group.firm && matchesRecord(group.firm, query, japanese))) {
      group.offers.push(job);
    }
  }
  return [...groups.values()].filter((group) => group.offers.length > 0 ||
    (!filter && group.firm && matchesRecord(group.firm, query, japanese)));
}

// Preview only. Preserve numbered steps and literal technology names such as
// C#, C++, snake_case and Node.js 24. The editor still receives the full note.
export function previewText(source) {
  return source.slice(0, 2000)
    .replace(/^`{3}[^\n]*/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+])\s+(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/(\*\*|~~|`)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])(__|[_*])(?=\S)(.+?)(?<=\S)\2(?![\w*])/g, "$1$3")
    .replace(/\s+/g, " ")
    .trim();
}

export function shortFilename(name, limit = 30) {
  const chars = Array.from(name);
  if (chars.length <= limit) return name;
  const dot = chars.lastIndexOf(".");
  const tail = dot > 0 && chars.length - dot <= 12 ? chars.slice(dot) : chars.slice(-6);
  return [...chars.slice(0, limit - tail.length - 1), "…", ...tail].join("");
}
