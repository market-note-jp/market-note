import Link from 'next/link';
import type { Metadata } from 'next';
import {siteUrl} from '../../../lib/site-url.mjs';
import seed from '../../../data/disclosures/large-holdings.json';
import { holdingsUrl, readHoldings } from '../../../lib/large-holdings';
import HoldingsList from './holdings-list';
import styles from './holdings.module.css';

const title = '大量保有報告書・変更報告書の新着一覧 | Market Note';
const description = '金融庁EDINETの大量保有報告書・変更報告書・訂正報告書を提出日別に表示。報告者、対象企業、証券コードから絞り込み、原本のPDFを確認できます。';
const url = new URL('disclosures/large-holdings/', siteUrl).href;
const image = new URL('og.png', siteUrl).href;
export const metadata: Metadata = {
  title, description, alternates: {canonical: url},
  openGraph: {title, description, url, type: 'website', images: [image]},
  twitter: {card: 'summary_large_image', title, description, images: [image]},
};

async function buildSnapshot() {
  const fallback = readHoldings(seed);
  try {
    const response = await fetch(holdingsUrl, {cache: 'force-cache', signal: AbortSignal.timeout(5000)});
    if (response.ok) {
      const fresh = readHoldings(await response.json());
      if (fresh.updatedAt >= fallback.updatedAt) return fresh;
    }
  } catch {
    // The checked-in copy is dated and verified from the same public data archive.
  }
  return fallback;
}

export default async function HoldingsPage() {
  const snapshot = await buildSnapshot();
  return <main id="main-content" className={styles.shell}>
    <header className={styles.header}>
      <Link href="/disclosures/">企業開示を探す</Link>
      <h1>大量保有報告書・変更報告書</h1>
      <p>誰が、どの企業について報告したか。金融庁EDINETの提出書類を提出日別に確認できます。</p>
    </header>
    <HoldingsList initial={snapshot} />
    <footer className={styles.footer}>
      <p>変更報告書には保有割合以外の変更も含まれます。保有目的や割合は原本で確認できます。</p>
      <p>出典　<a href="https://disclosure2.edinet-fsa.go.jp/">金融庁 EDINET</a>の公開情報をMarket Noteが整理。</p>
    </footer>
  </main>;
}
