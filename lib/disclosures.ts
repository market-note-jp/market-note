import { isDate, normalizeSearch } from './news-search.mjs';

export type Disclosure = {
  id: string; source: 'EDINET' | 'TDnet'; company: string; code: string; title: string;
  date: string; url?: string; referenceUrl?: string; keywords?: string[];
  filer?: string; edinetCode?: string; docTypeCode?: string; fundCode?: string;
};
export type DisclosureIndex = { updatedAt: string; from: string; through: string; records: Disclosure[] };
type Range = { from: string; through: string };
export type ArchiveMonth = { month: string; count: number; path: string };
export type Archive = Range & {
  version: 2; updatedAt: string; targetFrom: string; checkedDays: number; total: number;
  ranges: Range[]; months: ArchiveMonth[];
};
type UnknownMap = Record<string, unknown>;
const object = (v: unknown): v is UnknownMap => !!v && typeof v === 'object' && !Array.isArray(v);
const day = (v: unknown): v is string => typeof v === 'string' && isDate(v);
const timestamp = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const range = (v: unknown): v is Range & UnknownMap => object(v) && day(v.from) && day(v.through) && v.from <= v.through;
const monthPattern = /^\d{4}-(?:0[1-9]|1[012])$/;

function isEdinetRecord(value: unknown): value is Disclosure {
  if (!object(value)) return false;
  return value.source === 'EDINET' && typeof value.id === 'string' && /^S[0-9A-Z]{7}$/.test(value.id)
    && typeof value.company === 'string' && !!value.company.trim()
    && typeof value.title === 'string' && !!value.title.trim() && typeof value.code === 'string'
    && timestamp(value.date) && isDate(value.date.slice(0, 10))
    && (value.url === undefined || value.url === 'https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/' + value.id + '.pdf')
    && value.referenceUrl === undefined
    && ['filer', 'edinetCode', 'docTypeCode', 'fundCode'].every(field => value[field] === undefined || typeof value[field] === 'string')
    && (value.keywords === undefined || (Array.isArray(value.keywords) && value.keywords.every(k => typeof k === 'string')));
}

export function readDisclosureIndex(value: unknown): DisclosureIndex {
  if (!object(value) || !range(value) || !timestamp(value.updatedAt) || !Array.isArray(value.records)
      || !value.records.every(isEdinetRecord)) throw new Error('開示索引の形式を確認できません。');
  return { updatedAt: value.updatedAt, from: value.from, through: value.through, records: value.records };
}

function validMonth(value: unknown): value is ArchiveMonth {
  if (!object(value) || typeof value.month !== 'string' || !monthPattern.test(value.month) || !count(value.count)) return false;
  return typeof value.path === 'string' && new RegExp('^months/' + value.month + '-[0-9a-f]{16}\\.json$').test(value.path);
}

export function readArchive(value: unknown): Archive {
  if (!object(value) || value.version !== 2 || !timestamp(value.updatedAt) || !range(value) || !day(value.targetFrom)
      || !count(value.checkedDays) || !count(value.total) || !Array.isArray(value.ranges) || !value.ranges.every(range)
      || !Array.isArray(value.months) || !value.months.every(validMonth)
      || new Set(value.months.map(m => m.month)).size !== value.months.length
      || value.months.reduce((n, m) => n + m.count, 0) !== value.total) throw new Error('月別索引の形式を確認できません。');
  return { version: 2, updatedAt: value.updatedAt, from: value.from, through: value.through, targetFrom: value.targetFrom,
    checkedDays: value.checkedDays, total: value.total, ranges: value.ranges, months: value.months };
}

export function readMonth(value: unknown, part: ArchiveMonth): Disclosure[] {
  if (!object(value) || value.month !== part.month || !Array.isArray(value.records) || value.records.length !== part.count
      || !value.records.every(row => isEdinetRecord(row) && row.date.slice(0, 7) === part.month)
      || new Set(value.records.map(row => row.id)).size !== part.count) throw new Error('月別の開示資料を確認できません。');
  return value.records;
}

function newestFirst(a: Disclosure, b: Disclosure) {
  return Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id);
}

export function mergeDisclosures(references: Disclosure[], current?: DisclosureIndex) {
  const map = new Map<string, Disclosure>();
  for (const row of references) map.set(row.source + ':' + row.id, row);
  for (const row of current?.records ?? []) {
    const key = row.source + ':' + row.id;
    const citation = map.get(key);
    map.set(key, citation ? { ...row, referenceUrl: citation.referenceUrl } : row);
  }
  return [...map.values()].sort(newestFirst);
}

export function filterDisclosures(rows: Disclosure[], query: string, source: string, year = '') {
  const tokens = normalizeSearch(query).split(/\s+/u).filter(Boolean);
  return rows.filter(row => {
    if ((source && row.source !== source) || (year && !row.date.startsWith(year + '-'))) return false;
    if (!tokens.length) return true;
    const text = normalizeSearch([row.company, row.code, row.title, row.id, row.filer, row.edinetCode,
      row.fundCode, row.docTypeCode, ...(row.keywords ?? [])].join(' '));
    return tokens.every(token => text.includes(token));
  });
}

export const pageSize = 40;
export type ResultPage = { rows: Disclosure[]; page: number; count: number; exact: boolean; next: boolean; deferred?: boolean };
export function localPage(rows: Disclosure[], requested: number): ResultPage {
  const page = Math.min(requested, Math.max(1, Math.ceil(rows.length / pageSize)));
  return { page, rows: rows.slice((page - 1) * pageSize, page * pageSize), count: rows.length, exact: true, next: page * pageSize < rows.length };
}

type MonthLoader = (part: ArchiveMonth, signal: AbortSignal) => Promise<Disclosure[]>;

// Search newest first, reading older months only to fill the requested page. Remember
// the match count per searched month so a later page can skip already-scanned months.
export function createArchiveSearch(archive: Archive, references: Disclosure[], q: string, source: string, year: string) {
  const citations = new Map(references.filter(r => r.source === 'EDINET').map(r => [r.id, r]));
  const parts = new Map(archive.months.filter(m => source !== 'TDnet' && (!year || m.month.startsWith(year + '-'))).map(m => [m.month, m]));
  const retained = references.filter(r => {
    if (r.source !== 'EDINET') return true;
    // Within covered dates the official archive controls citation visibility, including withdrawals.
    const date = r.date.slice(0, 10);
    return !archive.ranges.some(span => span.from <= date && date <= span.through);
  });
  const standalone = filterDisclosures(retained, q, source, year);
  const months = [...new Set([...parts.keys(), ...standalone.map(r => r.date.slice(0, 7))])].sort().reverse();
  const counts = new Map<string, number>();

  async function lookup(requested: number, load: MonthLoader, signal: AbortSignal,
      progress?: (scanned: number, total: number) => void, monthBudget = Infinity): Promise<ResultPage> {
    let seen = 0;
    let newMonths = 0;
    let deferred = false;
    const rows: Disclosure[] = [];
    const offset = (requested - 1) * pageSize;
    for (const [i, month] of months.entries()) {
      signal.throwIfAborted();
      const known = counts.get(month);
      if (known !== undefined && seen + known <= offset) {
        seen += known;
        continue;
      }
      const part = parts.get(month);
      if (part?.count && known === undefined && ++newMonths > monthBudget) {
        deferred = true;
        break;
      }
      progress?.(i + 1, months.length);
      const raw = part && part.count ? await load(part, signal) : [];
      signal.throwIfAborted();
      const ids = new Set(raw.map(r => r.id));
      const matches = standalone.filter(r => r.date.startsWith(month) && (r.source !== 'EDINET' || !ids.has(r.id)));
      for (const row of filterDisclosures(raw, q, source, year)) {
        const reference = citations.get(row.id);
        matches.push(reference ? { ...row, referenceUrl: reference.referenceUrl } : row);
      }
      matches.sort(newestFirst);
      counts.set(month, matches.length);
      rows.push(...matches.slice(Math.max(0, offset - seen), Math.max(0, offset + pageSize - seen)));
      seen += matches.length;
      if (seen > offset + pageSize) break;
    }
    const exact = counts.size === months.length;
    const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    if (exact && requested > lastPage) return lookup(lastPage, load, signal, progress);
    return { rows, page: requested, count: total, exact, next: total > offset + pageSize, deferred };
  }
  return lookup;
}
