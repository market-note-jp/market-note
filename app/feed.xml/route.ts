import articles from "../../data/news/analysis.json";
import { articleFeedUrl, siteUrl } from "../../lib/site-url.mjs";

export const dynamic = "force-static";

function xmlText(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function GET() {
  // The build indexes published articles in descending publication order.
  const items = articles.slice(0, 30).map(article => {
    const link = xmlText(new URL(article.url.replace(/^\//, "") + "/", siteUrl).href);
    const date = article.datePrecision === "datetime"
      ? `<pubDate>${new Date(article.publishedAt).toUTCString()}</pubDate>`
      : "";
    return `    <item>
      <title>${xmlText(article.title)}</title>
      <link>${link}</link>
      <guid isPermaLink="true">${link}</guid>
      <description>${xmlText(article.excerpt)}</description>
      <category>${xmlText(article.articleKind)}</category>
      ${date}
    </item>`;
  });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Market Noteの新着記事</title>
    <link>${siteUrl}</link>
    <atom:link href="${articleFeedUrl}" rel="self" type="application/rss+xml" />
    <description>Market Noteが公開した企業分析、市場レポート、テーマ解説の新着30件。</description>
    <language>ja</language>
${items.join("\n")}
  </channel>
</rss>
`;
  return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8" } });
}
