import type { Metadata } from "next";
import Link from "next/link";
import editorialTitles from "../../../content/editorial-titles.json";
import { createArticleMetadata } from "../../../lib/article-metadata";

const editorial = editorialTitles["weekly-2026-11-30"];
export const metadata: Metadata = createArticleMetadata(editorial);
const sources = [
  [
    "日経・11月の日次四本値、27日終値（2026年11月30日更新）",
    "https://indexes.nikkei.co.jp/nkave/statistics/dataload?list=daily&month=11&year=2026"
  ],
  [
    "日経・12月4日の確定終値（2026年12月4日更新）",
    "https://indexes.nikkei.co.jp/en/nkave/archives/data"
  ],
  [
    "AP・11月27日の確定終値（2026年11月27日）",
    "https://apnews.com/article/04dab6079cf7f3dfe7285a3cc1f240a2"
  ],
  [
    "AP・12月4日の確定終値（2026年12月4日21:18 UTC）",
    "https://apnews.com/article/3bc4ddd96bd53fd0f3b81dafae86ad06"
  ],
  [
    "Investing.com・SOX日次履歴Price欄、取引終了表示（2026年12月4日、5日朝確認）",
    "https://www.investing.com/indices/phlx-semiconductor-historical-data"
  ],
  [
    "Nasdaq提供FRED・SOXの27日終値（2026年12月3日更新）",
    "https://fred.stlouisfed.org/series/NASDAQSOX"
  ],
  [
    "Nasdaq・SOXの12月4日表示、9,362.48（2026年12月5日朝確認）",
    "https://indexes.nasdaq.com/Index/History/SOX"
  ],
  [
    "BLS・11月雇用統計、冒頭と事業所・世帯調査（2026年12月4日08:30米東部時間）",
    "https://www.bls.gov/news.release/empsit.htm"
  ],
  [
    "日本銀行・植田総裁の名古屋講演、経済・物価と政策運営（2026年11月30日）",
    "https://www.boj.or.jp/about/press/koen_2026/ko261130a.htm"
  ],
  [
    "Rapidus・一部報道について（2026年12月3日）",
    "https://www.rapidus.inc/news_topics/news-info/20261203-2/"
  ],
  [
    "Reuters・NVIDIAとAI関連株、4日の米国市場（2026年12月4日）",
    "https://www.reuters.com/business/wall-st-futures-retreat-openai-report-rekindles-ai-concerns-2026-12-04/"
  ],
  [
    "AP・AI株下落と米国債の反応（2026年12月4日）",
    "https://apnews.com/article/241e864d287230b0b68d809d508db46d"
  ],
  [
    "Reuters・4日のドル円、ニューヨーク午前の観測（2026年12月4日）",
    "https://www.reuters.com/world/africa/dollar-heads-sixth-weekly-gain-bets-fed-tightening-grow-2026-12-04/"
  ],
  [
    "Reuters・4日の原油先物清算値（2026年12月4日）",
    "https://www.reuters.com/business/energy/oil-inches-up-after-more-than-2-drop-investors-eye-middle-east-disruptions-2026-12-04/"
  ],
  [
    "Bloomberg配信・BofAのHartnett氏、Yahoo Finance掲載（2026年12月4日06:00米東部時間）",
    "https://finance.yahoo.com/markets/stocks/articles/bofa-hartnett-says-equity-markets-110051484.html"
  ],
  [
    "Yahoo Finance掲載・Ed Yardeni氏の強気論（2026年12月4日06:03米東部時間）",
    "https://finance.yahoo.com/markets/stocks/articles/ed-yardeni-says-p-500-110334503.html"
  ],
  [
    "FRB・FOMC日程、12月8〜9日と経済見通し（2026年11月18日更新、12月5日確認）",
    "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"
  ],
  [
    "BLS・12月公表予定、生産性とCPI（2026年11月9日更新、12月5日確認）",
    "https://www.bls.gov/schedule/2026/12_sched_list.htm"
  ]
] as const;
function Ref({ ids }: { ids: number[] }) {
  return <span className="source-note">{ids.map(id => <a key={id} href={sources[id - 1][1]} target="_blank" rel="noreferrer"> [{id}]</a>)}</span>;
}
export default function WeeklyMarketNovember30() {
  return <main id="main-content" className="article-page">
    <Link className="back-link" href="/">← 記事一覧へ戻る</Link>
    <article>
      <header className="report-header">
        <p className="report-label">WEEKLY MARKET REPORT</p>
        <h1>{editorial.title}</h1>
        <p className="report-date">公開日：2026年12月5日／対象週：2026年11月30日（月）〜12月4日（金）</p>
      </header>
      <div className="report-body">
        <section>
          <h2>今週の要約：週間では底堅さ、週末はAI投資への疑問</h2>
          <p>日経平均は前週末から上昇した。米国ではダウ平均がわずかに下落し、NASDAQ総合とSOXは週間の上昇を残したものの、金曜日にはAI関連株が売られた。週末だけの急落と、前週末からの騰落は分けて読む必要がある。<Ref ids={[1,2,3,4,5]} /></p>
          <p>米11月雇用についてBLSは非農業部門の雇用がほぼ横ばいだったと説明した。AI需要の収益化と、経済・物価に対する金融政策の判断が同時に問われる局面である。<Ref ids={[8,11]} /></p>
          <p><strong>本誌の分析：</strong>金利が下がれば成長株が必ず買われるとは限らない。需要や現金回収への不安が強まれば、割引率の改善を上回る重荷になり得る。翌週は金融政策の決定と、企業の契約・資金調達に関する確定開示を別々に確認したい。</p>
          <p className="source-note">情報基準：2026年12月5日08:00 JST。株価は日米とも12月4日の通常セッション確定終値。米株の4日引けは日本時間5日06:00。前週27日の米国市場は感謝祭翌日の短縮取引で、通常日の流動性と同一とは限らない。</p>
        </section>
        <section>
          <h2>主要4指数：11月27日と12月4日の確定終値</h2>
          <div className="table-wrap"><table className="report-table">
            <thead><tr><th scope="col">指数</th><th scope="col">11月27日終値</th><th scope="col">12月4日終値</th><th scope="col">週間騰落率</th><th scope="col">出典</th></tr></thead>
            <tbody>
              <tr><th scope="row">日経平均（円）</th><td>58,711.11</td><td>59,944.73</td><td>+2.10%</td><td><Ref ids={[1,2]} /></td></tr>
              <tr><th scope="row">ダウ工業株30種平均（ポイント）</th><td>50,774.94</td><td>50,760.79</td><td>−0.03%</td><td><Ref ids={[3,4]} /></td></tr>
              <tr><th scope="row">NASDAQ総合（ポイント）</th><td>24,129.50</td><td>24,186.78</td><td>+0.24%</td><td><Ref ids={[3,4]} /></td></tr>
              <tr><th scope="row">SOX・フィラデルフィア半導体株指数（ポイント）</th><td>9,186.7</td><td>9,362.5</td><td>+1.91%</td><td><Ref ids={[5,6,7]} /></td></tr>
            </tbody>
          </table></div>
          <p>日経平均は週間+2.10%、ダウ平均は週間−0.03%、NASDAQ総合は週間+0.24%、SOXは週間+1.91%。基準日は両市場とも前週最終取引日の11月27日と当週最終取引日の12月4日。式は「（12月4日終値÷11月27日終値−1）×100」、小数第2位へ丸めた。価格指数の現地通貨ベースで、配当再投資と円換算を含まない。NASDAQは総合指数を採用し、NASDAQ 100や先物とは区別する。</p>
          <p className="source-note">SOXはInvesting.comの日次Price欄を両日とも小数第1位で統一。27日はNasdaq提供FREDの9,186.71、4日はNasdaqの9,362.48と丸め後に一致した。確認時のFREDは3日までであり、検索に残る4日取引途中の値は採用していない。<Ref ids={[5,6,7]} /></p>
        </section>
        <section>
          <h2>日本株：金融政策と半導体計画の確度を点検</h2>
          <p>日経平均は週初から上昇した後、4日は下落した。週間のプラスは保ったが、週末の売りを無視して一方向の上昇相場とは評価しない。<Ref ids={[1,2]} /></p>
          <p>植田日銀総裁は11月30日の名古屋講演で、AI関連需要が国内の装置や周辺設備へ波及する一方、投資の収益性、資金調達、供給制約への注意が必要と説明した。日銀の経済評価と、個々の企業が既に利益を回収したかは別の問題である。<Ref ids={[9]} /></p>
          <p>Rapidusは12月3日、量産開始を巡る一部報道は同社発表ではないとし、2027年度後半の量産開始目標に向け、顧客候補との協議を続けると公表した。これは将来目標であり、商業量産や顧客採用を達成した実績ではない。<Ref ids={[10]} /></p>
          <p><strong>本誌の分析：</strong>日本の半導体関連企業には海外の投資需要が追い風となり得る。ただし装置の納入、顧客による認定、稼働、代金の回収には時間差がある。株価が反発した週でも、どの段階の進捗かをそろえて読むことが重要だ。</p>
        </section>
        <section>
          <h2>米国株：NVIDIA関連報道と雇用の足踏み</h2>
          <p>4日のReutersは、NVIDIAの四半期報告書提出が遅れる見込みとのSemafor記者の投稿と、OpenAIが内部の売上目標に届いていないとのWSJ報道が、AI関連株の重荷になったと報じた。これらは報道に基づく情報で、確定した会社実績や提出遅延の公式発表として扱わない。<Ref ids={[11]} /></p>
          <p>BLSの4日公表の11月雇用統計では、事業所調査の非農業部門雇用はほぼ横ばいとの判断で、別の世帯調査による季節調整済み失業率は4.0%だった。単月の速報は改定され得る。事業所調査と世帯調査を直接足し引きせず、今回だけで景気後退を断定しない。<Ref ids={[8]} /></p>
          <p><strong>本誌の分析：</strong>AIインフラを買う企業の売上、資金調達、支払い条件を確かめる必要がある。需要があっても、顧客の収入より設備・電力・借入返済の支払いが先行すれば、売り手にも回収負担が及び得る。報道された内部目標を市場予想や監査済み実績に置き換えない。</p>
        </section>
        <section>
          <h2>金利・債券：雇用とインフレを同時に見る</h2>
          <p>APの4日の市場報道では、雇用統計を受け米国債利回りが低下し、米10年債は報道時点で5.01%だった。これは記事中の市場観測値で、米財務省の終値系列や株式引けと同時刻の値を意味しない。<Ref ids={[12]} /></p>
          <p>日本では、植田総裁が30日の講演で現行の政策金利を1.25%程度と説明し、経済・物価・金融情勢に応じて金融緩和の度合いを調整する方針を示した。講演は今週の新たな利上げ決定ではない。<Ref ids={[9]} /></p>
          <p><strong>本誌の分析：</strong>景気不安による国債買いと、物価上振れによる金利上昇圧力は併存する。債券では満期と金利感応度、企業では借入の固定・変動、借り換え時期を確認したい。次の会合の結果だけでなく、その後の政策経路が資金調達費用を左右する。</p>
        </section>
        <section>
          <h2>為替・原油：160円台の円相場と供給・需要の綱引き</h2>
          <p>4日のReutersのニューヨーク午前の報道で、ドル円は1ドル160.64円付近だった。為替には単一の公式終値がなく、東京引けや米株引けと同時刻の比較ではない。<Ref ids={[13]} /></p>
          <p>Reutersが報じた4日の原油先物清算値は、北海ブレントが1バレル91.63ドル、WTIが83.15ドル。米雇用の弱さと在庫が重荷となる一方、中東の輸送・供給リスクは残った。期近限月の違いやロールをそろえない週間リターンは掲載しない。<Ref ids={[14]} /></p>
          <p><strong>本誌の分析：</strong>輸出企業には円換算の効果があっても、輸入原料やエネルギーを使う企業には費用面の負担がある。原油価格、為替、契約価格の改定時期とヘッジを分けて考え、円安だけで企業利益の方向を決めない。</p>
        </section>
        <section>
          <h2>市場関係者の見方：強気・弱気・中立を分ける</h2>
          <p>以下は4日付の発言・レポートを本誌が分類した要約で、市場全体の総意ではない。朝の見解は、その後の雇用統計や引けを踏まえた発言とは限らない。</p>
          <ul>
            <li><strong>強気：</strong>Yardeni ResearchのEd Yardeni氏は、景気拡大と企業利益の成長を見込み、株価調整は11月20日に底を打ったとの見方を示した。底打ちは本人の予測・評価であり、確認済みの事実ではない。<Ref ids={[16]} /></li>
            <li><strong>弱気・慎重：</strong>BofAのMichael Hartnett氏は、株式投資家が景気急減速のリスクを十分織り込んでいないとし、投資家の姿勢がさらに慎重になるまではリスクを抑える考えを示した。<Ref ids={[15]} /></li>
            <li><strong>中立・条件付き：</strong>Northlight Asset ManagementのChris Zaccarelli氏は、弱い雇用と今後の物価鈍化を条件に、FRBが利上げのペースを落とすことへの期待を述べた。金融政策の条件に関する見解で、全面的な株式強気論とは分類しない。<Ref ids={[11]} /></li>
          </ul>
          <p><strong>本誌の分析：</strong>強気論を支えるには需要が利益と現金につながる確認が必要で、慎重論を弱めるには物価と信用環境の落ち着きが必要となる。値下がりだけを割安の根拠とせず、将来の利益見通しが変わっていないかを点検したい。</p>
        </section>
        <section>
          <h2>翌週12月7日〜11日の注目点</h2>
          <ol>
            <li><strong>12月8日：米7〜9月期生産性・単位労働コスト改定値。</strong>BLS予定は米東部時間08:30、日本時間22:30。生産性と人件費を併せて確認する。<Ref ids={[18]} /></li>
            <li><strong>12月8〜9日：FOMC。</strong>FRB公式日程では経済見通しを伴う会合。決定、見通し、記者会見を分けて読み、雇用の足踏みと物価への警戒をどう両立するかを確認する。利上げ・据え置きの結果を事前に確定扱いしない。<Ref ids={[17]} /></li>
            <li><strong>12月10日：米11月CPIと実質賃金。</strong>BLS予定は米東部時間08:30、日本時間22:30。CPIはFOMC会合の後なので、会合前に公表済みの材料として説明しない。<Ref ids={[18]} /></li>
            <li><strong>通週：AI企業の確定開示と日本の資金調達環境。</strong>報道の追認・否定、契約・提出書類、回収状況を優先する。円相場と日米金利が企業の収益・費用にどう届くかを追う。</li>
          </ol>
          <p><strong>条件付きの見通し：</strong>信用不安が落ち着き、需要の現金化が確認できれば株価を支える余地がある。一方、物価圧力が金融引き締めを長引かせ、顧客の資金繰りが悪化すれば、設備投資への期待だけでは評価を保ちにくくなる。いずれも今後の開示で検証するシナリオである。</p>
        </section>
        <section>
          <h2>出典一覧</h2>
          <p>算定機関・政府・企業の原資料と主要報道を確認した。更新型ページの数値・記載は情報基準時点で、後日改定される場合がある。市場観測値、先物清算値、会社目標、関係者の見解を区別している。</p>
          <ol>{sources.map(([label, url]) => <li key={url}><a href={url} target="_blank" rel="noreferrer">{label}</a></li>)}</ol>
        </section>
        <section className="disclaimer">
          <h2>注意事項</h2>
          <p>本記事は公開情報を整理した情報提供であり、特定の金融商品の売買を推奨する投資助言ではありません。事実、会社の将来目標、市場関係者の見解、本誌の分析・予測を区別しています。将来の価格や投資成果を保証するものではなく、投資には元本割れのリスクがあります。</p>
        </section>
      </div>
    </article>
  </main>;
}
