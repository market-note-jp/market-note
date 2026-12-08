import Link from "next/link";
import { createArticleMetadata } from "../../../lib/article-metadata";

const title = "12月10日のFOMCと米CPIは日本時間で何時？";
const description = "2026年12月10日は日本時間4時にFOMC声明、4時30分に議長会見、22時30分に米国の11月消費者物価指数が発表予定。声明、経済見通し、会見映像、CPI原表の確認先をまとめます。";

export const metadata = createArticleMetadata({ title, description, publishedTime: "2026-12-09" });

export default function DecemberReleaseGuide() {
  return (
    <main className="article-page" id="main-content">
      <Link className="back-link" href="/calendar/">市場カレンダーに戻る</Link>
      <article>
        <header className="report-header">
          <h1>{title}</h1>
          <p className="report-lead">2026年12月10日（木）は、午前4時にFOMC声明、午前4時30分に議長会見、午後10時30分に米国の11月消費者物価指数（CPI）が発表予定。いずれも日本時間だ。</p>
          <p className="report-date">発表予定を確認した日　<time dateTime="2026-12-09">2026年12月9日</time></p>
        </header>
        <div className="report-body">
          <section>
            <h2><time dateTime="2026-12-10T04:00:00+09:00">04:00</time>　FOMC声明・経済見通し</h2>
            <p>FRBの会合別資料一覧で「2026 FOMC Meetings」の「December 8–9」を開く。「Statement」に政策金利の誘導目標レンジ、「Projection Materials」に参加者の経済・政策金利見通しが載る。12月会合の声明を読むときには、米11月CPIの公表はまだ先だ。</p>
            <p><a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm">FRBの会合別資料一覧</a> ／ <a href="https://www.federalreserve.gov/monetarypolicy/fomcpresconf20261028.htm">前回の10月会合の声明・会見</a></p>
          </section>
          <section>
            <h2><time dateTime="2026-12-10T04:30:00+09:00">04:30</time>　FRB議長の記者会見</h2>
            <p>米東部時間では12月9日（水）の14時30分。会見はFRBの公式ライブ配信で視聴できる。後日見返すときは、会合別資料一覧の「Press Conference」から当日の記録を確認できる。</p>
            <p><a href="https://www.federalreserve.gov/live-broadcast.htm">FRBのライブ配信</a> ／ <a href="https://www.federalreserve.gov/newsevents/2026-december.htm">FRBの12月公式日程</a></p>
          </section>
          <section>
            <h2><time dateTime="2026-12-10T22:30:00+09:00">22:30</time>　米11月消費者物価指数（CPI）</h2>
            <p>米東部時間12月10日（木）8時30分の公表予定。米労働統計局（BLS）の発表本文で対象月が「November 2026」かを確認する。表の「All items」が総合、「All items less food and energy」が食品・エネルギーを除くコア。前月比は季節調整済み、前年比は季節調整前の欄を読む。</p>
            <p><a href="https://www.bls.gov/news.release/cpi.nr0.htm">BLSの最新CPI発表本文・表</a> ／ <a href="https://www.bls.gov/bls/news-release/cpi.htm">月別のCPI発表原本</a> ／ <a href="https://www.bls.gov/schedule/2026/12_sched_list.htm">BLSの12月公式日程</a></p>
          </section>
        </div>
      </article>
    </main>
  );
}
