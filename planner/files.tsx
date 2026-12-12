import { useState, useRef } from "react";
import { Download, Upload, ShieldCheck, Wallet } from "lucide-react";
import { exportSchedule, inspectSchedule } from "./storage";
import { readCalendar, writeCalendar } from "./ical";
import { today, type Entry } from "./dates";

function saveFile(blob: Blob, extension: string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = "market-note-calendar-" + today() + "." + extension;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}

type Review = Awaited<ReturnType<typeof inspectSchedule>> & {skipped: number};
export function Files({entries,refresh,balance}:{entries:Entry[];refresh:()=>void;balance:()=>void}) {
  const [review,setReview]=useState<Review|null>(null);
  const [message,report]=useState("");
  const [busy,wait]=useState(false);
  const file=useRef<HTMLInputElement>(null);
  async function run(action:()=>Promise<void>){
    wait(true);report("");
    try {await action();}
    catch (error) {report(error instanceof Error ? error.message : "ファイルを確認してください。");}
    finally { wait(false); }
  }
  async function read(f: File) {
    setReview(null);
    let skipped=0;
    if (/\.ics$/i.test(f.name) || f.type === "text/calendar") {
      if(f.size>5*1024*1024) throw Error("カレンダーは5MB以内のICSファイルを選んでください。");
      const calendar=await readCalendar(await f.text());
      skipped=calendar.skipped;
      if(!calendar.entries.length) throw Error("取り込める予定がありません。対象外 "+skipped+"件");
      f=new File([JSON.stringify({format:"market-note-schedule",version:1,entries:calendar.entries,images:{}})],"calendar.json",{type:"application/json"});
    }
    setReview({...await inspectSchedule(f),skipped});
  }
  return <div className="flow settings fileActions">
    <div className="hint">
      <h3 className="line"><ShieldCheck size={19}/>このブラウザに保存</h3>
      予定や残高はほかの端末と同期されません。同じブラウザを使う人は閲覧できます。サイトデータの消去や端末の変更に備えて、予定と残高を別々に保存してください。
    </div>
    <h3>予定とメモ　{entries.length}件</h3>
    <div className="fileRows">
      <button disabled={busy||!entries.length} className="outline" onClick={()=>run(async()=>saveFile(await exportSchedule(),"json"))}><Download/>バックアップ保存</button>
      <button disabled={busy||!entries.some(e=>e.kind==="event")} className="outline" onClick={()=>run(async()=>saveFile(new Blob([writeCalendar(entries)],{type:"text/calendar;charset=UTF-8"}),"ics"))}><Download/>ICS保存</button>
    </div>
    <small>JSONには画像やリンクも含まれます。ICSは予定名と日時だけです。ファイルは本人が管理してください。</small>
    <input type="file" hidden ref={file} accept=".json,.ics,application/json,text/calendar" onChange={e=>{
      const f=e.target.files?.[0];e.target.value="";if(f)run(()=>read(f));
    }}/>
    <button disabled={busy} className="outline" onClick={()=>file.current?.click()}><Upload/>予定を読み込む（JSON・ICS）</button>
    {review && <div className="flow hint">
      <b>読み込み候補 {review.count}件{review.skipped>0 && " ・ 対象外 "+review.skipped+"件"}</b>
      同じIDの予定と、すでにメモがある日のメモは上書きしません。
      <div className="line wrap"><button disabled={busy} className="outline" onClick={()=>setReview(null)}>キャンセル</button>
      <button disabled={busy||!review.count} className="primary" onClick={()=>run(async()=>{
        const count=await review.restore();setReview(null);refresh();report(count+"件を追加しました。");
      })}>追加する</button></div>
    </div>}
    <p role="status" hidden={!busy&&!message}>{busy?"処理中…":message}</p>
    <details><summary>Googleカレンダーなどから取り込む</summary>
      <p>書き出したICSファイルを選んでください。自動同期は行いません。時刻は日本時間で表示し、時差の指定がなければ日本時間として扱います。5MB・2,000件まで。繰り返しやキャンセル、未対応の予定は除きます。</p>
    </details>
    <h3>入出金と残高</h3>
    <button className="outline" onClick={balance}><Wallet/>残高管理を開く</button>
    <small>「データ」タブでバックアップの保存・読み込みができます。</small>
  </div>;
}
