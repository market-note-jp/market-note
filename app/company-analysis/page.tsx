import type { Metadata } from "next";
import Link from "next/link";
import NewsRedirect from "./news-redirect";

export const metadata: Metadata = {
  title: "ニュース検索へ | Market Note",
  robots: { index: false },
};

export default function CompanyAnalysisPage() {
  return (
    <main id="main-content" className="content-width">
      <h1>財務分析は休止しています</h1>
      <Link className="text-link" href="/news">ニュース検索へ</Link>
      <NewsRedirect />
    </main>
  );
}
