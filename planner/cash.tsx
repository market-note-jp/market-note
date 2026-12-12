"use client";
import { useEffect, useEffectEvent, useMemo, useState, useRef } from "react";
import { ChevronRight, ClipboardPaste, Eye, EyeOff, FileUp, Plus, Wallet } from "lucide-react";
import { dateLabel, isDay } from "./dates";
import { calendarBalances } from "./balance/forecast.mjs";
import { STORAGE_KEY, normalize, EXTRA_TYPES, LIMIT } from "./balance/core.mjs";
import { decodeCopy, hasInputs } from "./balance/transfer.mjs";
import { Dialog } from "./editor";
import { Finance } from "./finance";
import type { Budget } from "./balance/types";

const formatter = new Intl.NumberFormat("ja-JP");
const yen = (n: number | bigint) => formatter.format(n) + "円";
const signed = (n: number) => (n > 0 ? "+" : "") + yen(n);
const moneyClass = (n: number | bigint) => n > 0 ? "cashPlus" : n < 0 ? "cashMinus" : "cashNeutral";
type Day = {
  items: Array<{ name: string; account: string; value: number; transferred: number }>;
  income: number;
  expense: number;
  transfers: number;
  net: number;
  balances: { bank: bigint; brokerage: bigint; total: bigint } | null;
};
type Mode = "manage" | "import" | "day" | "add" | null;
type State = ReturnType<typeof normalize>;
export function useCash(from: string, to: string, date: string, jump: (d: string) => void,
    notify: (msg: string) => void, hidden: boolean, reveal: () => void) {
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [fault, setFault] = useState("");
  const [mode, setMode] = useState<Mode>(null);
  const [received, setReceived] = useState<State | null>(null);
  const [error, setError] = useState("");
  const original = useRef<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const paste = useRef<HTMLTextAreaElement>(null);
  const epoch = useRef(0);
  const [copiedText, setCopiedText] = useState("");
  const [success, setSuccess] = useState(false);
  const [origin, setOrigin] = useState("");
  function resetInput() {
    setError("");
    return ++epoch.current;
  }
  function preview(text: string) {
    resetInput();
    try {
      setReceived(decodeCopy(text));
      setCopiedText("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function pasteNow() {
    if (copiedText.trim()) return preview(copiedText);
    const id = resetInput();
    try {
      const value = await navigator.clipboard.readText();
      if (epoch.current !== id) return;
      if (!value) throw Error();
      preview(value);
    } catch {
      if (epoch.current !== id) return;
      paste.current?.focus();
      setError("自動で貼り付けられませんでした。入力欄を長押しして「貼り付け」を選んでください。");
    }
  }
  function open(m: Mode) {
    resetInput();
    setCopiedText("");
    setOrigin("");
    setSuccess(false);
    setReceived(null);
    original.current = snapshot;
    setMode(m);
  }
  const handleLink = useEffectEvent(() => {
    const hash = location.hash;
    const params = new URLSearchParams(location.search);
    const action = params.get("balance");
    const day = hash.startsWith("#day=") && isDay(hash.slice(5)) ? hash.slice(5) : "";
    if (day) jump(day);
    if (action === "manage" || action === "import") {
      open(action);
      // On first load, the storage read and this effect are batched together.
      try { original.current = localStorage.getItem(STORAGE_KEY); } catch {}
      params.delete("balance");
    } else if (!day) return;
    history.replaceState(history.state, "", location.pathname + (params.size ? "?" + params : "") + (day ? "" : hash));
  });
  useEffect(() => {
    function read() {
      try { setSnapshot(localStorage.getItem(STORAGE_KEY)); setFault(""); }
      catch { setFault("ブラウザの保存設定を確認してください。"); }
    }
    function link() { handleLink(); }
    read();
    link();
    window.addEventListener("hashchange", link);
    window.addEventListener("pageshow", read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener("hashchange", link);
      window.removeEventListener("pageshow", read);
      window.removeEventListener("storage", read);
    };
  }, []);
  const { result, error: invalid } = useMemo(() => {
    try {
      return { result: snapshot === null ? null : calendarBalances(JSON.parse(snapshot), from, to), error: "" };
    } catch { return { result: null, error: "保存データを確認してください。" }; }
  }, [snapshot, from, to]);
  const state = result?.state;
  const problem = fault || invalid;
  const day = (d: string): Day | undefined => hidden ? undefined : result?.days.get(d);
  const current = day(date);
  const manage = () => open("manage");
  const close = () => open(null);
  function commit(next: State, importing: boolean) {
    try {
      if (localStorage.getItem(STORAGE_KEY) !== original.current) {
        setError("別の画面で更新されました。いったん閉じて、もう一度お試しください。");
        return;
      }
      const json = JSON.stringify(next);
      localStorage.setItem(STORAGE_KEY, json);
      if (localStorage.getItem(STORAGE_KEY) !== json) throw new Error();
      setSnapshot(json);
      setFault("");
    } catch { setError("保存できません。ブラウザの空き容量や保存設定を確認してください。"); return; }
    if (importing) {
      if (hidden) reveal();
      const end = calendarBalances(next, next.baseDate, next.baseDate).end;
      if (date < next.baseDate || date > end) jump(next.baseDate);
      resetInput();
      setSuccess(true);
      return;
    }
    close();
    notify("入出金を追加しました");
  }
  const canAdd = state && current && date > state.baseDate && state.extras.length < 100;
  const dayContent = (
    <div className="cashDay">
      <div className="line split">
        <h2><Wallet />この日の入出金</h2>
        {canAdd && <button className="icon" aria-label="この日に入出金を追加" onClick={() => open("add")}><Plus /></button>}
      </div>
      {current ? <>
        {current.items.length ? <ul>
          {current.items.map((item, i) => <li key={i}>
            <div><b>{item.name}</b><small>{item.account}</small></div>
            <strong className={moneyClass(item.value)}>{item.transferred ? yen(item.transferred) : signed(item.value)}</strong>
          </li>)}
        </ul> : <small>{date === state?.baseDate ? "残高の基準日です。翌日から集計します。" : "入出金の予定はありません"}</small>}
        {current.balances ? <div className="cashTotals">
          <span>{date === state?.baseDate ? "基準日の残高" : "この日の予測残高"}</span>
          <strong className={current.balances.total < 0 ? "cashMinus" : ""}>{yen(current.balances.total)}</strong>
          <span>銀行</span><span className={current.balances.bank < 0 ? "cashMinus" : ""}>{yen(current.balances.bank)}</span>
          <span>証券</span><span className={current.balances.brokerage < 0 ? "cashMinus" : ""}>{yen(current.balances.brokerage)}</span>
        </div> : <small>銀行残高を入力すると予測残高が表示されます。</small>}
        {state && state.extras.length >= 100 && <small>臨時入出金の登録上限は100件です。</small>}
      </> : <small>予測期間は{state?.baseDate} 〜 {result?.end}です。</small>}
      <button className="cashEdit" onClick={manage}>残高管理を開く<ChevronRight /></button>
    </div>
  );
  const dialog = mode === "manage" ?
    <Finance date={date} snapshot={snapshot} issue={problem} initial={state as unknown as Budget || null} close={close}
      saved={next=>{setSnapshot(next);setFault("");}} go={d=>{jump(d);close();}} load={()=>open("import")} />
  : mode === "import" ? <Dialog title={success ? "読み込みが完了しました" : "残高データを読み込む"} close={close}>
    <div className="settings flow cashImport">
      {received ? <>
        <div className="profile line"><Wallet /><div><b>基準日　{received.baseDate}</b>
          <small>銀行残高 {received.bankBalance === "" ? "未入力" : "入力あり"} ・ 証券残高 {received.brokerageBalance === "" ? "未入力" : "入力あり"}</small>
          <small>給与・カード {Object.keys(received.overrides).length}カ月 ・ 固定費 {received.fixed.filter((x: {amount: unknown}) => x.amount !== "").length}件 ・ 臨時入出金 {received.extras.length}件</small></div></div>
        {success ? <>
          <p role="status">カレンダーの「残高管理」に保存しました。元のデータはそのまま残ります。</p>
          <div className="line">
            <button onClick={manage} className="outline">残高を確認</button>
            <button className="primary" onClick={close}>カレンダーを見る</button>
          </div>
          {origin === "paste" && <small>クリップボードに金額を含むデータが残っている場合は、読み込み後に削除してください。</small>}
        </> : <>
          <p>{snapshot ? "このブラウザの残高・入出金を上の内容で置き換えます。" : "このブラウザに残高と入出金をコピーします。"}元のファイルは変更されません。</p>
          <div className="line"><button className="outline" onClick={close}>キャンセル</button>
            <button className="primary" onClick={() => commit(received, true)}>{snapshot ? "置き換えて保存" : "保存する"}</button></div>
        </>}
      </> : <>
        <p>残高管理で保存したJSONファイルを選んでください。内容を確認してから保存できます。</p>
        <div className="importAlternatives">
          <input type="file" hidden ref={file} accept=".json,application/json" onChange={async e => {
            const blob = e.target.files?.[0]; e.target.value = "";
            if (!blob) return;
            const id = resetInput();
            setOrigin("file");
            try {
              if (blob.size > 10000000) throw Error("ファイルが大きすぎます。");
              const text = await blob.text();
              if (id === epoch.current) preview(text);
            } catch (e) { if (id === epoch.current) setError((e as Error).message); }
          }} />
          <button className="primary" onClick={() => { resetInput(); file.current?.click(); }}><FileUp />バックアップを選ぶ</button>
        </div>
        <details className="pasteOption">
          <summary>コピーしたデータを貼り付ける</summary>
          <label className="pasteField">残高データ
            <textarea ref={paste} value={copiedText} rows={2} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
              placeholder="ここに貼り付け" maxLength={10000000}
              onChange={e => { resetInput(); setCopiedText(e.target.value); }} />
          </label>
          <button className="outline" onClick={() => { setOrigin("paste"); pasteNow(); }}>
            <ClipboardPaste />{copiedText.trim() ? "内容を確認" : "貼り付け"}
          </button>
        </details>
      </>}
      {error && <p className="cashMinus" role="alert">{error}</p>}
      <div className="hint">ファイルの内容はこのブラウザで処理します。金額を含むデータを他の人と共有しないでください。</div>
    </div>
  </Dialog> : mode === "day" ? <Dialog title={dateLabel(date)} close={close}>{dayContent}</Dialog>
  : mode === "add" && canAdd ? <Dialog title={dateLabel(date) + "の入出金を追加"} close={close}>
    <form className="settings flow cashForm" autoComplete="off" onSubmit={e => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const type = String(form.get("type"));
      const amount = Number(form.get("amount"));
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > LIMIT || !Object.hasOwn(EXTRA_TYPES, type)) {
        setError("金額は1円以上の整数で入力してください。"); return;
      }
      const entry = { date, name: String(form.get("name")).trim(), type, amount };
      commit(normalize({ ...state, extras: [...state.extras, entry] }), false);
    }}>
      <label>種類<select name="type" defaultValue="expense">
        {Object.entries(EXTRA_TYPES).map(([v, item]) => <option value={v} key={v}>{item.label}</option>)}
      </select></label>
      <label>内容<input name="name" maxLength={80} placeholder="例　家電の購入" /></label>
      <label>金額（円）<input type="number" name="amount" inputMode="numeric" min="1" max={LIMIT} step="1" required /></label>
      <small>「残高管理」の「臨時入出金」に保存します。</small>
      {error && <p className="cashMinus" role="alert">{error}</p>}
      <button className="primary" type="submit">追加する</button>
    </form>
  </Dialog> : null;
  const weekly = Date.parse(to) - Date.parse(from) === 6 * 86400000;
  let count = 0, net = 0;
  if (!hidden && result) {
    for (const [d, x] of result.days) {
      if (!weekly && d.slice(0,7) !== date.slice(0,7)) continue;
      count += x.items.length;
      net += x.net;
    }
  }
  const strip = <div className="cashStrip">
    <span className="cashLogo"><Wallet />入出金</span>
    {count > 0 && <span className="cashSummary">
      {weekly ? "週の収支" : Number(date.slice(5,7)) + "月の収支"} <strong className={moneyClass(net)}>{signed(net)}</strong>
    </span>}
    {problem ? <span role="alert" className="cashMinus">{problem}</span> : null}
    <div className="line">
      {state && (hidden || hasInputs(state)) &&
        <button className="cashToggle" onClick={reveal} aria-pressed={!hidden}
          aria-label={hidden ? "入出金と残高を表示" : "入出金と残高を隠す"}>
          {hidden ? <EyeOff /> : <Eye />}<span>{hidden ? "非表示" : "表示中"}</span></button>}
      <button className="cashEdit" onClick={manage}>残高管理<ChevronRight /></button>
    </div>
  </div>;
  function chip(d: string, agenda = false) {
    const x = day(d);
    if (!x?.items.length) return null;
    const label = x.items.length === 1 ? (x.transfers ? "振替" : x.items[0].name)
      : x.transfers === x.items.length ? "振替" + x.transfers + "件" : "入出金" + x.items.length + "件";
    const amount = x.transfers === x.items.length
      ? (x.items.length === 1 ? yen(x.items[0].transferred) : "") : signed(x.net);
    return <button className={"cashChip " + moneyClass(x.net) + (agenda ? " inAgenda" : "")}
      title={label + " " + amount} aria-label={dateLabel(d) + "の入出金 " + label + " " + amount}
      onDoubleClick={e => e.stopPropagation()} onClick={e => {
        e.stopPropagation(); jump(d); open("day");
      }}><Wallet /><span>{label}</span><strong>{amount}</strong></button>;
  }
  return { count, detail: state && !hidden ? dayContent : null, strip, chip, dialog, day,
    active: Boolean(mode), openManage: manage, openImport: () => open("import") };
}
