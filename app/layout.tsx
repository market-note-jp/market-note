import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { SiteFooter, SiteHeader } from "./site-chrome";
import ScrollableTables from "./scrollable-tables";
import AnalyticsConsent from "./analytics-consent";
import { articleFeedUrl, siteUrl } from "../lib/site-url.mjs";

const isGitHubPages = process.env.GITHUB_ACTIONS === "true";
const faviconUrl = `${isGitHubPages ? "/market-note" : ""}/favicon.svg?v=market-note-m-20261031`;
const siteTitle = "Market Note | 企業開示検索・市場レポート";
const siteDescription = "企業名・証券コードからEDINETの開示書類を検索。大量保有報告書の新着や、日本株・米国株の企業分析、市場レポートを原資料とともに確認できます。";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  alternates: {
    canonical: "./",
    types: { "application/rss+xml": [{ url: articleFeedUrl, title: "Market Noteの新着記事" }] },
  },
  title: siteTitle,
  description: siteDescription,
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    images: [{ url: "/og.png", width: 1800, height: 940, alt: "Market Note" }],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/og.png"],
  },
  icons: {
    icon: faviconUrl,
    shortcut: faviconUrl,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <SiteHeader />
        {children}
        <SiteFooter>{isGitHubPages && <AnalyticsConsent />}</SiteFooter>
        <ScrollableTables />
      </body>
    </html>
  );
}
