import { isMoment, offset, parseURL, type Entry } from "./dates";

const database = "market-note.planner.v1";
const storeName = "schedule";
const format = "market-note-schedule";
const maxPhoto = 6 * 1024 * 1024;
const urls = new Map<string, string>();
function openChannel() {
  try {
    return typeof window !== "undefined" && "BroadcastChannel" in window
      ? new BroadcastChannel(database) : null;
  } catch { return null; }
}
const channel = openChannel();
if (channel) channel.onmessage = () => window.dispatchEvent(new Event("planner-change"));

// Store a record and its photographs together. Replacing or removing a record
// releases deleted images in the same transaction, including on a quota error.
type Row = { entry: Entry; images: Record<string, Blob> };
type Attachment = { id: string; blob: Blob };
const invalid = () => new Error("予定・添付画像のデータを確認してください。");
const unavailable = () => new Error("このブラウザの保存設定と空き容量を確認してください。");

function check(value: unknown): asserts value {
  if (!value) throw invalid();
}
function clean(value: unknown): Entry {
  const e = value as Entry;
  check(e && (e.kind === "event" || e.kind === "memo") && typeof e.id === "string");
  const {id, kind, start, end, note, title, color, busy, allDay, links, photos, version} = e;
  check(typeof title === "string" && title.trim() && title.length <= 240);
  check(isMoment(start) && isMoment(end) && start < end && end <= "2199-12-31T00:00");
  check(typeof allDay === "boolean" && typeof busy === "boolean");
  check(!allDay || (start.endsWith("T00:00") && end.endsWith("T00:00")));
  check(Number.isInteger(color) && color >= 0 && color < 6);
  check(Number.isSafeInteger(version) && version >= 0 && version < Number.MAX_SAFE_INTEGER);
  check(typeof note === "string" && note.length <= 8000);
  check(Array.isArray(links) && links.length <= 12 &&
    links.every(link => typeof link === "string" && link.length <= 2048 && parseURL(link)));
  check(Array.isArray(photos) && photos.length <= 8 &&
    photos.every(p => p && typeof p.id === "string" && /^[a-f0-9-]{36}$/.test(p.id) &&
      typeof p.caption === "string" && p.caption.length <= 400));
  if (kind === "memo") {
    check(id === "m_" + start.slice(0,10) && !busy && allDay && end === offset(start,1) + "T00:00");
    check(note.trim() || links.length || photos.length);
  } else {
    check(/^e_[a-zA-Z0-9_-]{3,120}$/.test(id));
  }
  return {id, kind, start, end, note, title: title.trim(), color, busy, allDay, version,
    links: [...new Set(links)], photos: photos.map(({id, caption}) => ({id, caption}))};
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(database, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(storeName, {keyPath:"entry.id"});
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(unavailable());
  });
}

// Read, compare versions, and mutate in one transaction. Resolve only after
// the transaction completes, not after an individual write request succeeds.
async function transact<T>(
  write: boolean,
  key: string | null,
  apply: (rows: Row[], store: IDBObjectStore) => T,
): Promise<T> {
  const db = await open().catch(() => {throw unavailable();});
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, write ? "readwrite" : "readonly");
      const store = tx.objectStore(storeName);
      const read = store.getAll(key ?? undefined);
      let result: T;
      let failure: unknown;
      read.onsuccess = () => {
        try { result = apply(read.result, store); }
        catch (error) {failure = error; tx.abort();}
      };
      tx.onabort = () => reject(failure || unavailable());
      tx.oncomplete = () => {
        resolve(result);
        if (write) channel?.postMessage("changed");
      };
    });
  } finally { db.close(); }
}

export const photoURL = (id: string) => urls.get(id) ?? "";
export async function getEntries(): Promise<Entry[]> {
  const rows = await transact(false, null, rows => rows);
  const ids = new Set<string>();
  for (const {images} of rows) {
    for (const [id, blob] of Object.entries(images)) {
      ids.add(id);
      if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob));
    }
  }
  for (const [id, url] of urls) if (!ids.has(id)) {
    urls.delete(id);
    URL.revokeObjectURL(url);
  }
  return rows.map(row => row.entry).sort((a,b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

function current(row: Row | undefined, entry: Entry) {
  if (entry.version !== (row?.entry.version ?? 0) || row?.entry.updated !== entry.updated)
    throw new Error("別の画面で変更されました。閉じてから開き直してください。");
}

function checkPhoto(blob: Blob, bytes: Uint8Array) {
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  const type = head.startsWith("\xff\xd8\xff") ? "image/jpeg"
    : head.startsWith("\x89PNG\r\n\x1a\n") ? "image/png"
    : head.startsWith("RIFF") && head.endsWith("WEBP") ? "image/webp" : "";
  if (!type || type !== blob.type || blob.size > maxPhoto)
    throw new Error("1枚6MBまでのJPEG・PNG・WebPを選んでください。");
}

export async function saveEntry(input: Entry, pending: Attachment[] = []) {
  const entry = clean(input);
  for (const {id, blob} of pending) {
    if (entry.photos.some(photo => photo.id === id))
      checkPhoto(blob, new Uint8Array(await blob.slice(0,12).arrayBuffer()));
  }
  await transact(true, entry.id, ([row], store) => {
    current(row, input);
    const images: Record<string, Blob> = {};
    for (const {id} of entry.photos) {
      const blob = row?.images[id] ?? pending.find(file => file.id === id)?.blob;
      check(blob);
      // Remove file names and other File metadata from the stored object.
      images[id] = blob.slice(0, blob.size, blob.type);
    }
    store.put({entry: {...entry, updated:new Date().toISOString(), version:entry.version + 1}, images});
  });
}

export async function deleteEntry(entry: Entry) {
  await transact(true, entry.id, ([row], store) => {
    current(row, entry);
    store.delete(entry.id);
  });
}

function asDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(invalid());
    reader.readAsDataURL(blob);
  });
}

export async function exportSchedule(): Promise<Blob> {
  const rows = await transact(false, null, rows => rows);
  const images: Record<string,string> = {};
  for (const row of rows) {
    for (const [id, image] of Object.entries(row.images)) images[id] = await asDataURL(image);
  }
  return new Blob([JSON.stringify({format, version:1, entries:rows.map(row => row.entry), images})],
    {type:"application/json"});
}

function decodeImage(data: unknown) {
  check(typeof data === "string" && data.length <= maxPhoto * 4 / 3 + 30);
  const header = /^data:(image\/(?:jpeg|png|webp));base64,/.exec(data);
  check(header);
  const bytes = Uint8Array.from(atob(data.slice(header[0].length)), c => c.charCodeAt(0));
  const blob = new Blob([bytes], {type:header[1]});
  checkPhoto(blob, bytes);
  return blob;
}

export async function inspectSchedule(file: File): Promise<{count:number;restore:()=>Promise<number>}> {
  let rows: Row[];
  try {
    const data = JSON.parse(await file.text());
    check(data?.format === format && data.version === 1 && Array.isArray(data.entries) &&
      data.images && typeof data.images === "object" && !Array.isArray(data.images));
    const ids = new Set<string>();
    const seenPhotos = new Set<string>();
    rows = data.entries.map((raw: unknown) => {
      const entry = clean(raw);
      check(!ids.has(entry.id));
      ids.add(entry.id);
      const images: Record<string,Blob> = {};
      // Never let a restored image point to another entry's old attachment.
      for (const photo of entry.photos) {
        check(!seenPhotos.has(photo.id));
        seenPhotos.add(photo.id);
        const blob = decodeImage(data.images[photo.id]);
        photo.id = crypto.randomUUID();
        images[photo.id] = blob;
      }
      return {entry:{...entry, version:1, updated:new Date().toISOString()}, images};
    });
  } catch {
    throw new Error("予定のバックアップを読み込めません。ファイルの形式と内容を確認してください。");
  }
  return {
    count: rows.length,
    restore: () => transact(true, null, (existing, store) => {
      const ids = new Set(existing.map(row => row.entry.id));
      let count = 0;
      for (const row of rows) {
        if (ids.has(row.entry.id)) continue;
        store.add(row);
        count++;
      }
      return count;
    }),
  };
}
