'use client';

import {useEffect, useState} from 'react';
import Link from 'next/link';
import {holdingsUrl, kinds, matchesHolding, readHoldings, type HoldingKind, type Holdings} from '../../../lib/large-holdings';
import styles from './holdings.module.css';

const pageSize = 24;
const sourceLink = 'https://disclosure2dl.edinet-fsa.go.jp/searchdocument/pdf/';
const shortDate = (day: string) => day.slice(5).replace('-', '/');

export default function HoldingsList({initial}: {initial: Holdings}) {
  const [data, setData] = useState(initial);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [day, setDay] = useState('latest');
  const [kind, setKind] = useState<HoldingKind | ''>('');
  const [term, setTerm] = useState('');
  const [limit, setLimit] = useState(pageSize);

  useEffect(() => {
    const controller = new AbortController();
    let mounted = true;
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    void (async () => {
      try {
        const response = await fetch(holdingsUrl, {signal: controller.signal, cache: 'no-store'});
        if (!response.ok) throw new Error('Holdings unavailable');
        const fresh = readHoldings(await response.json());
        if (mounted && fresh.updatedAt > initial.updatedAt) setData(fresh);
      } catch {
        if (mounted) setRefreshFailed(true);
      } finally {
        window.clearTimeout(timeout);
      }
    })();
    return () => { mounted = false; controller.abort(); window.clearTimeout(timeout); };
  }, [initial.updatedAt]);

  const latest = data.records[0]?.date.slice(0, 10) || data.days[0] || '';
  const selected = day === 'all' || data.days.includes(day) ? day : latest;
  const dayRows = data.records.filter(row => selected === 'all' || row.date.startsWith(selected));
  const matching = dayRows.filter(row => (!kind || kind === row.kind) && matchesHolding(row, term));
  const kindCounts = dayRows.reduce((counts, row) => { counts[row.kind]++; return counts; }, {initial: 0, change: 0, correction: 0, other: 0});
  const filters: (HoldingKind | '')[] = ['', 'initial', 'change', 'correction'];
  if (kindCounts.other || kind === 'other') filters.push('other');
  return <>
    <div className={styles.updated}>
      <span>収集日時 <time dateTime={data.updatedAt}>{data.updatedAt.slice(0, 16).replace('T', ' ')} JST</time></span>
      {refreshFailed && <span role="status">取得済みの一覧を表示中</span>}
      {data.days.length < 7 && <span>直近7日で取得済みの日数　{data.days.length}日</span>}
    </div>
    <section aria-label="絞り込み" className={styles.controls}>
      <div className={styles.fields}>
        <label>提出日
          <select value={day === 'all' || data.days.includes(day) ? day : 'latest'} onChange={e => { setDay(e.target.value); setLimit(pageSize); }}>
            <option value="latest">最新の提出日{latest && '（' + shortDate(latest) + '）'}</option>
            <option value="all">直近7日分</option>
            {data.days.map(d => <option value={d} key={d}>{d}</option>)}
          </select>
        </label>
        <label>企業・報告者を絞り込む
          <input type="search" value={term} onChange={e => { setTerm(e.target.value); setLimit(pageSize); }} placeholder="企業名・証券コード・報告者名" />
        </label>
      </div>
      <div aria-label="書類の種類" role="group" className={styles.filters}>
        {filters.map(item => <button key={item} type="button" aria-pressed={item === kind}
          onClick={() => { setKind(item); setLimit(pageSize); }}>
          {item ? kinds[item] : 'すべて'} <span>{item ? kindCounts[item] : dayRows.length}</span>
        </button>)}
      </div>
    </section>
    <section aria-label="提出書類">
      <h2 className={styles.result} aria-live="polite">{selected === 'all' ? '直近7日分' : selected || '取得済みの期間'}の提出 <span>{matching.length}件</span></h2>
      {matching.length === 0 && <p>{data.days.length ? '取得した一覧に該当する提出書類はありません。' : '直近7日分の提出書類一覧はまだ取得できていません。'}</p>}
      <ul className={styles.rows}>
        {matching.slice(0, limit).map(row => <li key={row.id} id={row.id}>
          <div className={styles.when}>
            <time dateTime={row.date}>{shortDate(row.date.slice(0, 10))}{row.date.length > 10 && ' ' + row.date.slice(11, 16)}</time>
            <span className={styles.kind} data-kind={row.kind}>{kinds[row.kind]}</span>
          </div>
          <div className={styles.details}>
            <div className={styles.company}>{row.issuer?.name || '対象企業は原本で確認'}
              {row.issuer?.code && <span>{row.issuer.code}</span>}
            </div>
            <div>報告者　{row.filer || '原本で確認'}</div>
            <div className={styles.document}>{row.title}</div>
          </div>
          <div className={styles.actions}>
            {row.pdf && <a className={styles.source} aria-label={row.id + ' ' + row.title + 'の原本PDF'} href={sourceLink + row.id + '.pdf'}>原本PDF</a>}
            <Link className={styles.permalink} href={'/disclosures/?q=' + row.id + '&source=EDINET&year=' + row.date.slice(0, 4)}
              prefetch={false} aria-label={row.id + ' の個別リンク'}>個別リンク</Link>
          </div>
        </li>)}
      </ul>
      {matching.length > limit && <button className={styles.more} type="button" onClick={() => setLimit(limit + pageSize)}>続きを表示（残り{matching.length - limit}件）</button>}
    </section>
  </>;
}
