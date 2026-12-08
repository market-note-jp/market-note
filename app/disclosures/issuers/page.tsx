import type { Metadata } from 'next';
import Link from 'next/link';
import directory from '../../../public/edinet/issuers.json';
import IssuerSearch from './issuer-search';
import '../../news/news.css';
import '../disclosures.css';

export const metadata: Metadata = {
  title: 'EDINET提出者名簿（法人・組合） | Market Note',
  description: '金融庁EDINETに登録された法人・組合を、名称、証券コード、EDINETコードから探せます。',
};

export default function IssuerDirectoryPage() {
  const base = process.env.GITHUB_ACTIONS === 'true' ? '/market-note' : '';
  const dataUrl = base + '/edinet/issuers.json';
  return <main id="main-content" className="news-shell news-wrap disclosures-wrap">
    <section className="news-hero">
      <Link className="news-back-link" href="/disclosures">企業開示を探す</Link>
      <h1>EDINET提出者名簿（法人・組合）</h1>
      <p>名称を選ぶと、その提出者に関連するMarket Note収録済みの開示を検索します。</p>
    </section>
    <IssuerSearch dataUrl={dataUrl} seed={{ asOf: directory.asOf, count: directory.count,
      listedCount: directory.listedCount, preview: directory.rows.slice(0, 25) }} />
    <footer className="disclosures-attribution">
      出典　<a href={directory.source}>金融庁 EDINETコードリスト（ZIP）</a>の法人・組合の登録情報をMarket Noteが検索用に加工。
      {' '}<a href="https://www.digital.go.jp/resources/open_data/public_data_license_v1.0">公共データ利用規約（第1.0版）</a>
    </footer>
  </main>;
}
