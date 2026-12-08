import type { Metadata } from 'next';
import references from '../../data/disclosures/references.json';
import type { Disclosure } from '../../lib/disclosures';
import DisclosureExplorer from './disclosure-explorer';
import '../news/news.css';
import './disclosures.css';

export const metadata: Metadata = {
  title: '企業開示を探す | Market Note',
  description: '企業名、証券コード、書類名からEDINET・適時開示の原資料を横断検索できます。',
};

export default function DisclosuresPage() {
  return <main id="main-content" className="news-shell disclosures-shell">
    <DisclosureExplorer references={references as Disclosure[]} />
  </main>;
}
