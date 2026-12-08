'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { formatNewsDate } from '../../lib/news-search.mjs';
import { createArchiveSearch, filterDisclosures, localPage, mergeDisclosures, pageSize, readArchive,
  readDisclosureIndex, readMonth, type Archive, type ArchiveMonth, type Disclosure,
  type DisclosureIndex, type ResultPage } from '../../lib/disclosures';

const dataRoot = 'https://raw.githubusercontent.com/market-note-jp/market-note/disclosure-data/';
const officialSearch = 'https://disclosure2.edinet-fsa.go.jp/';
type Catalog = { kind: 'loading' | 'missing' | 'error' } | { kind: 'legacy'; data: DisclosureIndex } | { kind: 'archive'; data: Archive };
type Scan = { key: string; state: 'loading' | 'cancelled' | 'error' | 'ready'; progress?: string; result?: ResultPage };

function subscribeToUrl(callback: () => void) {
  window.addEventListener('popstate', callback);
  window.addEventListener('disclosure-search', callback);
  return () => {
    window.removeEventListener('popstate', callback);
    window.removeEventListener('disclosure-search', callback);
  };
}
const getSearch = () => window.location.search;
const serverSearch = () => '';

async function download(path: string, signal: AbortSignal, immutable = false): Promise<Response> {
  // Bound individual requests as well as allowing a long scan to be cancelled at any time.
  return fetch(dataRoot + path, { credentials: 'omit', referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]), cache: immutable ? 'force-cache' : 'no-cache' });
}

async function loadCatalog(signal: AbortSignal): Promise<Catalog> {
  const manifest = await download('manifest.json', signal);
  if (manifest.ok) return { kind: 'archive', data: readArchive(await manifest.json()) };
  if (manifest.status !== 404) throw new Error();
  const previous = await download('index.json', signal);
  if (previous.status === 404) return { kind: 'missing' };
  if (!previous.ok) throw new Error();
  return { kind: 'legacy', data: readDisclosureIndex(await previous.json()) };
}

export default function DisclosureExplorer({ references }: { references: Disclosure[] }) {
  const [catalog, setCatalog] = useState<Catalog>({ kind: 'loading' });
  const [refresh, setRefresh] = useState(0);
  const [scan, setScan] = useState<Scan>();
  const [extension, setExtension] = useState({ key: '', run: 0 });
  const controller = useRef<AbortController | null>(null);
  const cache = useRef(new Map<string, Disclosure[]>());
  const search = useSyncExternalStore(subscribeToUrl, getSearch, serverSearch);
  const params = new URLSearchParams(search);
  const q = (params.get('q') || '').slice(0, 300);
  const source = params.get('source');
  const selected = source === 'EDINET' || source === 'TDnet' ? source : '';
  const yearParam = params.get('year') || '';
  const year = /^\d{4}$/.test(yearParam) ? yearParam : '';
  const requested = Math.max(1, Math.min(1000000, Math.trunc(Number(params.get('page'))) || 1));
  const archive = catalog.kind === 'archive' ? catalog.data : undefined;
  const legacy = catalog.kind === 'legacy' ? catalog.data : undefined;
  const local = useMemo(() => mergeDisclosures(references, legacy), [references, legacy]);
  const localResult = useMemo(() => localPage(filterDisclosures(local, q, selected, year), requested), [local, q, selected, year, requested]);
  const lookup = useMemo(() => archive && selected !== 'TDnet'
    ? createArchiveSearch(archive, references, q, selected, year) : undefined, [archive, references, q, selected, year]);
  const key = JSON.stringify([q, selected, year, requested, archive?.updatedAt, refresh]);
  const wideSearch = extension.key === key;
  const result = lookup ? (scan?.key === key && scan.result ? scan.result : undefined) : localResult;
  const phase = lookup ? (scan?.key === key ? scan.state : 'loading') : undefined;

  useEffect(() => {
    const abort = new AbortController();
    loadCatalog(abort.signal).then(data => { if (!abort.signal.aborted) setCatalog(data); })
      .catch(() => { if (!abort.signal.aborted) setCatalog({ kind: 'error' }); });
    return () => abort.abort();
  }, [refresh]);

  useEffect(() => {
    if (!lookup) return;
    const abort = new AbortController();
    controller.current = abort;
    async function load(part: ArchiveMonth, signal: AbortSignal) {
      let rows = cache.current.get(part.path);
      if (!rows) {
        const response = await download(part.path, signal, true);
        if (!response.ok) throw new Error();
        rows = readMonth(await response.json(), part);
      }
      signal.throwIfAborted();
      cache.current.delete(part.path);
      cache.current.set(part.path, rows);
      if (cache.current.size > 3) cache.current.delete(cache.current.keys().next().value!);
      return rows;
    }
    // A sparse query across ten years can require a large download. Show the first
    // three matching-period files, then let the reader choose whether to continue.
    Promise.resolve().then(() => lookup(requested, load, abort.signal, (current, total) => {
      setScan({ key, state: 'loading', progress: current + ' / ' + total + ' か月' });
    }, q.trim() && !year && !wideSearch ? 3 : Infinity))
      .then(found => { if (!abort.signal.aborted) setScan({ key, state: 'ready', result: found }); })
      .catch(() => { if (!abort.signal.aborted) setScan({ key, state: 'error' }); });
    return () => abort.abort();
  }, [lookup, requested, key, q, year, wideSearch, extension.run]);

  const years = useMemo(() => [...new Set([
    ...local.map(row => row.date.slice(0, 4)), ...(archive?.months ?? []).map(part => part.month.slice(0, 4)), year,
  ].filter(Boolean))].sort().reverse(), [local, archive, year]);

  function navigate(query: string, collection: string, period: string, page = 1) {
    const next = new URLSearchParams();
    if (query) next.set('q', query);
    if (collection) next.set('source', collection);
    if (period) next.set('year', period);
    if (page > 1) next.set('page', String(page));
    const url = window.location.pathname + (next.size ? '?' + next : '');
    if (window.location.pathname + window.location.search !== url) {
      window.history.pushState(null, '', url);
      window.dispatchEvent(new Event('disclosure-search'));
    }
  }
  function applyForm(form: HTMLFormElement) {
    const fields = new FormData(form);
    navigate(String(fields.get('q') || '').trim(), String(fields.get('source') || ''), String(fields.get('year') || ''));
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); applyForm(event.currentTarget); }

  const reload = () => { setCatalog({ kind: 'loading' }); setRefresh(n => n + 1); };
  const resume = () => setExtension(prev => ({ key, run: prev.run + 1 }));
  return <div className="news-wrap disclosures-wrap">
    <section className="news-hero" aria-labelledby="disclosures-title">
      <h1 id="disclosures-title">企業開示を探す</h1>
      <p>提出者名・企業名・証券コード・書類名から原資料を探せます。</p>
      <form className="disclosures-form" role="search" onSubmit={submit}>
        <div className="news-search-form"><Search aria-hidden="true" size={22} />
          <input key={q} type="search" name="q" aria-label="提出者名・企業名・証券コード・書類名" placeholder="企業名・証券コード・書類名" maxLength={300} defaultValue={q} />
          <button type="submit">検索</button>
        </div>
        <div className="disclosures-filters">
          <label className="disclosures-select">開示元
            <select key={selected} name="source" defaultValue={selected} onChange={e => applyForm(e.currentTarget.form!)}>
              <option value="">すべて</option><option value="EDINET">EDINET</option><option value="TDnet">TDnet</option>
            </select>
          </label>
          <label className="disclosures-select">提出年
            <select key={year} name="year" defaultValue={year} onChange={e => applyForm(e.currentTarget.form!)}>
              <option value="">すべての年</option>{years.map(value => <option key={value} value={value}>{value}年</option>)}
            </select>
          </label>
        </div>
      </form>
      <nav className="disclosures-navigation" aria-label="開示を目的別に探す">
        <Link href="/disclosures/large-holdings/">大量保有報告書・変更報告書を探す</Link>
        <Link href="/disclosures/issuers/">EDINETの提出企業を探す</Link>
      </nav>
    </section>
    <aside className="disclosures-scope" aria-label="収録範囲">
      {archive ? <>
        <p role="status">EDINET収録 {archive.total.toLocaleString('ja-JP')}件（{formatNewsDate(archive.updatedAt)} 更新）</p>
        <details><summary>取得済みの期間（{archive.checkedDays.toLocaleString('ja-JP')}日分）</summary>
          <ul>{archive.ranges.map(span => <li key={span.from}>{span.from} 〜 {span.through}</li>)}</ul>
          <p>収集対象は {archive.targetFrom} 以降の公開一覧です。検索できるのは上記の取得済み期間です。書類によって公開期間が異なります。</p>
        </details>
        <a className="disclosures-reference" href={dataRoot + 'manifest.json'}>月別の検索データを開く（JSON）</a>
      </> : legacy ? <>
        <p role="status">EDINET自動収集分　{legacy.from} 〜 {legacy.through}（更新 {formatNewsDate(legacy.updatedAt)}）</p>
        <a className="disclosures-reference" href={dataRoot + 'index.json'}>EDINETの検索データを開く（JSON）</a>
      </> : <p role="status">{catalog.kind === 'loading' ? 'EDINETの自動収集分を確認しています。'
        : catalog.kind === 'missing' ? 'EDINETの自動収集分はまだ公開されていません。現在の検索対象は記事で引用した開示です。'
          : <>EDINETの収録状況を取得できませんでした。記事で引用した開示を表示しています。 <button type="button" onClick={reload}>再読み込み</button></>}</p>}
      <p>TDnetはMarket Noteの記事で引用した資料を収録しています。</p>
    </aside>
    <section className="disclosures-results" aria-labelledby="disclosures-results">
      <h2 id="disclosures-results">検索結果 {result && <span>{!result.exact && '確認済み '}{result.count.toLocaleString('ja-JP')}件</span>}</h2>
      {phase === 'loading' && <p role="status">提出日の新しい月から検索しています。 {scan?.key === key && scan.progress} <button type="button" onClick={() => {
        controller.current?.abort(); setScan({ key, state: 'cancelled' });
      }}>検索を中止</button></p>}
      {phase === 'cancelled' && <p role="status">検索を中止しました。 <button type="button" onClick={resume}>検索を再開</button></p>}
      {phase === 'error' && <p role="alert">月別データを読み込めず、検索を完了できませんでした。 <button type="button" onClick={reload}>再読み込み</button></p>}
      {result?.deferred && <p>直近の月から調べた結果です。 <button type="button" onClick={resume}>残りの期間も検索</button></p>}
      {result && !result.rows.length && !result.deferred && <p>収録した開示に一致する資料はありません。</p>}
      {result && <ul>{result.rows.map(row => <li key={row.source + ':' + row.id}>
        <p className="disclosures-meta"><span>{row.source}</span><span>{row.company}{row.code && '（' + row.code + '）'}</span>
          <time dateTime={row.date}>{formatNewsDate(row.date, row.date.includes('T') ? undefined : 'date')}</time></p>
        <h3>{row.url ? <a href={row.url}>{row.title}</a> : row.title}</h3>
        {row.filer && row.filer !== row.company && <p className="disclosures-meta">提出者　{row.filer}</p>}
        {!row.url && <p className="disclosures-meta">書類ID {row.id}　<a href={officialSearch}>EDINETで提出者と提出日から探す</a></p>}
        {row.referenceUrl && <a className="disclosures-reference" href={row.referenceUrl}>引用したMarket Note記事</a>}
      </li>)}</ul>}
      {result && (result.page > 1 || result.next) && <nav className="disclosures-pager" aria-label="検索結果ページ">
        <button type="button" disabled={result.page <= 1} onClick={() => navigate(q, selected, year, result.page - 1)}>前へ</button>
        <span>{result.page}{result.exact ? ' / ' + Math.max(1, Math.ceil(result.count / pageSize)) : ' ページ'}</span>
        <button type="button" disabled={!result.next} onClick={() => navigate(q, selected, year, result.page + 1)}>次へ</button>
      </nav>}
    </section>
    <footer className="disclosures-attribution"><a href={officialSearch}>金融庁 EDINET</a> および各社の開示に基づきMarket Noteが検索用に整理。<a href="https://www.digital.go.jp/resources/open_data/public_data_license_v1.0">公共データ利用規約（第1.0版）</a></footer>
  </div>;
}
