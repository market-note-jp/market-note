import Link from "next/link";
import { createArticleMetadata } from "../../../lib/article-metadata";

const title = "FOMCは0.25ポイント利上げ、米11月CPIは12月10日22時30分発表予定";
const description = "米12月FOMCは政策金利を4.00～4.25％に引き上げた。2027年末の金利見通しと、日本時間22時30分発表予定の米11月CPIの公式資料を掲載。";

export const metadata = createArticleMetadata({ title, description, publishedTime: "2026-12-09" });

export default function DecemberReleaseGuide() {
  return (
    <main className="article-page" id="main-content">
      <Link className="back-link" href="/calendar/">市場カレンダーに戻る</Link>
      <article>
        <header className="report-header">
          <h1>{title}</h1>
          <p className="report-lead">米連邦公開市場委員会（FOMC）は12月10日午前4時（日本時間）、政策金利の0.25ポイント引き上げを発表した。米11月の消費者物価指数（CPI）は同日22時30分に公表予定。</p>
          <p className="report-date">FOMC声明・経済見通しの公表　<time dateTime="2026-12-10T04:00:00+09:00">2026年12月10日 04:00（日本時間）</time></p>
        </header>
        <div className="report-body">
          <section>
            <h2><time dateTime="2026-12-10T04:00:00+09:00">04:00</time>　FOMC声明・経済見通し</h2>
            <p>米東部時間12月9日14時の声明によると、FF金利の誘導目標は10月会合の3.75～4.00％から4.00～4.25％へ上昇した。採決は賛成12、反対0だった。</p>
            <p>同時に発表された経済見通しでは、参加者が適切とみる2027年末の政策金利は、予測の中央値で4.6％（誘導目標レンジの中点ベース）。9月時点の4.1％から0.5ポイント上がった。</p>
            <p><a href="https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm">12月のFOMC声明</a> ／ <a href="https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20261209.htm">12月の経済見通し（表1）</a> ／ <a href="https://www.federalreserve.gov/newsevents/pressreleases/monetary20261028a.htm">10月のFOMC声明</a></p>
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
