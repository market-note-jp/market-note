'use client';

import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { formatNewsDate } from '../../lib/news-search.mjs';
import { filterDisclosures, mergeDisclosures, readDisclosureIndex, type Disclosure, type DisclosureIndex } from '../../lib/disclosures';

const indexUrl = 'https://raw.githubusercontent.com/market-note-jp/market-note/disclosure-data/index.json';
const pageSize = 40;
type LoadState = { state: 'loading' | 'missing' | 'error' } | { state: 'ready'; index: DisclosureIndex };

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

export default function DisclosureExplorer({ references }: { references: Disclosure[] }) {
  const [load, setLoad] = useState<LoadState>({ state: 'loading' });
  const search = useSyncExternalStore(subscribeToUrl, getSearch, serverSearch);
  const params = new URLSearchParams(search);
  const q = (params.get('q') || '').slice(0, 300);
  const source = params.get('source') || '';
  const selected = source === 'EDINET' || source === 'TDnet' ? source : '';
  const current = load.state === 'ready' ? load.index : undefined;
  const documents = useMemo(() => mergeDisclosures(references, current), [references, current]);
  const results = useMemo(() => filterDisclosures(documents, q, selected), [documents, q, selected]);
  const pages = Math.max(1, Math.ceil(results.length / pageSize));
  const page = Math.max(1, Math.min(pages, Math.trunc(Number(params.get('page'))) || 1));

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    let mounted = true;
    async function read() {
      try {
        const response = await fetch(indexUrl, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (response.status === 404) { if (mounted) setLoad({ state: 'missing' }); return; }
        if (!response.ok) throw new Error();
        const index = readDisclosureIndex(await response.json());
        if (mounted) setLoad({ state: 'ready', index });
      } catch {
        if (mounted) setLoad({ state: 'error' });
      } finally {
        window.clearTimeout(timer);
      }
    }
    void read();
    return () => { mounted = false; controller.abort(); window.clearTimeout(timer); };
  }, []);

  function navigate(query: string, collection: string, nextPage = 1) {
    const next = new URLSearchParams();
    if (query) next.set('q', query);
    if (collection) next.set('source', collection);
    if (nextPage > 1) next.set('page', String(nextPage));
    const queryString = next.toString();
    const url = window.location.pathname + (queryString ? '?' + queryString : '');
    if (window.location.pathname + window.location.search !== url) {
      window.history.pushState(null, '', url);
      window.dispatchEvent(new Event('disclosure-search'));
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    navigate(String(form.get('q') || '').trim(), String(form.get('source') || ''));
  }

  let status: string;
  if (current) {
    status = 'EDINET自動収集分　' + current.from + ' 〜 ' + current.through + '（更新 ' + formatNewsDate(current.updatedAt) + '）';
  } else if (load.state === 'loading') {
    status = 'EDINETの自動収集分を確認しています。';
  } else {
    status = load.state === 'missing' ? 'EDINETの自動収集分はまだ公開されていません。' : 'EDINETの自動収集分を取得できませんでした。';
  }

  return <div className="news-wrap disclosures-wrap">
    <section className="news-hero" aria-labelledby="disclosures-title">
      <h1 id="disclosures-title">企業開示を探す</h1>
      <p>企業名・証券コード・開示タイトルから原資料を探せます。</p>
      <form className="disclosures-form" role="search" onSubmit={submit}>
        <div className="news-search-form"><Search aria-hidden="true" size={22} />
          <input key={q} type="search" name="q" aria-label="企業名・証券コード・開示タイトル" placeholder="企業名・証券コード・開示タイトル" maxLength={300} defaultValue={q} />
          <button type="submit">検索</button>
        </div>
        <label className="disclosures-select">開示元
          <select key={selected} name="source" defaultValue={selected} onChange={event => {
            const input = event.currentTarget.form?.elements.namedItem('q') as HTMLInputElement | null;
            navigate(input?.value.trim() || '', event.currentTarget.value);
          }}>
            <option value="">すべて</option><option value="EDINET">EDINET</option><option value="TDnet">TDnet</option>
          </select>
        </label>
      </form>
    </section>
    <aside className="disclosures-scope" aria-label="収録範囲">
      <p role="status">{status}</p>
      {current && <a className="disclosures-reference" href={indexUrl}>EDINETの検索データを開く（JSON）</a>}
      <p>記事で引用した開示も収録しています。TDnetは記事での引用分のみが対象です。</p>
    </aside>
    <section className="disclosures-results" aria-labelledby="disclosures-results">
      <h2 id="disclosures-results">検索結果 <span>{results.length.toLocaleString('ja-JP')}件</span></h2>
      {!results.length && <p>一致する開示はありません。企業名や書類名を短くして検索できます。</p>}
      <ul>{results.slice((page - 1) * pageSize, page * pageSize).map(row => <li key={row.source + ':' + row.id}>
        <p className="disclosures-meta"><span>{row.source}</span><span>{row.company}（{row.code}）</span><time dateTime={row.date}>{formatNewsDate(row.date, row.date.includes('T') ? undefined : 'date')}</time></p>
        <h3><a href={row.url}>{row.title}</a></h3>
        {row.referenceUrl && <a className="disclosures-reference" href={row.referenceUrl}>引用したMarket Note記事</a>}
      </li>)}</ul>
      {pages > 1 && <nav className="disclosures-pager" aria-label="検索結果ページ">
        <button type="button" disabled={page <= 1} onClick={() => navigate(q, selected, page - 1)}>前へ</button>
        <span>{page} / {pages}</span>
        <button type="button" disabled={page >= pages} onClick={() => navigate(q, selected, page + 1)}>次へ</button>
      </nav>}
    </section>
    <footer className="disclosures-attribution"><a href="https://disclosure2.edinet-fsa.go.jp/">金融庁 EDINET</a> および各社の開示に基づきMarket Noteが検索用に整理。<a href="https://www.digital.go.jp/resources/open_data/public_data_license_v1.0">公共データ利用規約（第1.0版）</a></footer>
  </div>;
}
