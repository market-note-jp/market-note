import type { Metadata } from 'next';
import { getNewsData } from '../../lib/news-data';
import NewsExplorer from './news-explorer';
import './news.css';

const title = 'サイト内検索 | Market Note';
const description = 'Market Noteに収録した記事・公式発表・経済統計を、企業名・証券コード・テーマ・公表日から探せます。';
export const metadata: Metadata = { title, description, openGraph: { title, description }, twitter: { title, description } };

export default function NewsPage() {
  return <main id="main-content" className="news-shell"><NewsExplorer data={getNewsData()} /></main>;
}
