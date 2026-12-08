import { isDate, normalizeSearch } from './news-search.mjs';

export type Disclosure = {
  id: string; source: 'EDINET' | 'TDnet'; company: string; code: string; title: string;
  date: string; url: string; referenceUrl?: string; keywords?: string[];
};
export type DisclosureIndex = { updatedAt: string; from: string; through: string; records: Disclosure[] };

function publicEdinetDocument(url: string, id: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.origin === 'https://disclosure2dl.edinet-fsa.go.jp'
      && parsed.pathname === '/searchdocument/pdf/' + id + '.pdf'
      && !parsed.username && !parsed.password && !parsed.search;
  } catch {
    return false;
  }
}

function isEdinetRecord(value: unknown): value is Disclosure {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return row.source === 'EDINET' && typeof row.id === 'string' && /^[A-Z0-9]{8}$/.test(row.id)
    && typeof row.company === 'string' && row.company.trim() !== ''
    && typeof row.title === 'string' && row.title.trim() !== ''
    && typeof row.code === 'string' && typeof row.date === 'string'
    && isDate(row.date.slice(0, 10)) && Number.isFinite(Date.parse(row.date))
    && typeof row.url === 'string' && publicEdinetDocument(row.url, row.id)
    && row.referenceUrl === undefined
    && (row.keywords === undefined || (Array.isArray(row.keywords) && row.keywords.every(k => typeof k === 'string')));
}

export function readDisclosureIndex(value: unknown): DisclosureIndex {
  if (!value || typeof value !== 'object') throw new Error('開示索引を読み込めません。');
  const data = value as Record<string, unknown>;
  if (typeof data.updatedAt !== 'string' || !Number.isFinite(Date.parse(data.updatedAt))
    || typeof data.from !== 'string' || !isDate(data.from)
    || typeof data.through !== 'string' || !isDate(data.through) || data.from > data.through
    || !Array.isArray(data.records) || !data.records.every(isEdinetRecord)) {
    throw new Error('開示索引の形式を確認できません。');
  }
  return { updatedAt: data.updatedAt, from: data.from, through: data.through, records: data.records };
}

export function mergeDisclosures(references: Disclosure[], current?: DisclosureIndex) {
  const map = new Map<string, Disclosure>();
  for (const row of references) map.set(row.source + ':' + row.id, row);
  for (const row of current?.records ?? []) {
    const key = row.source + ':' + row.id;
    const reference = map.get(key);
    map.set(key, reference ? { ...row, referenceUrl: reference.referenceUrl } : row);
  }
  return [...map.values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)
    || a.id.localeCompare(b.id));
}

export function filterDisclosures(rows: Disclosure[], query: string, source: string) {
  const tokens = normalizeSearch(query).split(/\s+/u).filter(Boolean);
  return rows.filter(row => {
    if (source && row.source !== source) return false;
    const haystack = normalizeSearch([row.company, row.code, row.title, row.id, ...(row.keywords ?? [])].join(' '));
    return tokens.every(word => haystack.includes(word));
  });
}
