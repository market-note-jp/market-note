import Link from "next/link";
import MobileNavigation from "./mobile-navigation";
import { siteLinks } from "./site-navigation";
import { articleFeedUrl, siteUrl } from "../lib/site-url.mjs";
import "./news/navigation.css";

export function SiteHeader() {
  const plannerPath = new URL("calendar/my/", siteUrl).pathname;
  return (
    <header className="site-header">
      <a className="skip-link" href="#main-content">本文へ移動</a>
      <div className="site-header-inner">
        <Link className="brand" href="/" aria-label="Market Note ホーム">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span className="brand-name">Market Note</span>
        </Link>
        <nav className="desktop-navigation" aria-label="メインナビゲーション">
          {siteLinks.map(({ href, label }) => <Link key={href} href={href}>{label}</Link>)}
          <a href={plannerPath} rel="noreferrer">マイカレンダー</a>
        </nav>
        <MobileNavigation plannerPath={plannerPath} />
      </div>
    </header>
  );
}

export function SiteFooter({ children }: { children?: React.ReactNode }) {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <Link className="footer-brand" href="/">Market Note</Link>
        <nav aria-label="フッターナビゲーション">
          {siteLinks.map(({ href, label }) => <Link key={href} href={href}>{label}</Link>)}
          <Link href="/#policy">Market Noteについて</Link>
          <a href={articleFeedUrl} type="application/rss+xml">新着記事をRSSで購読</a>
        </nav>
      </div>
      <div className="footer-legal"><span>© Market Note</span><span>情報提供を目的とし、投資勧誘・売買推奨は行いません。</span></div>
      {children}
    </footer>
  );
}
