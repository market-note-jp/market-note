import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
import MarketCalendar from "../market-calendar";
import { marketCalendarEvents, marketCalendarReviewedAt } from "../market-calendar-data";

export const metadata: Metadata = {
  title: "市場カレンダー | Market Note",
  description: "決算、経済指標、金融政策、日米市場の休場日を確認できるMarket Noteの市場カレンダー。",
};

export default function CalendarPage() {
  const plannerPath = process.env.GITHUB_ACTIONS === "true" ? "/market-note/calendar/my/" : "/calendar/my/";
  return (
    <main className="site-shell" id="main-content">
      <section className="intro calendar-intro">
        <Link className="calendar-breadcrumb" href="/">ホーム /</Link>
        <div className="calendar-intro-heading">
          <div>
            <p className="kicker">MARKET CALENDAR</p>
            <h1>市場カレンダー</h1>
          </div>
          <a className="planner-entry" href={plannerPath} rel="noreferrer">
            <span><CalendarDays size={19} aria-hidden="true" />マイカレンダー<ArrowRight size={18} aria-hidden="true" /></span>
            <small>市場予定と自分の予定・残高をまとめて確認</small>
            <small>入力内容はこのブラウザにのみ保存</small>
          </a>
        </div>
        <p>主要企業の決算、日米の経済指標・金融政策・休場日・短縮取引。主な予定を選抜して掲載しています。</p>
        <p className="calendar-review-note">予定更新日：{marketCalendarReviewedAt}。時刻は日本時間、休場日・短縮取引の日付は現地市場の取引日基準。米国は11月1日に夏時間終了。発表と説明会は区別し、未公表時刻は未定としています。公表予定は変更される場合があります。</p>
        <p><Link className="text-link" href="/calendar/2026-12-10/">2026年12月10日のFOMCと米CPIの発表時刻・公式資料</Link></p>
      </section>

      <section className="calendar-section" aria-labelledby="calendar-title">
        <div className="section-title-row">
          <div>
            <p className="kicker">EVENTS</p>
            <h2 id="calendar-title">市場カレンダー</h2>
          </div>
          <p>{marketCalendarEvents.length}件</p>
        </div>
        <MarketCalendar events={marketCalendarEvents} plannerPath={plannerPath} />
      </section>

    </main>
  );
}
