import { isDate } from './news-search.mjs';

export const holdingsUrl = 'https://raw.githubusercontent.com/market-note-jp/market-note/disclosure-data/large-holdings.json';
export const kinds = { initial: '大量保有', change: '変更', correction: '訂正', other: 'その他' } as const;
export type HoldingKind = keyof typeof kinds;
export type Holding = {
  id: string; date: string; kind: HoldingKind; title: string; filer: string;
  issuer: { name: string; code: string } | null; pdf: boolean;
};
export type Holdings = { version: 1; updatedAt: string; days: string[]; records: Holding[] };

const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object';
const day = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && isDate(v);
const timestamp = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/.test(v) && Number.isFinite(Date.parse(v));

function holding(value: unknown): value is Holding {
  if (!object(value)) return false;
  const issuer = value.issuer;
  return typeof value.id === 'string' && /^S[A-Z0-9]{7}$/.test(value.id)
    && (day(value.date) || timestamp(value.date)) && typeof value.kind === 'string' && Object.hasOwn(kinds, value.kind)
    && typeof value.title === 'string' && Boolean(value.title) && typeof value.filer === 'string' && typeof value.pdf === 'boolean'
    && (issuer === null || (object(issuer) && typeof issuer.name === 'string' && Boolean(issuer.name)
      && typeof issuer.code === 'string' && /^(?:[A-Z0-9]{4,5})?$/.test(issuer.code)));
}

export function readHoldings(value: unknown): Holdings {
  if (!object(value) || value.version !== 1 || !timestamp(value.updatedAt)
      || !Array.isArray(value.days) || value.days.length > 7 || !value.days.every(day)
      || new Set(value.days).size !== value.days.length
      || !Array.isArray(value.records) || !value.records.every(holding)) throw new Error('Invalid EDINET holdings feed');
  const days = [...value.days].sort().reverse();
  const records = value.records;
  if (records.some(row => !days.includes(row.date.slice(0, 10))) || new Set(records.map(row => row.id)).size !== records.length) {
    throw new Error('Inconsistent EDINET holdings feed');
  }
  return { version: 1, updatedAt: value.updatedAt, days, records };
}

export function matchesHolding(row: Holding, term: string) {
  const text = [row.issuer?.name, row.issuer?.code, row.filer, row.title, row.id].join(' ').normalize('NFKC').toLowerCase();
  const tokens = term.normalize('NFKC').trim().toLowerCase().split(/\s+/u);
  return tokens.every(token => text.includes(token));
}
