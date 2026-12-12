"use client";
import { useEffect, useState, useRef, type ReactNode, type ClipboardEvent } from "react";
import {
  Check,
  Clock,
  ExternalLink,
  ImagePlus,
  Link2,
  LoaderCircle,
  HardDrive,
  CalendarCheck,
  Plus,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import {
  createLink,
  dateLabel,
  isDay,
  lastDay,
  offset,
  parseURL,
  type Entry,
} from "./dates";
import { GoogleIcon } from "./art";
import { saveEntry, deleteEntry, photoURL as savedPhoto } from "./storage";

export const palette = ["ブルー", "グリーン", "パープル", "ピンク", "オレンジ", "グレー"];
export function Dialog({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialogShell">
        <div className="dialogTitle">
          <h2>{title}</h2>
          <button type="button" className="icon" aria-label="閉じる" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Lightbox({ src, caption, close }: { src: string; caption: string; close: () => void }) {
  return (
    <Dialog title={caption || "添付画像"} close={close} wide>
      <div className="lightbox">
        <img alt={caption || "添付画像"} src={src} />
      </div>
    </Dialog>
  );
}
type Mode = "title" | "note" | "photo" | "link";
export type Edit = { entry: Entry; focus: Mode };
type Pending = { id: string; url: string; blob: Blob };
export function Editor({
  edit,
  close,
  done,
}: {
  edit: Edit;
  close: () => void;
  done: (msg: string, d?: string) => void;
}) {
  const initial = edit.entry;
  const [e, set] = useState(initial),
    [link, setLink] = useState(""),
    [linksVisible, showLinks] = useState(edit.focus === "link"),
    [error, setError] = useState(""),
    [saving, wait] = useState(false),
    [confirmDelete, remove] = useState(false),
    [discard, ask] = useState(false),
    [zoom, inspect] = useState(""),
    [pending, hold] = useState<Pending[]>([]);
  const allURLs = useRef<string[]>([]),
    file = useRef<HTMLInputElement>(null),
    input = useRef<HTMLInputElement>(null),
    area = useRef<HTMLTextAreaElement>(null),
    titleInput = useRef<HTMLInputElement>(null);
  const memo = e.kind === "memo",
    existing = e.version > 0;
  const modify = (part: Partial<Entry>) => {
    set((old) => ({ ...old, ...part }));
    setError("");
    remove(false);
    ask(false);
  };
  const dirty = !!link.trim() || JSON.stringify(initial) !== JSON.stringify(e);
  const hide = () => {
    if (!saving) {
      if (dirty) ask(true);
      else close();
    }
  };
  useEffect(() => {
    const urls = allURLs.current;
    const t = setTimeout(() => {
      if (edit.focus === "link") input.current?.focus();
      else if (edit.focus === "photo") file.current?.click();
      else if (edit.focus === "note") area.current?.focus();
      else titleInput.current?.focus();
    }, 60);
    return () => {
      clearTimeout(t);
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [edit.focus]);
  useEffect(() => {
    if (!dirty) return;
    function block(ev: BeforeUnloadEvent) {
      ev.preventDefault();
      ev.returnValue = "";
    }
    window.addEventListener("beforeunload", block);
    return () => window.removeEventListener("beforeunload", block);
  }, [dirty]);
  const photoURL = (id: string) => pending.find((p) => p.id === id)?.url || savedPhoto(id);
  function addFiles(files: File[]) {
    if (!files.length) return;
    if (files.length + e.photos.length > 8) {
      setError("画像は8枚まで追加できます");
      return;
    }
    if (files.some((f) => !["image/png", "image/jpeg", "image/webp"].includes(f.type) || f.size > 6291456)) {
      setError("1枚6MBまでのJPEG・PNG・WebPを選んでください");
      return;
    }
    const items = files.map((blob) => ({ blob, id: crypto.randomUUID(), url: URL.createObjectURL(blob) }));
    allURLs.current.push(...items.map((p) => p.url));
    hold([...pending, ...items]);
    modify({ photos: [...e.photos, ...items.map((p) => ({ id: p.id, caption: "" }))] });
  }
  function paste(ev: ClipboardEvent) {
    if (ev.clipboardData.files.length) {
      ev.preventDefault();
      addFiles([...ev.clipboardData.files]);
    }
  }
  function commitLink() {
    if (!link.trim()) return e.links;
    let text = link.trim();
    if (/^www\./i.test(text)) text = "https://" + text;
    const u = parseURL(text);
    if (!u || u.href.length > 2048 || e.links.length >= 12) {
      setError("http または https から始まるURLを入力してください（最大12件）");
      input.current?.focus();
      return null;
    }
    const list = [...new Set([...e.links, u.href])];
    modify({ links: list });
    setLink("");
    return list;
  }
  const first = e.start.slice(0, 10),
    until = e.end.slice(0, 10);
  const dateEnd = e.allDay ? lastDay(e) : until;
  function changeDay(v: string) {
    if (!isDay(v) || v > "2199-12-30") return;
    const diff = Math.round((Date.parse(until) - Date.parse(first)) / 86400000);
    modify({
      start: v + e.start.slice(10),
      end: offset(v, Math.max(e.allDay ? 1 : 0, diff)) + e.end.slice(10),
    });
  }
  function toggle() {
    const day = lastDay(e) < first ? first : lastDay(e);
    modify(
      e.allDay
        ? { allDay: false, start: first + "T09:00", end: day + "T10:00" }
        : { allDay: true, start: first + "T00:00", end: offset(day, 1) + "T00:00" },
    );
  }
  async function save() {
    if (saving) return;
    if (!memo && !e.title.trim()) return setError("予定のタイトルを入力してください");
    if (e.end > "2199-12-31T00:00") return setError("予定は2199年12月30日までに設定してください。");
    if (e.end <= e.start || !first || !until) return setError("終了は開始より後に設定してください");
    const links = commitLink();
    if (!links) return;
    if (memo && !e.note.trim() && !e.photos.length && !links.length)
      return setError("メモ・写真・リンクのいずれかを追加してください");
    wait(true);
    setError("");
    try {
      await saveEntry({ ...e, title: e.title.trim(), links }, pending);
      done(memo ? "記録を保存しました" : existing ? "予定を更新しました" : "予定を追加しました", first);
    } catch (ex) {
      setError((ex as Error).message);
      wait(false);
    }
  }
  async function del() {
    if (!confirmDelete) {
      remove(true);
      return;
    }
    wait(true);
    try {
      await deleteEntry(initial);
      done(memo ? "記録を削除しました" : "予定を削除しました");
    } catch (ex) {
      setError((ex as Error).message);
      wait(false);
    }
  }
  return (
    <Dialog
      title={memo ? dateLabel(first) + " のメモ" : existing ? "予定を編集" : "予定を追加"}
      close={hide}
    >
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          save();
        }}
        onPaste={paste}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) {
            ev.preventDefault();
            save();
          }
        }}
      >
        <fieldset className="editBody flow" disabled={saving}>
          {!memo && (
            <>
              <input
                className="eventTitle"
                ref={titleInput}
                required
                value={e.title}
                maxLength={240}
                placeholder="予定のタイトル"
                aria-label="予定のタイトル"
                onChange={(v) => modify({ title: v.target.value })}
              />
              <div className="line split">
                <div className="line">
                  <Clock size={18} />
                  日時 <small>日本時間</small>
                </div>
                <label className="inline">
                  <input type="checkbox" checked={e.allDay} onChange={toggle} />
                  終日
                </label>
              </div>
              <div className="dateFields">
                <span>開始</span>
                <input
                  type="date"
                  required
                  aria-label="開始日"
                  min="1900-01-01"
                  max="2199-12-30"
                  value={first}
                  onChange={(v) => changeDay(v.target.value)}
                />
                {!e.allDay && (
                  <input
                    type="time"
                    aria-label="開始時間"
                    required
                    value={e.start.slice(11)}
                    onChange={(v) => {
                      const t = v.target.value;
                      if (t) {
                        const start = first + "T" + t;
                        modify({
                          start,
                          ...(start >= e.end
                            ? {
                                end: new Date(Date.parse(start + ":00Z") + 3600000)
                                  .toISOString()
                                  .slice(0, 16),
                              }
                            : {}),
                        });
                      }
                    }}
                  />
                )}
              </div>
              <div className="dateFields">
                <span>終了</span>
                <input
                  type="date"
                  required
                  aria-label="終了日"
                  min={first}
                  max={e.allDay ? "2199-12-30" : "2199-12-31"}
                  value={dateEnd}
                  onChange={(v) => {
                    if (isDay(v.target.value) && (!e.allDay || v.target.value <= "2199-12-30"))
                      modify({
                        end: (e.allDay ? offset(v.target.value, 1) : v.target.value) + e.end.slice(10),
                      });
                  }}
                />
                {!e.allDay && (
                  <input
                    type="time"
                    aria-label="終了時間"
                    required
                    value={e.end.slice(11)}
                    onChange={(v) => {
                      if (v.target.value) modify({ end: until + "T" + v.target.value });
                    }}
                  />
                )}
              </div>
              <label className="inline">
                <input type="checkbox" checked={e.busy} onChange={() => modify({ busy: !e.busy })} />
                <CalendarCheck size={16} />
                予定ありとして表示
              </label>
            </>
          )}
          {!memo && (
            <div className="swatches line">
              色{" "}
              {palette.map((name, i) => (
                <button
                  type="button"
                  key={i}
                  title={name}
                  aria-label={name}
                  aria-pressed={e.color === i}
                  className={"color tone" + i + (e.color === i ? " selected" : "")}
                  onClick={() => modify({ color: i })}
                >
                  {e.color === i && <Check size={16} />}
                </button>
              ))}
            </div>
          )}
          <div
            className="memoArea"
            onDragOver={(v) => v.preventDefault()}
            onDrop={(v) => {
              v.preventDefault();
              addFiles([...v.dataTransfer.files]);
            }}
          >
            <div className="line split">
              <label htmlFor="privateNote">自分用メモ</label>
              <small className="line">
                <HardDrive size={13} />
                このブラウザに保存
              </small>
            </div>
            <textarea
              id="privateNote"
              ref={area}
              value={e.note}
              maxLength={8000}
              rows={memo ? 5 : 3}
              onChange={(v) => modify({ note: v.target.value })}
              placeholder="残しておきたいこと、あとで見返したい理由など"
            />
            <div className="line wrap">
              <button className="softBtn" type="button" onClick={() => file.current?.click()}>
                <ImagePlus />
                写真・スクショ
              </button>
              <button
                className="softBtn"
                type="button"
                onClick={() => {
                  showLinks(true);
                  setTimeout(() => input.current?.focus(), 50);
                }}
              >
                <Link2 />
                リンク
              </button>
              <input
                ref={file}
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={(v) => {
                  addFiles([...(v.target.files || [])]);
                  v.target.value = "";
                }}
              />
            </div>
            {(edit.focus === "photo" || e.photos.length > 0) && (
              <small className="photoHint">画像は貼り付けもできます。1枚6MBまで、最大8枚。</small>
            )}
          </div>
          {linksVisible && (
            <div className="line">
              <input
                type="text"
                ref={input}
                inputMode="url"
                placeholder="https://"
                aria-label="URL"
                className="grow"
                value={link}
                onChange={(v) => setLink(v.target.value)}
                onKeyDown={(v) => {
                  if (v.key === "Enter") {
                    v.preventDefault();
                    commitLink();
                  }
                }}
              />
              <button type="button" className="outline" onClick={commitLink}>
                <Plus size={16} />
                追加
              </button>
            </div>
          )}
          {e.links.map((x) => (
            <div key={x} className="line">
              <a className="linkpill" href={x} target="_blank" rel="noreferrer">
                <ExternalLink size={16} />
                <span>{x}</span>
              </a>
              <button
                className="icon"
                type="button"
                aria-label="リンクを外す"
                onClick={() => modify({ links: e.links.filter((v) => v !== x) })}
              >
                <X />
              </button>
            </div>
          ))}
          {e.photos.map((p, i) => (
            <div key={p.id} className="line attachment">
              <button
                className="thumb"
                type="button"
                aria-label="画像を拡大"
                onClick={() => inspect(p.id)}
              >
                <img src={photoURL(p.id)} alt={p.caption || "添付画像"} />
                <ZoomIn />
              </button>
              <textarea
                aria-label="保存した理由"
                className="grow"
                placeholder="この画像を残した理由"
                maxLength={400}
                rows={2}
                value={p.caption}
                onChange={(v) =>
                  modify({
                    photos: e.photos.map((x, j) => (j === i ? { ...x, caption: v.target.value } : x)),
                  })
                }
              />
              <button
                className="icon"
                type="button"
                aria-label="写真を外す"
                onClick={() => modify({ photos: e.photos.filter((x) => p !== x) })}
              >
                <X />
              </button>
            </div>
          ))}
          {existing && !memo && (
            <button
              type="button"
              className="textlink"
              disabled={dirty}
              onClick={() => window.open(createLink(initial), "_blank", "noopener,noreferrer")}
            >
              <GoogleIcon size={18} />
              Googleにコピー（保存済みのタイトル・日時のみ）
              <ExternalLink size={15} />
            </button>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {discard ? (
          <div className="foot">
            <span>変更を破棄しますか？</span>
            <button type="button" className="outline" onClick={() => ask(false)}>
              戻る
            </button>
            <button type="button" className="danger" onClick={close}>
              破棄
            </button>
          </div>
        ) : confirmDelete ? (
          <div className="foot">
            <span>削除しますか？</span>
            <button className="outline" type="button" onClick={() => remove(false)}>
              戻る
            </button>
            <button type="button" disabled={saving} className="danger" onClick={del}>
              削除する
            </button>
          </div>
        ) : (
          <div className="foot">
            {existing && (
              <button
                className="icon delete"
                type="button"
                disabled={saving}
                title="削除"
                aria-label="削除"
                onClick={del}
              >
                <Trash2 />
              </button>
            )}
            <button className="outline" type="button" onClick={hide} disabled={saving}>
              キャンセル
            </button>
            <button className="primary" type="submit" disabled={saving}>
              {saving && <LoaderCircle className="spin" />}
              保存
            </button>
          </div>
        )}
      </form>
      {zoom && (
        <Lightbox
          close={() => inspect("")}
          src={photoURL(zoom)}
          caption={e.photos.find((p) => p.id === zoom)?.caption || ""}
        />
      )}
    </Dialog>
  );
}
