import type { Metadata } from "next";
import NewsRedirect from "./news-redirect";

export const metadata: Metadata = {
  title: "ニュース検索へ | Market Note",
  robots: { index: false },
};

export default function CompanyAnalysisPage() {
  return (
    <main id="main-content" className="content-width">
      <h1>財務分析は休止しています</h1>
      <NewsRedirect />
    </main>
  );
}
