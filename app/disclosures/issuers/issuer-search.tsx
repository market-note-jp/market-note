'use client';

import Link from 'next/link';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { isDate, normalizeSearch } from '../../../lib/news-search.mjs';

type Issuer = [edinetCode: string, name: string, ticker: string, listing: string];
type Directory = { asOf: string; count: number; listedCount: number; rows: Issuer[] };
type Seed = { asOf: string; count: number; listedCount: number; preview: string[][] };
const currentDataUrl = 'https://raw.githubusercontent.com/market-note-jp/market-note/edinet-issuers/issuers.json';
const pageSize = 25;

function validateDirectory(value: unknown, earliest: string): Directory {
  if (!value || typeof value !== 'object') throw new Error();
  const dir = value as Directory;
  if (typeof dir.asOf !== 'string' || !isDate(dir.asOf) || dir.asOf < earliest || !Array.isArray(dir.rows) ||
      !dir.rows.length || dir.rows.length !== dir.count || !Number.isSafeInteger(dir.listedCount)) throw new Error();
  let listed = 0;
  const codes = new Set<string>();
  for (const row of dir.rows) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every(field => typeof field === 'string')) throw new Error();
    const [code, name, ticker, listing] = row;
    if (!/^E[0-9]{5}$/.test(code) || codes.has(code) || !name.trim() ||
      (ticker && !/^[A-Z0-9]{4,5}$/.test(ticker)) || !['', '上場', '非上場'].includes(listing)) throw new Error();
    codes.add(code);
    if (listing === '上場') listed += 1;
  }
  if (listed !== dir.listedCount) throw new Error();
  return dir;
}

function subscribe(callback: () => void) {
  window.addEventListener('popstate', callback);
  window.addEventListener('issuer-search', callback);
  return () => {
    window.removeEventListener('popstate', callback);
    window.removeEventListener('issuer-search', callback);
  };
}

function getSearch() { return window.location.search; }
function serverSearch() { return ''; }

function changeQuery(params: URLSearchParams) {
  const search = params.toString();
  const url = window.location.pathname + (search ? '?' + search : '');
  if (window.location.pathname + window.location.search === url) return;
  window.history.pushState(null, '', url);
  window.dispatchEvent(new Event('issuer-search'));
}

export default function IssuerSearch({ dataUrl, seed }: { dataUrl: string; seed: Seed }) {
  const [loaded, setLoaded] = useState<{ directory: Directory; url: string } | null>(null);
  const [error, setError] = useState(false);
  const search = useSyncExternalStore(subscribe, getSearch, serverSearch);
  const params = new URLSearchParams(search);
  const q = (params.get('q') ?? '').slice(0, 100);
  const listed = params.get('listed') === '1';
  const page = Number(params.get('page'));
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      for (const url of [currentDataUrl, dataUrl]) {
        try {
          const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer',
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]) });
          if (!response.ok) throw new Error();
          const directory = validateDirectory(await response.json(), seed.asOf);
          if (!controller.signal.aborted) setLoaded({ directory, url });
          return;
        } catch {
          if (controller.signal.aborted) return;
        }
      }
      setError(true);
    }
    void load();
    return () => controller.abort();
  }, [dataUrl, seed.asOf]);

  const results = useMemo(() => {
    const parts = normalizeSearch(q).split(/\s+/).filter(Boolean);
    return (loaded?.directory.rows ?? seed.preview).filter(([edinet, name, ticker, status]) => {
      if (listed && status !== '上場') return false;
      if (!parts.length) return true;
      const key = normalizeSearch([edinet, name, ticker, ticker.length === 4 ? ticker + '0' : ''].join(' '));
      return parts.every(part => key.includes(part));
    });
  }, [q, listed, loaded, seed.preview]);
  const complete = loaded !== null;
  const needsFullList = !complete && (q !== '' || listed || page > 1);
  const stats = loaded?.directory ?? seed;
  const resultCount = complete ? results.length : stats.count;
  const pages = Math.max(1, Math.ceil(resultCount / pageSize));
  const current = Math.min(pages, Number.isSafeInteger(page) && page > 0 ? page : 1);

  function navigate(nextQ: string, onlyListed: boolean, nextPage = 1) {
    const next = new URLSearchParams();
    if (nextQ.trim()) next.set('q', nextQ.trim());
    if (onlyListed) next.set('listed', '1');
    if (nextPage > 1) next.set('page', String(nextPage));
    changeQuery(next);
  }

  return <>
    <div className="disclosures-scope">
      <p>{stats.asOf}時点の登録は{stats.count.toLocaleString('ja-JP')}件。うち上場区分が「上場」の提出者は{stats.listedCount.toLocaleString('ja-JP')}件です。</p>
      <a className="disclosures-reference" href={loaded?.url ?? dataUrl}>名簿をJSONで開く</a>
    </div>
    <form className="disclosures-form" role="search" aria-label="EDINET提出者名簿を検索" onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      navigate(String(values.get('q') ?? ''), values.get('listed') === '1');
    }}>
      <div className="news-search-form">
        <Search size={20} aria-hidden="true" />
        <input key={q} defaultValue={q} name="q" type="search" maxLength={100}
          aria-label="企業名・証券コード・EDINETコード" placeholder="企業名・証券コード・EDINETコード" />
        <button type="submit">検索</button>
      </div>
      <label className="disclosures-select">
        <input type="checkbox" name="listed" value="1" checked={listed} onChange={event => {
          const input = event.currentTarget.form?.elements.namedItem('q') as HTMLInputElement | null;
          navigate(input?.value ?? q, event.currentTarget.checked);
        }} /> 上場のみ
      </label>
    </form>
    <section className="disclosures-results" aria-label="提出者の検索結果">
      {error && <p role="alert">名簿全体を読み込めませんでした。ページを再読み込みしてください。</p>}
      {needsFullList && error ? null : needsFullList ?
        <p role="status">提出者名簿を読み込んでいます。</p> : <>
          <h2 aria-live="polite">検索結果 <span>{resultCount.toLocaleString('ja-JP')}件</span></h2>
          {!results.length && <p>該当する法人・組合はありません。名称の一部やコードで検索できます。</p>}
          <ul>{results.slice((current - 1) * pageSize, current * pageSize).map(([edinet, name, ticker, status]) =>
            <li key={edinet}>
              <h3><Link prefetch={false} href={{ pathname: '/disclosures', query: { q: ticker || edinet, source: 'EDINET' } }}>{name}</Link></h3>
              <p className="disclosures-meta">
                <span>EDINET {edinet}</span>{ticker && <span>証券コード {ticker}</span>}{status && <span>{status}</span>}
              </p>
            </li>
          )}</ul>
          {pages > 1 && <nav aria-label="提出者名簿のページ" className="disclosures-pager">
            <button type="button" disabled={current === 1} onClick={() => navigate(q, listed, current - 1)}>前へ</button>
            <span>{current} / {pages}</span>
            <button type="button" disabled={current === pages} onClick={() => navigate(q, listed, current + 1)}>次へ</button>
          </nav>}
        </>}
    </section>
  </>;
}
