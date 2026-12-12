import { ChevronRight, ExternalLink, ListFilter, CalendarPlus, TrendingUp } from "lucide-react";
import { marketCalendarEvents, marketCalendarReviewedAt, type MarketCalendarEvent } from "../app/market-calendar-data";
import { dateLabel, makeEntry, offset, type Entry } from "./dates";

export type Market = MarketCalendarEvent;
export type Filters = { region: string; category: string; important: boolean };
export const standard: Filters = { region: "すべて", category: "すべて", important: false };
const categories = ["すべて", "決算", "経済指標", "金融政策", "休場", "短縮取引"];
const regions = ["すべて", "日本", "米国"];
const order = (v:Market) => v.date + (v.time.match(/^\d\d:\d\d/)?.[0] || (v.time==="休場"?"00:00":"24:00"));
const items = [...marketCalendarEvents].sort((a,b)=>order(a).localeCompare(order(b)));
export const range = [items[0].date,items.at(-1)!.date];

export function marketIndex(filters:Filters) {
  const index = new Map<string,Market[]>();
  for (const item of items) {
    if (filters.important && item.importance !== "高") continue;
    if (filters.category !== "すべて" && item.category !== filters.category) continue;
    if (filters.region !== "すべて" && item.region !== filters.region) continue;
    const rows = index.get(item.date) || [];
    rows.push(item);
    index.set(item.date, rows);
  }
  return index;
}

export function marketDraft(item: Market): Entry {
  const event = makeEntry(item.date);
  const timed = /^\d{2}:\d{2}$/.test(item.time);
  const start = item.date + "T" + (timed ? item.time : "00:00");
  const end = timed ? new Date(Date.parse(start + ":00Z") + 3600000).toISOString().slice(0,16)
    : offset(item.date,1) + "T00:00";
  return {...event, title:item.title, start, end, allDay:!timed, busy:false, color:1, links:[item.sourceUrl],
    note: (!timed ? item.time + "　" : "") + item.summary};
}

export function MarketRows({events,open}:{events:Market[];open:(m:Market)=>void}) {
  return events.map(e=>
    <button className="eventRow marketRow" key={e.id} onClick={()=>open(e)}>
      <div className="rowText">
        <strong>{e.title}</strong>
        <span>{e.time}　{e.region}・{e.category}</span>
      </div>
      <ChevronRight className="chev" />
    </button>);
}

export function MarketChip({events,open}:{events:Market[];open:()=>void}) {
  if(!events.length) return null;
  const top=events.find(e=>e.importance==="高") || events[0];
  return <button className="marketChip" title={events.map(e=>e.title).join("、")}
    aria-label={dateLabel(top.date)+"の市場予定 "+events.length+"件　"+top.title}
    onClick={e=>{e.stopPropagation();open();}} onDoubleClick={e=>e.stopPropagation()}>
    <span>{top.title}</span>{events.length>1&&<b>+{events.length-1}</b>}
  </button>;
}

export function MarketDetail({item,add}:{item:Market;add:(e:Entry)=>void}) {
  return <div className="flow settings marketDetail">
    <div>
      <span className="marketTag">{item.region} ・ {item.category} ・ 重要度 {item.importance}</span>
      <h3>{item.title}</h3>
      <b>{item.date.slice(0,4)}年{dateLabel(item.date)}　{item.time}</b>
    </div>
    <p>{item.summary}</p>
    {item.forecast && <div className="hint">
      <h4>市場予想</h4>
      {item.forecast.values.map(v=><p key={v}>{v}</p>)}
      <a className="textlink" href={item.forecast.sourceUrl} target="_blank" rel="noreferrer">{item.forecast.sourceName}（{item.forecast.reviewedAt}）<ExternalLink size={14}/></a>
    </div>}
    <div>
      <a className="textlink" href={item.sourceUrl} target="_blank" rel="noreferrer">{item.sourceName}<ExternalLink size={15}/></a>
      {item.sourceTime && <small>現地基準　{item.sourceTime}</small>}
    </div>
    <button className="primary" onClick={()=>add(marketDraft(item))}><CalendarPlus/>自分の予定にコピー</button>
    <small>保存前に日時やメモを編集できます。コピーした予定は市場予定の更新と連動しません。</small>
  </div>;
}

export function FilterFields({filters,onChange}:{filters:Filters;onChange:(f:Filters)=>void}) {
  return <div className="flow settings">
    <div className="marketFilters">
      <label>分類<select value={filters.category} onChange={e=>onChange({...filters,category:e.target.value})}>
        {categories.map(c=><option key={c}>{c}</option>)}
      </select></label>
      <label>地域<select value={filters.region} onChange={e=>onChange({...filters,region:e.target.value})}>
        {regions.map(c=><option key={c}>{c}</option>)}
      </select></label>
    </div>
    <label className="line split">重要度が高い予定だけ表示
      <input type="checkbox" checked={filters.important} onChange={e=>onChange({...filters,important:e.target.checked})}/>
    </label>
    <button className="outline" onClick={()=>onChange(standard)}><ListFilter/>絞り込みを解除</button>
    <div className="hint">
      掲載範囲　{range[0]} 〜 {range[1]}<br/>更新日　{marketCalendarReviewedAt}<br/>
      主な予定を抜粋しています。時刻は日本時間、休場・短縮取引は現地の取引日です。公表予定は変更されることがあります。
    </div>
    <a className="textlink" href="../"><TrendingUp/>市場カレンダーに戻る<ChevronRight/></a>
  </div>;
}
