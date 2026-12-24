import japan from "@holiday-jp/holiday_jp";
import * as korea from "@hyunbinseo/holidays-kr/all";
const kr: Record<string, readonly string[]> = Object.assign(
  {},
  ...Object.values(korea),
);
const jp: Record<string, { name: string }> = japan.holidays;
export function holidays(
  date: string,
  options: { jpDays: boolean; krDays: boolean },
) {
  const labels: string[] = [];
  if (options.jpDays && jp[date]) labels.push("JP · " + jp[date].name);
  if (options.krDays && kr[date]) labels.push("KR · " + kr[date].join(" / "));
  return labels;
}
