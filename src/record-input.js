// Keep text literal. Only explicit web links may become navigation targets.
export function validLink(value) {
  if (typeof value !== "string") return false;
  const url = value.trim();
  if (!/^https?:\/\/[^/\\\s]/i.test(url) || /[\u0000-\u001f\u007f\\]/.test(url)) return false;
  if (!URL.canParse(url)) return false;
  const parsed = new URL(url);
  return !!parsed.hostname && !parsed.username && !parsed.password;
}

export function validDay(day) {
  return typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}

export function validTime(time) {
  return typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}
