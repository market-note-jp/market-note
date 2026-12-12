"use client";
import { useState, useMemo, useEffect, useCallback, useRef, type CSSProperties } from "react";
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  HardDrive,
  ListFilter,
  ArrowLeft,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImageIcon,
  ImagePlus,
  Link2,
  List,
  LoaderCircle,
  NotebookPen,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  StickyNote,
  X,
} from "lucide-react";
import holidays from "./holidays.json";
import {
  DAYS,
  blank,
  dateLabel,
  dayList,
  displayTime,
  grid,
  hasContent,
  makeEntry,
  md,
  monthOffset,
  monthStart,
  offset,
  onDay,
  parts,
  parseURL,
  today,
  weekday,
  type Entry,
} from "./dates";
import { Scenery } from "./art";
import { Dialog, Editor, Lightbox, type Edit } from "./editor";
import { getEntries, photoURL } from "./storage";
import { Files } from "./files";
import { marketIndex, MarketChip, MarketRows, MarketDetail, FilterFields, standard, range, type Market } from "./market";
import { useCash } from "./cash";


const views = ["月", "週", "一覧"] as const;
type View = (typeof views)[number];
type Panel = "data" | "settings" | "search" | "archive" | "picker" | "filter" | "market" | null;
const prefix = "market-note.planner.";
function setting(key:string) {
  try { return localStorage.getItem(prefix+key); } catch { return null; }
}
function hiddenTypes():string[] {
  try {
    const list=JSON.parse(setting("hidden") || "[]");
    if (Array.isArray(list)) return list.filter(x=>typeof x==="string");
  } catch {}
  return [];
}
const labels = { market: "市場予定", event: "自分の予定", holiday: "日本の祝日", memo: "メモ" };
const holidayEntries: Entry[] = Object.entries(holidays).map(([d, title]) => ({
  id: "h_" + d,
  title,
  kind: "holiday",
  start: d + "T00:00",
  end: offset(d, 1) + "T00:00",
  allDay: true,
  busy: false,
  color: 3,
  ...blank,
}));
const normalize = (s: string) => s.toLowerCase().normalize("NFKC").replace(/\s/g, "");
const onDate = (arr: Entry[], date: string) =>
  arr
    .filter((x) => onDay(x, date))
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
function EventRow({
  entry: e,
  date,
  open,
  upcoming = false,
}: {
  entry: Entry;
  date: string;
  open: () => void;
  upcoming?: boolean;
}) {
  const body = (
    <>
      <div className="rowText">
        <strong>{e.title}</strong>
        <span>
          {upcoming ? dateLabel(date) + "　" : ""}
          {e.kind === "holiday" ? "祝日" : displayTime(e, date)}
          {hasContent(e) && <Paperclip size={13} />}
        </span>
      </div>
      {e.kind !== "holiday" && <ChevronRight className="chev" size={16} />}
    </>
  );
  return e.kind === "holiday" ? (
    <div className="eventRow tone3">{body}</div>
  ) : (
    <button className={"eventRow tone" + e.color} onClick={open}>
      {body}
    </button>
  );
}

export default function Calendar({ initial }: { initial: string }) {
  const [now, clock] = useState(initial),
    [date, select] = useState(initial),
    [view, setView] = useState<View>("月"),
    [monday, weekStart] = useState(()=>setting("monday")==="1"),
    [entries, setEntries] = useState<Entry[]>([]),
    [loading, load] = useState(true),
    [error, fail] = useState(""),
    [toast, tell] = useState(""),
    [panel, show] = useState<Panel>(null),
    [edit, setEdit] = useState<Edit | null>(null),
    [query, find] = useState(""),
    [media, filter] = useState("すべて"),
    [pickerYear, yearTo] = useState(Number(initial.slice(0, 4))),
    [hide, setHide] = useState<string[]>(hiddenTypes),
    [filters, applyFilters] = useState(standard),
    [market, readMarket] = useState<Market|null>(null),
    [zoom, inspect] = useState<{ src: string; caption: string } | null>(null);
  const live = useRef(0),
    search = useRef<HTMLInputElement>(null);
  const refresh = useCallback(async () => {
    const gen = ++live.current;

    try {
      const result = await getEntries();
      if (gen === live.current) {
        setEntries(result);
        fail("");
      }
    } catch (ex) {
      if (gen === live.current) fail((ex as Error).message);
    } finally {
      if (gen === live.current) load(false);
    }
  }, []);
  useEffect(() => {
    const start = window.setTimeout(refresh, 0);
    window.addEventListener("planner-change", refresh);
    const update = () => {
      clock(today());
      if (document.visibilityState === "visible") refresh();
    };
    const id = setInterval(update, 120000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(id);
      window.clearTimeout(start);
      window.removeEventListener("planner-change", refresh);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => tell(""), 3200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (panel === "search" || panel === "archive") {
      const t = setTimeout(() => search.current?.focus(), 70);
      return () => clearTimeout(t);
    }
  }, [panel]);
  function jump(d: string) {
    if (d < "1900-01-01" || d > "2199-12-30") return;
    select(d);
  }
  function add(d = date) {
    setEdit({ entry: makeEntry(d), focus: "title" });
  }
  function open(e: Entry) {
    if (e.kind === "holiday") {
      jump(e.start.slice(0, 10));
      return;
    }
    setEdit({ entry: e, focus: e.kind === "event" ? "title" : "note" });
  }
  function toggleVisible(k: string) {
    const updated = hide.includes(k) ? hide.filter((x) => x !== k) : [...hide, k];
    setHide(updated);
    try {
      localStorage.setItem(prefix+"hidden", JSON.stringify(updated));
    } catch {}
  }
  function searchOpen(archive = false) {
    find("");
    filter("すべて");
    show(archive ? "archive" : "search");
  }
  const [year, month] = parts(date),
    first = monthStart(date);
  const week = dayList(offset(date, -((weekday(date) + (monday ? 6 : 0)) % 7)), 7);
  const change = (n: number) => jump(view === "週" ? offset(date, n * 7) : monthOffset(date, n));
  useEffect(() => {
    const listener = (ev: KeyboardEvent) => {
      if (
        panel ||
        market ||
        cash.active ||
        edit ||
        zoom ||
        ev.ctrlKey ||
        ev.altKey ||
        ev.metaKey ||
        ev.isComposing ||
        /input|textarea|select/i.test((ev.target as HTMLElement).tagName)
      )
        return;
      if (ev.key === "/") {
        ev.preventDefault();
        searchOpen();
      } else if (ev.key === "ArrowRight") change(1);
      else if (ev.key === "ArrowLeft") change(-1);
      else if (ev.key === "t") select(now);
      else if (ev.key === "n") add();
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });
  const all = useMemo(
    () => [...entries, ...holidayEntries].sort((a, b) => a.start.localeCompare(b.start)),
    [entries],
  );
  const visible = useMemo(() => all.filter((e) => !hide.includes(e.kind)), [all, hide]);
  const dates =
    view === "月"
      ? grid(date, monday)
      : view === "週"
        ? week
        : dayList(first, Number(offset(monthOffset(first, 1), -1).slice(8)));
  const cash = useCash(dates[0], dates[dates.length - 1], date, jump, tell,
    hide.includes("balance"), () => toggleVisible("balance"));
  const marketDays = useMemo(() => hide.includes("market") ? new Map<string,Market[]>() : marketIndex(filters), [filters,hide]);
  const dayMarkets = marketDays.get(date) ?? [];
  const grouped = dates.map((d) => ({ d, events:onDate(visible, d), markets:marketDays.get(d) ?? [] }));
  const countMarket = grouped.reduce((n,g)=>n+g.markets.length,0);
  const activeFilters = filters.important || filters.category !== "すべて" || filters.region !== "すべて";
  function openMarket(event:Market) {
    jump(event.date);
    show(null);
    readMarket(event);
  }
  const dayEntries = onDate(visible, date).filter((e) => e.kind !== "memo");
  const memo = entries.find((e) => e.id === "m_" + date);
  const editDay = (focus: Edit["focus"]) => setEdit({ entry: memo || makeEntry(date, true), focus });
  const next = visible.find(
    (x) => x.start.slice(0, 10) > date && x.kind === "event",
  );
  const itemCount = visible.filter(
    (x) =>
      x.kind === "event" &&
      x.start < monthOffset(first, 1) + "T00:00" &&
      x.end > first + "T00:00",
  ).length;
  const searchResult = entries
    .filter(
      (e) =>
        (panel === "search" || hasContent(e)) &&
        (media === "すべて" ||
          (media === "写真" && e.photos.length) ||
          (media === "リンク" && e.links.length) ||
          (media === "メモ" && e.note)) &&
        normalize(
          [e.title, e.start.slice(0, 10), e.note, ...e.photos.map((p) => p.caption), ...e.links].join(" "),
        ).includes(normalize(query)),
    )
    .sort((a, b) =>
      panel === "archive"
        ? (b.updated || b.start).localeCompare(a.updated || a.start)
        : Math.abs(Date.parse(a.start + ":00Z") - Date.parse(now)) -
          Math.abs(Date.parse(b.start + ":00Z") - Date.parse(now)),
    );
  const row = (e: Entry, d: string) => (
    <EventRow
      key={e.id}
      entry={e}
      date={d}
      open={() => {
        jump(d);
        open(e);
      }}
    />
  );
  const showPicker = () => {
    yearTo(year);
    show("picker");
  };
  const close = () => show(null);
  return (
    <>
      <header className="top">
        <div className="shell headerLine">
          <a className="brand" href="../../" aria-label="Market Note ホーム">
            <span aria-hidden="true">M</span>Market Note
          </a>
          <a className="marketBack" href="../"><ArrowLeft size={15}/>市場カレンダー</a>
          <div className="tools">
            <button className="searchBox" aria-label="予定やメモを検索" onClick={() => searchOpen()}>
              <Search />
              <span>予定やメモを検索</span>
              <kbd>/</kbd>
            </button>
            <button
              className="records"
              aria-label="記録を見返す"
              title="記録を見返す"
              onClick={() => searchOpen(true)}
            >
              <BookOpen />
              <span>記録</span>
            </button>
            <button className="primary addTop" aria-label="予定を追加" onClick={() => add()}>
              <Plus />
              <span>予定を追加</span>
            </button>
            <button className="icon" aria-label="カレンダー設定" title="カレンダー設定" onClick={() => show("settings")}>
              <Settings2 />
            </button>
          </div>
        </div>
      </header>
      <div className="shell plannerHeading">
        <h1>マイカレンダー</h1>
        <a className="marketBack compact" href="../"><ArrowLeft size={15}/>市場カレンダー</a>
        <button className="dataBtn" onClick={()=>show("data")}><HardDrive/>このブラウザに保存<ChevronRight/></button>
      </div>
      <main id="main-content" className="shell main">
        {error && (
          <div role="alert" className="errorPanel">
            <AlertCircle />
            {error}
            <button className="outline" onClick={() => refresh()}>
              再読込
            </button>
          </div>
        )}
        <section className="calendar panel">
          <div className="bar">
            <div className="calNav">
              <button className="monthName" onClick={showPicker}>
                <span>{year}年</span> {month}月<ChevronDown />
              </button>
              <div className="nav">
                <button
                  className="icon"
                  aria-label={view === "週" ? "前の週" : "前の月"}
                  onClick={() => change(-1)}
                >
                  <ChevronLeft />
                </button>
                <button
                  className="icon"
                  aria-label={view === "週" ? "次の週" : "次の月"}
                  onClick={() => change(1)}
                >
                  <ChevronRight />
                </button>
              </div>
              <button className="outline today" onClick={() => select(now)}>
                今日
              </button>
            </div>
            <div className="segments viewButtons">
              {views.map((v, i) => {
                const Icon = [CalendarDays, CalendarRange, List][i];
                return (
                  <button
                    key={v}
                    className={view === v ? "active" : ""}
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                  >
                    <Icon />
                    {v}
                  </button>
                );
              })}
            </div>
          </div>
          {cash.strip}
          {view === "月" ? (
            <div className="monthGrid" style={{ "--rows": dates.length / 7 } as CSSProperties}>
              {dates.slice(0, 7).map((d) => (
                <div key={d} className={"weekday w" + weekday(d)}>
                  {DAYS[weekday(d)]}
                </div>
              ))}
              {grouped.map(({ d, events, markets }) => {
                const focus = d === date,
                  isToday = d === now,
                  out = d.slice(0, 7) !== date.slice(0, 7);
                const records = events.filter((e) => e.kind === "memo" || hasContent(e));
                const schedule = events.filter((e) => e.kind !== "memo");
                return (
                  <div
                    key={d}
                    className={
                      "cell w" +
                      weekday(d) +
                      (focus ? " focused" : "") +
                      (isToday ? " current" : "") +
                      (out ? " outside" : "")
                    }
                    onClick={() => jump(d)}
                    onDoubleClick={(v) => {
                      if ((v.target as Element).closest(".cellTarget")) add(d);
                    }}
                  >
                    <button
                      className="cellTarget"
                      aria-label={dateLabel(d) + "、予定" + schedule.length + "件、市場予定" + markets.length + "件"}
                      aria-current={isToday ? "date" : undefined}
                      aria-pressed={focus}
                      onClick={(v) => {
                        v.stopPropagation();
                        jump(d);
                      }}
                    />
                    <div className="numLine">
                      <span className="num">{Number(d.slice(8))}</span>
                      {records.length > 0 && (
                        <button
                          className="flag"
                          aria-label="記録を開く"
                          onClick={(v) => {
                            v.stopPropagation();
                            jump(d);
                            open(records[0]);
                          }}
                        >
                          {records.some((e) => e.photos.length) ? <ImageIcon /> : <StickyNote />}
                        </button>
                      )}
                      {schedule.length > 2 && (
                        <button
                          className="compactMore"
                          title="選択日のすべての予定"
                          aria-label={md(d) + "の予定をすべて表示"}
                          onClick={(v) => {
                            v.stopPropagation();
                            jump(d);
                          }}
                        >
                          +{schedule.length - 2}
                        </button>
                      )}
                      <button
                        className="cellAdd"
                        aria-label={md(d) + "に追加"}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onClick={(v) => {
                          v.stopPropagation();
                          jump(d);
                          add(d);
                        }}
                      >
                        <Plus />
                      </button>
                    </div>
                    <MarketChip events={markets} open={()=>{jump(d);if(markets.length===1) openMarket(markets[0]); else show("market");}} />
                    {cash.chip(d)}
                    <div className="pills">
                      {schedule.slice(0, 3).map((e) => (
                        <button
                          key={e.id}
                          title={displayTime(e, d) + " " + e.title}
                          className={
                            "pill tone" +
                            e.color +
                            (e.title.replace(/[^\x00-\x7F]/g, "xx").length > 10 ? " longTitle" : "")
                          }
                          onClick={(v) => {
                            v.stopPropagation();
                            jump(d);
                            if (e.kind !== "holiday") open(e);
                          }}
                        >
                          {!e.allDay && e.start.startsWith(d) && <time>{e.start.slice(11)}</time>}
                          <span>{e.title}</span>
                        </button>
                      ))}
                      {schedule.length > 3 && (
                        <button className="more" onClick={() => jump(d)}>
                          ほか{schedule.length - 3}件
                        </button>
                      )}
                    </div>
                    <div className="dots">
                      {!!markets.length && <i className="marketRow"/>}
                      {events.slice(0, 4).map((e) => (
                        <i key={e.id} className={"tone" + e.color} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className={"agenda " + (view === "週" ? "weekly" : "monthly")}>
              {view === "一覧" && (
                <div className="listHeader">
                  {month}月の予定 <strong>{itemCount}件</strong>{countMarket>0 && <>　市場 <strong>{countMarket}件</strong></>}{cash.count > 0 && <>　入出金 <strong>{cash.count}件</strong></>}
                </div>
              )}
              {grouped
                .filter(({ d, events, markets }) => view === "週" || events.length > 0 || markets.length || cash.day(d)?.items.length)
                .map(({ d, events, markets }) => (
                  <div key={d} className={"agendaDay w" + weekday(d) + (d === date ? " focusDay" : "")}>
                    <button onClick={() => jump(d)} className="agendaDate">
                      {dateLabel(d)}
                      {d === now && <span>今日</span>}
                    </button>
                    <div className="agendaRows">
                      {cash.chip(d, true)}
                      <MarketRows events={markets} open={openMarket}/>
                      {events.length ? (
                        events.map((e) => row(e, d))
                      ) : cash.day(d)?.items.length || markets.length ? null : (
                        <button onClick={() => add(d)} className="emptyLine">
                          予定なし
                        </button>
                      )}
                    </div>
                    <button
                      className="icon"
                      aria-label={md(d) + "に追加"}
                      onClick={() => {
                        jump(d);
                        add(d);
                      }}
                    >
                      <Plus />
                    </button>
                  </div>
                ))}
              {view === "一覧" && !grouped.some((x) => x.events.length || x.markets.length || cash.day(x.d)?.items.length) && (
                <div className="emptyCenter">
                  <CalendarDays />
                  この月の予定はありません
                  <button className="outline" onClick={() => add()}>
                    予定を追加
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="legend">
            {(["market", "event", "holiday"] as const).map((k) => (
              <button
                key={k}
                className={"key " + k + (hide.includes(k) ? " off" : "")}
                aria-pressed={!hide.includes(k)}
                onClick={() => toggleVisible(k)}
              >
                <span>{!hide.includes(k) && <Check />}</span>
                {labels[k]}
              </button>
            ))}
            <button className={"marketFilterBtn"+(activeFilters?" filtered":"")} onClick={()=>show("filter")} aria-label="市場予定の絞り込み">
              <ListFilter/><span>{activeFilters?"絞り込み中":"絞り込み"}</span>
            </button>
            <button className="icon" aria-label="表示設定" onClick={() => show("settings")}>
              <SlidersHorizontal />
            </button>
          </div>
        </section>
        <aside>
          <section className="dayPanel panel">
            <Scenery date={date} isToday={date === now} />
            <div className="dayBody">
              <div className="line split sectionTitle">
                <h2>
                  この日の予定 <span className="badge">{dayEntries.length}</span>
                </h2>
                <button className="icon addDay" aria-label="選んだ日に予定を追加" onClick={() => add()}>
                  <Plus />
                </button>
              </div>
              {loading && !entries.length ? (
                <div className="empty">
                  <LoaderCircle className="spin" />
                  読み込み中
                </div>
              ) : dayEntries.length ? (
                <div className="dayEvents">{dayEntries.map((e) => row(e, date))}</div>
              ) : (
                <div className="noEvents">
                  <span>自分の予定はありません</span>
                  {next && (
                    <div className="upcoming">
                      <small>次の予定</small>
                      <EventRow
                        entry={next}
                        date={next.start.slice(0, 10)}
                        upcoming
                        open={() => {
                          jump(next.start.slice(0, 10));
                          open(next);
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
            {cash.detail}
            {!hide.includes("market") && <section className="dayMarket">
              <div className="line split">
                <h2>市場予定<span className="badge">{dayMarkets.length}</span></h2>
                <button className="icon" aria-label="市場予定を絞り込む" onClick={()=>show("filter")}><ListFilter/></button>
              </div>
              {dayMarkets.length ? <div className="dayEvents"><MarketRows events={dayMarkets} open={openMarket}/></div>
               : <small>{date<range[0] || date>range[1] ? "この日は市場予定の掲載範囲外です" : activeFilters ? "絞り込み条件に一致する予定はありません" : "この日の掲載はありません"}</small>}
            </section>}
          </section>
          <section className="panel dayMemo">
            <div className="line split sectionTitle">
              <h2>
                <NotebookPen />
                この日のメモ
              </h2>
              <button className="icon" onClick={() => editDay("note")} aria-label="この日のメモを編集">
                <Pencil />
              </button>
            </div>
            <button
              className={"notePreview" + (memo?.note ? "" : " emptyNote")}
              onClick={() => editDay("note")}
            >
              {memo?.note || "メモを書く…"}
            </button>
            {memo && (
              <>
                <div className="thumbnails">
                  {memo.photos.map((p) => (
                    <button
                      key={p.id}
                      title={p.caption}
                      onClick={() => inspect({ src: photoURL(p.id), caption: p.caption })}
                    >
                      <img src={photoURL(p.id)} alt={p.caption || "添付写真"} />
                    </button>
                  ))}
                </div>
                {memo.links.map((u) => (
                  <a className="quicklink" href={u} target="_blank" rel="noreferrer" key={u}>
                    <Link2 size={15} />
                    {parseURL(u)?.hostname}
                    <ExternalLink size={13} />
                  </a>
                ))}
              </>
            )}
            <div className="noteActions">
              <button onClick={() => editDay("photo")}>
                <ImagePlus />
                写真を追加
              </button>
              <button onClick={() => editDay("link")}>
                <Link2 />
                リンクを追加
              </button>
            </div>
          </section>
          <button className="panel syncCard" onClick={()=>show("data")}>
            <HardDrive size={28}/><div><strong>データの保存・読み込み</strong><small>予定、写真、メモと残高のバックアップ</small></div><ChevronRight/>
          </button>
        </aside>
      </main>
      {panel === "picker" && (
        <Dialog title="年月を選択" close={close}>
          <div className="picker">
            <div className="line split">
              <button className="icon" aria-label="前年" onClick={() => yearTo((y) => Math.max(1900, y - 1))}>
                <ChevronLeft />
              </button>
              <b>{pickerYear}年</b>
              <button className="icon" aria-label="翌年" onClick={() => yearTo((y) => Math.min(2199, y + 1))}>
                <ChevronRight />
              </button>
            </div>
            <div className="months">
              {Array.from({ length: 12 }, (_, i) => (
                <button
                  className={month === i + 1 && pickerYear === year ? "chosen" : ""}
                  key={i}
                  onClick={() => {
                    jump(monthOffset(date, (pickerYear - year) * 12 + i + 1 - month));
                    close();
                  }}
                >
                  {i + 1}月
                </button>
              ))}
            </div>
          </div>
        </Dialog>
      )}
      {panel === "settings" && (
        <Dialog title="カレンダー設定" close={close}>
          <div className="flow settings">
            <button className="outline" onClick={()=>show("data")}><HardDrive/>データの保存・読み込み</button>
            <button className="outline" onClick={()=>show("filter")}><ListFilter/>市場予定の絞り込み</button>
            <label className="line split">
              入出金と残高を表示
              <input type="checkbox" checked={!hide.includes("balance")} onChange={() => toggleVisible("balance")} />
            </label>
            <button className="outline" onClick={() => { close(); cash.openImport(); }}>
              残高データを読み込む
            </button>
            <div className="line split">
              週の始まり
              <div className="segments">
                {["日曜", "月曜"].map((s, i) => (
                  <button
                    key={s}
                    className={monday === !!i ? "active" : ""}
                    onClick={() => {
                      weekStart(!!i);
                      try {
                        localStorage.setItem(prefix+"monday", String(i));
                      } catch {}
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            {(["market", "event", "holiday"] as const).map((k) => (
              <label key={k} className="line split">
                {labels[k]}を表示
                <input type="checkbox" checked={!hide.includes(k)} onChange={() => toggleVisible(k)} />
              </label>
            ))}
            <a
              href="https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html"
              target="_blank"
              rel="noreferrer"
              className="textlink"
            >
              内閣府の祝日データ（2000〜2027年）
              <ExternalLink size={14} />
            </a>
            <div className="hint">日付と時刻は日本時間（JST）で表示します。個人の予定や残高は、このブラウザ内だけに保存します。</div>
          </div>
        </Dialog>
      )}
      {panel === "data" && <Dialog title="データの保存・読み込み" close={close}>
        <Files entries={entries} refresh={refresh} balance={()=>{close();cash.openManage();}}/>
      </Dialog>}
      {panel === "filter" && <Dialog title="市場予定の絞り込み" close={close}>
        <FilterFields filters={filters} onChange={f=>{if(hide.includes("market")) toggleVisible("market");applyFilters(f);}}/>
        <div className="foot"><button className="primary" onClick={close}>カレンダーに戻る</button></div>
      </Dialog>}
      {panel === "market" && <Dialog title={dateLabel(date)+"の市場予定"} close={close}>
        <div className="settings flow"><MarketRows events={dayMarkets} open={openMarket}/></div>
      </Dialog>}
      {market && <Dialog title="市場予定" close={()=>readMarket(null)}>
        <MarketDetail item={market} add={entry=>{readMarket(null);setEdit({entry,focus:"title"});}}/>
      </Dialog>}
      {(panel === "search" || panel === "archive") && (
        <Dialog title={panel === "archive" ? "記録を見返す" : "予定と記録を検索"} close={close} wide>
          <div className="finder">
            <div className="line searchInput">
              <Search />
              <input
                ref={search}
                aria-label="検索"
                placeholder="予定、メモ、URL、写真を残した理由"
                value={query}
                onChange={(v) => find(v.target.value)}
              />
              {query && (
                <button className="icon" aria-label="検索をクリア" onClick={() => find("")}>
                  <X />
                </button>
              )}
            </div>
            <div className="line wrap filters">
              {["すべて", "メモ", "写真", "リンク"].map((f) => (
                <button className={f === media ? "chosen" : ""} key={f} onClick={() => filter(f)}>
                  {f}
                </button>
              ))}
              <small>{searchResult.length}件</small>
            </div>
            <div className="results">
              {searchResult.length ? (
                searchResult.slice(0, 300).map((e) => (
                  <article key={e.id}>
                    <button
                      className="resultMain"
                      onClick={() => {
                        select(e.start.slice(0, 10));
                        open(e);
                        close();
                      }}
                    >
                      <div className="meta">
                        {e.start.slice(0, 4)}年{dateLabel(e.start)}　
                        {labels[e.kind]}{" "}
                        {e.allDay ? "" : displayTime(e)}
                      </div>
                      <b>{e.title}</b>
                      {e.note && <p>{e.note}</p>}
                    </button>
                    {e.photos.map((p) => (
                      <button
                        className="resultPhoto"
                        key={p.id}
                        onClick={() => inspect({ src: photoURL(p.id), caption: p.caption })}
                      >
                        <img alt="" src={photoURL(p.id)} loading="lazy" />
                        {p.caption || "画像を開く"}
                      </button>
                    ))}
                    {e.links.map((u) => (
                      <a target="_blank" rel="noreferrer" href={u} className="quicklink" key={u}>
                        <Link2 />
                        {u}
                      </a>
                    ))}
                  </article>
                ))
              ) : (
                <div className="emptyCenter">
                  <BookOpen />
                  {panel === "archive" && !query
                    ? "写真・メモ・リンクを残すと、ここで見返せます"
                    : "一致する記録がありません"}
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}
      {cash.dialog}
      {edit && (
        <Editor
          edit={edit}
          close={() => setEdit(null)}
          done={(msg, d) => {
            setEdit(null);
            tell(msg);
            if (d) jump(d);
            refresh();
          }}
        />
      )}
      {zoom && <Lightbox {...zoom} close={() => inspect(null)} />}
      {toast && (
        <div className="toast" role="status">
          <Check size={18} />
          {toast}
        </div>
      )}
    </>
  );
}
