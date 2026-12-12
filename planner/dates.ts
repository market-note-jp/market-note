export const DAYS = [..."日月火水木金土"];
export const pad = (n: number) => String(n).padStart(2, "0");
export const tokyo = (t: Date | number = Date.now()) => new Date(+t + 32400000).toISOString().slice(0, 16);
export const today = () => tokyo().slice(0, 10);
export const day = (d: string) => new Date(d.slice(0, 10) + "T00:00:00Z");
export const offset = (d: string, n: number) => new Date(+day(d) + n * 86400000).toISOString().slice(0, 10);
export const weekday = (d: string) => day(d).getUTCDay();
export const monthStart = (d: string) => d.slice(0, 7) + "-01";
export const monthOffset = (d: string, n: number) => {
  const x = day(monthStart(d));
  x.setUTCMonth(x.getUTCMonth() + n);
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
  x.setUTCDate(Math.min(last, Number(d.slice(8, 10))));
  return x.toISOString().slice(0, 10);
};
export const dayList = (from: string, count: number) =>
  Array.from({ length: count }, (_, i) => offset(from, i));
export function grid(d: string, monday: boolean) {
  const first = monthStart(d),
    margin = (weekday(first) + (monday ? 6 : 0)) % 7;
  const num = Number(offset(monthOffset(first, 1), -1).slice(8));
  return dayList(offset(first, -margin), Math.max(35, Math.ceil((num + margin) / 7) * 7));
}
export const parts = (d: string) => [Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10))];
export const md = (s: string) => Number(s.slice(5, 7)) + "月" + Number(s.slice(8, 10)) + "日";
export const dateLabel = (s: string) => md(s) + "（" + DAYS[weekday(s)] + "）";
export const isDay = (d: unknown): d is string =>
  typeof d === "string" &&
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  d >= "1900-01-01" &&
  d <= "2199-12-31" &&
  Number.isFinite(+day(d)) &&
  offset(d, 0) === d;
export const isMoment = (v: unknown): v is string =>
  typeof v === "string" && isDay(v.slice(0, 10)) && /^T([01]\d|2[0-3]):[0-5]\d$/.test(v.slice(10));
export type Photo = { id: string; caption: string };
export type Entry = {
  id: string;
  kind: "event" | "memo" | "holiday";
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  busy: boolean;
  color: number;
  note: string;
  links: string[];
  photos: Photo[];
  version: number;
  updated?: string;
};
export const blank = { note: "", links: [] as string[], photos: [] as Photo[], version: 0 };
export function onDay(e: Entry, d: string) {
  return e.start < d + "T24:00" && e.end > d + "T00:00";
}
export const lastDay = (e: Entry) => (e.end.endsWith("T00:00") ? offset(e.end, -1) : e.end.slice(0, 10));
export function displayTime(e: Entry, d?: string) {
  if (e.allDay) return "終日";
  const a = e.start.slice(11),
    b = e.end.slice(11);
  if (d) return (d > e.start.slice(0, 10) ? "0:00" : a) + " – " + (d < e.end.slice(0, 10) ? "24:00" : b);
  return a + " – " + (e.start.slice(0, 10) === e.end.slice(0, 10) ? "" : md(e.end) + " ") + b;
}
export const hasContent = (e: Entry) => !!(e.note || e.photos.length || e.links.length);
export const parseURL = (v: string) => {
  try {
    const x = new URL(v);
    if (["https:", "http:"].includes(x.protocol) && !x.username && !x.password) return x;
  } catch {}
  return null;
};
export function createLink(e: Entry) {
  const stamp = (s: string) =>
    e.allDay
      ? s.slice(0, 10).replaceAll("-", "")
      : new Date(s + ":00+09:00").toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: stamp(e.start) + "/" + stamp(e.end),
    stz: "Asia/Tokyo",
    etz: "Asia/Tokyo",
  });
  return "https://calendar.google.com/calendar/r/eventedit?" + params;
}
export function timeSpan(d: string, h: number = 9) {
  const t = pad(h) + ":00";
  return { start: d + "T" + t, end: h === 23 ? offset(d, 1) + "T00:00" : d + "T" + pad(h + 1) + ":00" };
}
export const makeEntry = (d: string, memo = false): Entry => ({
  id: memo ? "m_" + d : "e_" + crypto.randomUUID(),
  kind: memo ? "memo" : "event",
  title: memo ? "この日のメモ" : "",
  ...timeSpan(d),
  ...(memo ? { start: d + "T00:00", end: offset(d, 1) + "T00:00" } : {}),
  allDay: memo,
  busy: !memo,
  color: memo ? 4 : 0,
  ...blank,
});
