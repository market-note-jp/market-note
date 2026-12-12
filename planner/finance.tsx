"use client";
import { useState, useMemo, useRef, useEffect } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleCheck, Download,
  FileUp, Landmark, Plus, Trash2, Wallet, X } from "lucide-react";
import { amount, defaults, EXTRA_TYPES, LIMIT, monthAt, monthsThrough, newFixed,
  STORAGE_KEY, validAmount, validDate, validMonth } from "./balance/core.mjs";
import { forecastFor, monthlyCSV, sampledCurve, startingPage, updateMonthly } from "./balance/manager.mjs";
import type { Budget, Extra, Fixed, Forecast, Money, Row } from "./balance/types";

const fmt = new Intl.NumberFormat("ja-JP");
const yen = (v: number | bigint) => fmt.format(v) + "円";
const signed = (v: number | bigint) => (v > 0 ? "+" : "") + yen(v);
const sign = (v: number | bigint) => v < 0 ? "cashMinus" : v > 0 ? "cashPlus" : "";
const monthName = (v: string) => v.slice(0,4) + "年" + Number(v.slice(5,7)) + "月";
const fullDate = (v: string) => v.replaceAll("-","/");
const tabs = ["月別収支","固定費","臨時入出金","明細","データ"] as const;
type Tab = typeof tabs[number];
const key = () => crypto.randomUUID();
const range = (n:number) => Array.from({length:n},(_,i)=>i+1);
const starter = () => defaults() as unknown as Budget;
const pageSize = 50;
function download(name:string, value:string, type:string) {
  const link = document.createElement("a");
  const src = URL.createObjectURL(new Blob([value],{ type }));
  link.download = name; link.href = src;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(()=>URL.revokeObjectURL(src),10000);
}
function Amount({ value, onValue, name, placeholder="0", disabled=false }:{
  value:Money;onValue:(n:Money)=>void;name:string;placeholder?:string;disabled?:boolean;
}) {
  const [invalid, warn] = useState(false);
  return <span className="finAmount"><input aria-label={name} type="number" autoComplete="off" inputMode="numeric" min={0} max={LIMIT} step={1}
    value={disabled ? "" : value} disabled={disabled} placeholder={disabled ? "計算済み" : placeholder}
    onBlur={()=>warn(false)} onChange={e=>{
      const next = e.currentTarget.value;
      if (!e.currentTarget.validity.valid || (next !== "" && !validAmount(next))) { warn(true); return; }
      warn(false); onValue(next === "" ? "" : Number(next));
    }}/>{!disabled && <span>円</span>}{invalid && <small role="alert">0〜1兆円の整数</small>}</span>;
}
function PayDay({name, value, onValue}:{name:string;value:number;onValue:(v:number)=>void}) {
  return <label>{name}<select aria-label={name} value={value} onChange={e=>onValue(Number(e.target.value))}>
    {range(31).map(d=><option value={d} key={d}>{d}日</option>)}<option value={0}>月末</option>
  </select></label>;
}
function Curve({result:r,base}:{result:Forecast;base:string}) {
  const points = useMemo(()=>sampledCurve(r.openingBalance,r.rows),[r]);
  const values = points.map(p=>p.value);
  const low = Math.min(...values), high = Math.max(...values);
  const y = (v:number) => high === low ? 45 : 82 - 74*(v-low)/(high-low);
  const line = points.map(p=>(p.index/r.rows.length*640).toFixed(2)+","+y(p.value).toFixed(2)).join(" ");
  return <div className="finCurve">
    <svg role="img" aria-label={"合計残高の推移　"+yen(r.openingBalance)+"から"+yen(r.endBalance)} viewBox="0 0 640 90" preserveAspectRatio="none">
      <defs><linearGradient id="cashShade" x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="#006753" stopOpacity=".21"/><stop offset="1" stopColor="#006753" stopOpacity=".01"/>
      </linearGradient></defs>
      {[8,45,82].map(v=><path key={v} d={"M0 "+v+"H640"} stroke="#dce7e3" strokeDasharray="4 5"/>)}
      <polygon points={"0,90 "+line+" 640,90"} fill="url(#cashShade)" />
      {low<0 && high>0 && <path d={"M0 "+y(0)+"H640"} stroke="#c45359" strokeDasharray="4 4"/>}
      <polyline points={line} fill="none" vectorEffect="non-scaling-stroke" stroke="#006753" strokeWidth="2.4" strokeLinejoin="round"/>
    </svg>
    <div><small>{fullDate(base)}　{yen(r.openingBalance)}</small><small>{fullDate(r.end)}　{yen(r.endBalance)}</small></div>
  </div>;
}
function Pager({index,total,change}:{index:number;total:number;change:(idx:number)=>void}) {
  if (total<2) return null;
  return <div className="finPager"><button className="icon" disabled={!index} aria-label="前のページ" onClick={()=>change(index-1)}><ChevronLeft /></button>
    <span>{index+1} / {total}</span><button className="icon" aria-label="次のページ" disabled={index+1>=total} onClick={()=>change(index+1)}><ChevronRight /></button></div>;
}
function moveRow<T>(source:T[],i:number,dir:number){
  const copy=source.slice();
  copy.splice(i+dir,0,...copy.splice(i,1));return copy;
}
type Props = {
  date:string; snapshot:string|null; issue:string; initial:Budget|null; close:()=>void;
  saved:(text:string)=>void; go:(d:string)=>void; load:()=>void;
};
export function Finance({date,snapshot,issue,initial,close,saved,go,load}:Props) {
  const [data,setData] = useState<Budget>(()=>initial || starter());
  const [tab, switchTab] = useState<Tab>(issue ? "データ" : "月別収支");
  const [page,toPage] = useState(()=>startingPage(data,date));
  const [ledger,toLedger] = useState(0);
  const [error,fail] = useState("");
  const [message,inform] = useState("");
  const [reset,requestReset] = useState(false);
  const [targetMonth,aim] = useState(monthAt(data.baseDate,data.months-1));
  const ref = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [source, setSource] = useState(snapshot);
  const result = useMemo(()=>forecastFor(data) as unknown as Forecast,[data]);
  const max = monthsThrough(data.baseDate,"9999-12");
  const end = result.end.slice(0,7);
  const dateMonth = date.slice(0,7);
  const inRange = date > data.baseDate && date <= result.end;
  const stale = source !== snapshot;
  const limit = Math.ceil(data.months/12);
  const idx = Math.min(page,limit-1);
  const rows = result.rows.slice(idx*12,idx*12+12);
  const ledgerPages = Math.ceil(result.eventCount / pageSize);
  const lidx = Math.max(0,Math.min(ledgerPages-1,ledger));
  useEffect(()=>{
    const modal=ref.current!;
    modal.showModal();return ()=>modal.close();
  },[]);
  useEffect(()=>{body.current?.scrollTo(0,0);},[tab]);
  function update(patch:Partial<Budget>, replacing=false) {
    if (issue && !replacing) return;
    const next = replacing ? starter() : {...data,...patch};
    try {
      if (localStorage.getItem(STORAGE_KEY)!==source) {
        fail("別の画面で更新されました。閉じてから開き直してください。");return;
      }
      const text=JSON.stringify(next);
      localStorage.setItem(STORAGE_KEY,text);
      if (localStorage.getItem(STORAGE_KEY)!==text) throw Error();
      setSource(text);
      if (next.baseDate!==data.baseDate || next.months!==data.months || replacing) aim(monthAt(next.baseDate,next.months-1));
      saved(text);setData(next);fail("");inform("");
      if (replacing) {requestReset(false);toPage(0);toLedger(0);inform("残高管理の入力を初期化しました。");}
    } catch { fail("保存できませんでした。ブラウザの保存設定と空き容量を確認してください。"); }
  }
  function period(n:number,focus:number=0) {
    if (n<1 || n>max || !Number.isInteger(n)) return inform("基準月以降の年月を指定してください。");
    update({months:n});toPage(Math.floor(focus/12));toLedger(0);
  }
  function fixed(i:number,patch:Partial<Fixed>){
    update({fixed:data.fixed.map((v,j)=>j===i?{...v,...patch}:v)});
  }
  function extra(i:number,patch:Partial<Extra>){
    update({extras:data.extras.map((v,j)=>j===i?{...v,...patch}:v)});
  }
  function createExtra(type:string,bonus=false) {
    const item:Extra={id:key(),date:inRange?date:"",type,name:bonus?"賞与":"",amount:""};
    update({extras:[item,...data.extras]});
  }
  function sortExtras(direction:number){
    update({extras:data.extras.slice().sort((a,b)=>!a.date || !b.date ? Number(!a.date)-Number(!b.date) : direction*a.date.localeCompare(b.date))});
  }
  function editMonth(row:Row, kind:"salary"|"card", n:Money) {
    update({overrides:updateMonthly(data,row.month,kind,n)});
  }
  const monthTab = tab === "月別収支" && <>
    <section className="finOpening">
      <div className="finHeading"><h3><Landmark />基準日の残高</h3>
        <input type="date" min="2000-01-01" max="9999-12-31" aria-label="残高の基準日" value={data.baseDate} onChange={e=>{
          const d=e.target.value;
          if (validDate(d)) {update({baseDate:d,months:Math.min(data.months,monthsThrough(d,"9999-12"))});toPage(0);toLedger(0);}
        }}/></div>
      <div className="finFields three">
        <label>銀行口座<Amount name="銀行口座の残高" placeholder="残高を入力" value={data.bankBalance} onValue={bankBalance=>update({bankBalance})}/></label>
        <label>証券口座<Amount name="証券口座の残高" value={data.brokerageBalance} onValue={brokerageBalance=>update({brokerageBalance})}/></label>
        <div className="finSum">合計残高<strong>{result.ready ? yen(result.openingBalance) : "—"}</strong></div>
      </div>
      <small>基準日の終了時点の残高を入力してください。翌日から集計し、証券口座の空欄は0円として扱います。</small>
    </section>
    {result.ready && <section className="finProjection">
      <div className="finStats">
        <div><span>{monthName(end)}末の合計</span><b className={result.endBalance<0?"cashMinus":""}>{yen(result.endBalance)}</b>
          <small className={sign(result.difference)}>基準日比 {signed(result.difference)}</small></div>
        <div><span>銀行の最低残高</span><b className={result.minBankBalance<0?"cashMinus":""}>{yen(result.minBankBalance)}</b>
          <small>{fullDate(result.minDate)}</small></div>
        <div><span>月平均の基本収支</span><b className={sign(result.monthlyNet)}>{signed(result.monthlyNet)}</b><small>臨時入出金を除く</small></div>
      </div>
      <Curve result={result} base={data.baseDate}/>
    </section>}
    <details className="finOptions">
      <summary>予測期間と目標残高 <span>{data.months}カ月{amount(data.target)>0?" ・ 目標 "+yen(amount(data.target)):""}</span></summary>
      <div className="finInline">{[3,6,12,24].map(n=><button type="button" className="outline" key={n} aria-pressed={n===data.months}
        disabled={n>max} onClick={()=>period(n)}>{n}カ月</button>)}</div>
      <div className="finFields two">
        <label>予測の最終月<span className="finInline"><input type="month" aria-label="予測の最終月" min={data.baseDate.slice(0,7)}
          value={targetMonth} max="9999-12" onChange={e=>aim(e.target.value)}/>
          <button type="button" className="outline" disabled={!validMonth(targetMonth) || targetMonth<data.baseDate.slice(0,7)}
            onClick={()=>{const n=monthsThrough(data.baseDate,targetMonth);period(n,n-1);}}>反映</button></span></label>
        <label>銀行の目標残高<Amount name="銀行の目標残高" placeholder="任意" value={data.target} onValue={target=>update({target})}/></label>
      </div>
    </details>
    {result.ready && amount(data.target)>0 && <p className="finNotice">{result.targetDate?fullDate(result.targetDate)+"に銀行の目標残高に到達する見込みです。":"予測期間内に銀行の目標残高には届かない見込みです。"}</p>}
    {result.warnings.length>0 && <p className="finNotice amber">{result.warnings.join(" ")}</p>}
    <section className="finMonthly">
      <div className="finHeading"><h3>月ごとの収支</h3><Pager index={idx} total={limit} change={toPage}/></div>
      <div className="finInline pay"><PayDay name="給料日" value={data.salaryDay} onValue={salaryDay=>update({salaryDay})}/>
        <PayDay name="カード引落日" value={data.cardDay} onValue={cardDay=>update({cardDay})}/></div>
      <div className="finRows">
      {rows.map(r=><div className={"finRow"+(r.month===dateMonth?" selected":"")} key={r.month}>
        <div className="finRowTitle"><b>{monthName(r.month)}</b><span className={sign(r.net)}>{signed(r.net)}</span></div>
        <label>手取り給与<Amount name={monthName(r.month)+"の手取り給与"} disabled={r.salaryDate<=data.baseDate} value={data.overrides[r.month]?.salary??""}
          onValue={v=>editMonth(r,"salary",v)}/></label>
        <label>カード引落<Amount name={monthName(r.month)+"のカード引落額"} disabled={r.cardDate<=data.baseDate} value={data.overrides[r.month]?.card??""}
          onValue={v=>editMonth(r,"card",v)}/></label>
        <div className="finClosing"><span>月末合計</span><b className={r.totalBalance<0?"cashMinus":""}>{result.ready?yen(r.totalBalance):"—"}</b></div>
        <div className="finBreakdown"><span>口座固定費 {yen(r.fixed)}</span><span>臨時収支 {signed(r.extra)}</span>
          {result.ready && <><span className={r.bankBalance<0?"cashMinus":""}>銀行 {yen(r.bankBalance)}</span><span className={r.brokerageBalance<0?"cashMinus":""}>証券 {yen(r.brokerageBalance)}</span></>}</div>
      </div>)}</div>
      <div className="finHeading"><div className="finInline">
        {[1,12].map(n=><button key={n} type="button" className="outline" disabled={data.months>=max} onClick={()=>period(Math.min(max,data.months+n),data.months)}><Plus />{n}カ月追加</button>)}
      </div><Pager index={idx} total={limit} change={toPage}/></div>
      <p className="finNotice">期間合計　入金 {yen(result.totals.income)} ・ 出金 {yen(result.totals.expense)} ・ 収支 {signed(result.totals.income-result.totals.expense)}</p>
      <small>給与とカード代は空欄なら0円です。基準日以前は入力済みの金額を残したまま計算から外します。振替は収支に含みません。</small>
    </section>
  </>;
  const fixedTab = tab==="固定費" && <>
    <div className="finHeading"><h3>固定費 <small>{data.fixed.length} / 100</small></h3>
      <button type="button" className="primary" disabled={data.fixed.length>=100} onClick={()=>update({fixed:[newFixed(key()) as Fixed,...data.fixed]})}><Plus />固定費を追加</button></div>
    <p className="finNotice">口座払いは指定日に差し引きます。「カードに含む」は内訳用です。カード代の月別入力に含めてください。</p>
    {data.fixed.map((f,i)=><section className="finCard" key={f.id}>
      <div className="finInline">
        <input aria-label={"固定費名 "+(i+1)} maxLength={80} value={f.name} placeholder="例　家賃" onChange={e=>fixed(i,{name:e.target.value})}/>
        <button type="button" className="icon" aria-label={(f.name||"固定費")+"を削除"} onClick={()=>{
          if(confirm((f.name||"この固定費")+"を削除しますか？")) update({fixed:data.fixed.filter((_,j)=>i!==j)});
        }}><Trash2 /></button></div>
      <div className="finFields three">
        <label>1回の金額<Amount name={(f.name||"固定費")+"の金額"} value={f.amount} onValue={v=>fixed(i,{amount:v})}/></label>
        <label>支払方法<select value={f.method} onChange={e=>fixed(i,{method:e.target.value as Fixed["method"]})}>
          <option value="bank">口座払い</option><option value="card">カードに含む</option></select></label>
        {f.method==="bank"?<PayDay name="支払日" value={f.day} onValue={v=>fixed(i,{day:v})}/>:<small>カード引落月の内訳</small>}
      </div>
      <div className="finFields three">
        <label>開始月<input type="month" value={f.startMonth} min="2000-01" max="9999-12" onChange={e=>{if(!e.target.value||validMonth(e.target.value)) fixed(i,{startMonth:e.target.value});}}/></label>
        <label>終了月<input type="month" value={f.endMonth} min="2000-01" max="9999-12" onChange={e=>{if(!e.target.value||validMonth(e.target.value)) fixed(i,{endMonth:e.target.value});}}/></label>
        <label>発生月<select value={f.paymentMonths===null?"all":"pick"} onChange={e=>fixed(i,{paymentMonths:e.target.value==="all"?null:[]})}>
          <option value="all">毎月</option><option value="pick">月を選ぶ</option></select></label>
      </div>
      {f.paymentMonths!==null && <div className="finMonths">{range(12).map(n=>{
        const picked=f.paymentMonths||[], has=picked.includes(n);
        return <button className="outline" aria-pressed={has} key={n} onClick={()=>fixed(i,{paymentMonths:has?picked.filter(k=>k!==n):[...picked,n].sort((a,b)=>a-b)})}>{n}月</button>;
      })}</div>}
      {f.startMonth && f.endMonth && f.endMonth < f.startMonth ? <small className="cashMinus">終了月が開始月より前なので計算に含めていません。</small>
        : f.paymentMonths?.length===0 ? <small className="cashMinus">計算に含める月を選んでください。</small> : <small>開始月・終了月を空欄にすると期間を限定しません。</small>}
    </section>)}
    <p className="finNotice">期間内の口座払い固定費　{yen(result.totals.fixed)}</p>
  </>;
  const extrasTab = tab==="臨時入出金" && <>
    <div className="finHeading"><h3>賞与・臨時入出金 <small>{data.extras.length} / 100</small></h3></div>
    <div className="finInline finAdd">
      {["賞与","入金","出金","振替"].map((name,i)=><button className="outline" key={name} disabled={data.extras.length>=100}
        onClick={()=>createExtra(["income","income","expense","to-brokerage"][i],i===0)}><Plus />{name}</button>)}
    </div>
    <small>{inRange ? "選択中の"+fullDate(date)+"を新しい予定の初期日に使います。" : "基準日より後の予定日を入力してください。"}賞与は手取り額を入力してください。</small>
    {data.extras.length>1 && <div className="finInline"><button className="softBtn" onClick={()=>sortExtras(1)}>予定日が早い順</button>
      <button className="softBtn" onClick={()=>sortExtras(-1)}>遅い順</button></div>}
    {!data.extras.length && <div className="finEmpty"><CalendarDays />臨時の入出金はありません</div>}
    {data.extras.map((x,i)=><section className="finCard" key={x.id}>
      <div className="finInline">
        <input aria-label={"臨時入出金の名前 "+(i+1)} placeholder="内容を入力" value={x.name} maxLength={80} onChange={e=>extra(i,{name:e.target.value})}/>
        <button className="icon" disabled={!i} aria-label="上に移動" onClick={()=>update({extras:moveRow(data.extras,i,-1)})}><ChevronUp /></button>
        <button className="icon" disabled={i===data.extras.length-1} aria-label="下に移動" onClick={()=>update({extras:moveRow(data.extras,i,1)})}><ChevronDown /></button>
        <button className="icon" aria-label={(x.name||"入出金")+"を削除"} onClick={()=>{
          if(confirm((x.name||"この入出金")+"を削除しますか？")) update({extras:data.extras.filter((_,j)=>i!==j)});
        }}><Trash2 /></button>
      </div>
      <div className="finFields three">
        <label>予定日<input type="date" min="2000-01-01" max="9999-12-31" value={x.date}
          onChange={e=>{if (!e.target.value || validDate(e.target.value)) extra(i,{date:e.target.value});}}/></label>
        <label>種類<select value={x.type} onChange={e=>extra(i,{type:e.target.value})}>
          {Object.entries(EXTRA_TYPES).map(([v,t])=><option value={v} key={v}>{t.label}</option>)}</select></label>
        <label>金額<Amount name={(x.name||"入出金")+"の金額"} value={x.amount} onValue={v=>extra(i,{amount:v})}/></label>
      </div>
      {!validDate(x.date)||!validAmount(x.amount)?<small>予定日と金額がそろうと計算に反映されます。</small>:
        x.date<=data.baseDate || x.date>result.end ? <small className="cashMinus">予測期間外のため集計に含めていません。</small> : null}
    </section>)}
  </>;
  const ledgerTab = tab==="明細" && <>
    <div className="finHeading"><h3>入出金の予定　{fmt.format(result.eventCount)}件</h3>
      <Pager index={lidx} total={ledgerPages} change={toLedger}/></div>
    <small>日付を押すとその日をカレンダーで開きます。同日の増減は合算し、銀行休業日による移動は含めていません。</small>
    {result.eventCount===0 ? <div className="finEmpty"><CalendarDays />表示できる入出金はありません</div> :
    <div className="finLedger">
      {result.ledgerPage(lidx*pageSize,pageSize).map((e,i)=><div className="finEntry" key={i}>
        <button className="finDate" disabled={e.date>"2199-12-30"} onClick={()=>go(e.date)}>{fullDate(e.date)}</button>
        <b>{e.name}</b>
        <div>{e.bankChange!==0 && <span className={sign(e.bankChange)}>銀行 {signed(e.bankChange)}</span>}
          {e.brokerageChange!==0 && <span className={sign(e.brokerageChange)}>証券 {signed(e.brokerageChange)}</span>}</div>
        <small>当日末の銀行残高　{result.ready ? yen(e.dayEndBankBalance):"—"}</small>
      </div>)}
    </div>}
    <Pager index={lidx} total={ledgerPages} change={toLedger}/>
  </>;
  const dataTab = tab==="データ" && <>
    <h3>保存と読み込み</h3>
    <p className="finNotice">残高と入出金はこのブラウザにだけ保存します。共有端末では同じブラウザを使う人も閲覧できます。サイトデータを消す前や端末を替えるときは、JSONファイルを保存してください。</p>
    <div className="finInline">
      <button className="outline" onClick={()=>download("market-note-balance-"+data.baseDate+".json",snapshot??JSON.stringify(data,null,2),"application/json")}><Download />バックアップ保存（JSON）</button>
      <button className="outline" disabled={!result.ready||!!issue} onClick={()=>download("market-note-balance-"+data.baseDate+".csv",monthlyCSV(result.rows),"text/csv;charset=utf-8")}><Download />月別収支をCSV保存</button>
    </div>
    <button className="outline" onClick={load}><FileUp />バックアップを読み込む</button>
    <div className="finReset">
      {!reset ? <button className="cashMinus" onClick={()=>requestReset(true)}>残高管理を初期化</button> : <>
        <p>このブラウザに保存した残高・入出金・固定費と予測設定を初期化します。予定やメモは残ります。</p>
        <div className="finInline"><button className="outline" onClick={()=>requestReset(false)}>キャンセル</button>
          <button className="danger" disabled={stale} onClick={()=>update({},true)}>初期化する</button></div>
      </>}
    </div>
  </>;
  return <dialog className="finance" ref={ref} aria-label="残高管理" onCancel={e=>{e.preventDefault();close();}}
    onClick={e=>{if(e.target===e.currentTarget)close();}}>
    <div className="finShell">
      <header className="finHead"><h2><Wallet />残高管理</h2>
        <small>{!issue && !error && !stale && <><CircleCheck />このブラウザに自動保存</>}</small>
        <button className="icon" onClick={close} aria-label="残高管理を閉じる"><X /></button>
      </header>
      <nav aria-label="残高管理メニュー">{tabs.map(t=><button key={t} disabled={!!issue && t!=="データ"} aria-pressed={tab===t}
        onClick={()=>{switchTab(t);requestReset(false);inform("");}}>{t}</button>)}</nav>
      {(issue||error||stale) && <p className="finNotice amber" role="alert">{issue||error||"別の画面でデータが変更されました。閉じてから開き直してください。"}</p>}
      <div className="finBody" ref={body}>
        {message && <p className="finNotice" role="status">{message}</p>}
        {monthTab}{fixedTab}{extrasTab}{ledgerTab}{dataTab}
      </div>
      <div className="finFoot"><button className="primary" onClick={close}><CalendarDays />カレンダーに戻る</button></div>
    </div>
  </dialog>;
}
