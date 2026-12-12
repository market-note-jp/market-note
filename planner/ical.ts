import { isDay, isMoment, offset, tokyo, type Entry } from "./dates";

const bytes = new TextEncoder();
const invalid = () => new Error("iCalendar形式のファイルを確認してください。");
const uuid = "[\\da-f]{8}-[\\da-f]{4}-[\\da-f]{4}-[\\da-f]{4}-[\\da-f]{12}";
const localId = new RegExp("^e_" + uuid + "$", "i");
const ownUID = new RegExp("^(e_" + uuid + ")@market-note-jp\\.github\\.io$", "i");

// Hash opaque source IDs to avoid keeping calendar addresses in storage.
async function eventId(uid: string) {
  const existing = uid.match(ownUID);
  if (existing) return existing[1];
  const digest = await crypto.subtle.digest("SHA-256", bytes.encode("market-note/ics/" + uid));
  const data = new Uint8Array(digest, 0, 16);
  data[6] = (data[6] & 15) | 128;
  data[8] = (data[8] & 63) | 128;
  const h = Array.from(data, v => v.toString(16).padStart(2, "0")).join("");
  return ["e_" + h.slice(0,8), h.slice(8,12), h.slice(12,16), h.slice(16,20), h.slice(20)].join("-");
}

type Zones = Map<string, Intl.DateTimeFormat>;
function localTime(value: string, zone: string, zones: Zones) {
  if (!zone) return value;
  if (!/^[a-zA-Z][\w./+-]{0,79}$/.test(zone)) throw invalid();
  let formatter = zones.get(zone);
  if (!formatter) {
    if (zones.size >= 64) throw invalid();
    formatter = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    zones.set(zone, formatter);
  }
  const asWallTime = (instant: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(p => [p.type,p.value]));
    return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);
  };
  // Test the offsets on both sides of a clock change, skipping gaps and ambiguous times.
  const wall = Date.parse(value + ":00Z");
  const candidates = new Set<number>();
  for (const sample of [wall - 86400000, wall + 86400000]) {
    const instant = wall - (asWallTime(sample) - sample);
    if (instant % 60000 === 0 && asWallTime(instant) === wall) candidates.add(instant);
  }
  if (candidates.size !== 1) throw invalid();
  return tokyo([...candidates][0]);
}

type Field = { value: string; params: string[] };
function stamp({value, params}: Field, zones: Zones) {
  let zone = "", type = "";
  for (const p of params) {
    const match = /^([^=]+)=(?:"([^"]+)"|([^"]+))$/.exec(p);
    if (!match) throw invalid();
    const v = match[2] ?? match[3];
    if (/^TZID$/i.test(match[1]) && !zone) zone = v;
    else if (/^VALUE$/i.test(match[1]) && !type) type = v.toUpperCase();
    else throw invalid();
  }
  const bits = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)00(Z)?)?$/.exec(value);
  if (!bits) throw invalid();
  const [, y, m, d, hour, minute, utc] = bits;
  const date = y + "-" + m + "-" + d;
  if (!isDay(date)) throw invalid();
  if (!hour) {
    if (zone || (type && type !== "DATE")) throw invalid();
    return {allDay:true, value:date + "T00:00"};
  }
  const time = date + "T" + hour + ":" + minute;
  if (!isMoment(time) || (type && type !== "DATE-TIME") || (utc && zone)) throw invalid();
  return {allDay:false, value:utc ? tokyo(Date.parse(time + ":00Z")) : localTime(time, zone, zones)};
}

type RecordFields = Map<string,Field>;
function asEvent(fields: RecordFields, zones: Zones): Omit<Entry, "id"> {
  const from = fields.get("DTSTART"), to = fields.get("DTEND"), summary = fields.get("SUMMARY");
  if (!from || !summary || fields.has("SKIP") || fields.get("STATUS")?.value.toUpperCase() === "CANCELLED" ||
    summary.params.some(p => /^(ENCODING|CHARSET|VALUE)=/i.test(p) && !/^(CHARSET=UTF-8|VALUE=TEXT)$/i.test(p))) throw invalid();
  const title = summary.value.replace(/\\([nN,;\\])/g, (_, c) => /[nN]/.test(c) ? " " : c).trim();
  if (!title || title.length > 240 || /\p{Cc}/u.test(title)) throw invalid();
  const {allDay, value:start} = stamp(from,zones);
  // DTSTART of type DATE without DTEND denotes a single day in RFC 5545.
  const until = to ? stamp(to,zones) : {allDay:true, value:offset(start,1)+"T00:00"};
  const end = until.value;
  if (until.allDay !== allDay || !isMoment(start) || !isMoment(end) || end <= start ||
      end > "2199-12-31T00:00") throw invalid();
  return {kind:"event",title,start,end,allDay,busy:fields.get("TRANSP")?.value.toUpperCase() !== "TRANSPARENT",
    version:1, color:0, note:"", links:[], photos:[]};
}

export async function readCalendar(text: string): Promise<{entries: Entry[]; skipped:number}> {
  const cap = 5 * 1024 * 1024;
  if (text.includes("\ufffd")) throw Error("UTF-8形式で保存したファイルを選んでください。");
  if (text.length > cap || bytes.encode(text).length > cap) throw Error("5MB以内のファイルを選んでください。");
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").trim().split("\n", 250001);
  if (lines.length > 250000 || lines[0].toUpperCase() !== "BEGIN:VCALENDAR" || lines.at(-1)?.toUpperCase() !== "END:VCALENDAR") throw invalid();
  const stack: string[] = [], records: RecordFields[] = [];
  const used = new Set<string>(), repeated = new Set<string>();
  let cancel = false;
  for (const line of lines) {
    if (!line) continue;
    const sep = line.indexOf(":");
    if (sep < 1) throw invalid();
    const value = line.slice(sep+1);
    // Keep oversized discarded parameters and embedded data out of the parser.
    if (sep > 8192) throw invalid();
    const [raw,...params] = line.slice(0,sep).split(";");
    const name = raw.toUpperCase(), scope = stack.at(-1);
    if (name === "BEGIN") {
      const component = value.toUpperCase();
      if (stack.length >= 16 || (!scope && component !== "VCALENDAR") ||
         (component === "VCALENDAR" && scope)) throw invalid();
      if (component === "VEVENT") {
        if (scope !== "VCALENDAR") throw invalid();
        if (records.length >= 2000) throw Error("予定は一度に2,000件まで読み込めます。");
        records.push(new Map());
      }
      stack.push(component);
    } else if (name === "END") {
      if (stack.pop() !== value.toUpperCase()) throw invalid();
    } else if (scope === "VCALENDAR" && name === "METHOD" && value.toUpperCase() === "CANCEL") {
      cancel = true;
    } else if (scope === "VEVENT") {
      const fields = records[records.length-1];
      if (/^(RRULE|RDATE|EXRULE|EXDATE|RECURRENCE-ID|DURATION)$/.test(name)) {
        fields.set("SKIP",{value,params});
      } else if (/^(UID|SUMMARY|DTSTART|DTEND|STATUS|TRANSP)$/.test(name)) {
        if (fields.has(name)) fields.set("SKIP",{value,params});
        if (name === "UID") {
          if (used.has(value)) repeated.add(value);
          used.add(value);
        }
        fields.set(name,{value,params});
      }
    }
  }
  if (stack.length) throw invalid();
  const zones: Zones = new Map(), entries: Entry[] = [];
  for (const record of records) {
    const uid = record.get("UID")?.value;
    if (cancel || !uid?.trim() || uid.length > 2048 || repeated.has(uid)) continue;
    let entry;
    try { entry = asEvent(record,zones); } catch { continue; }
    entries.push({...entry,id:await eventId(uid)});
  }
  return {entries, skipped:records.length-entries.length};
}

// Fold at 75 octets without splitting a Unicode code point.
function fold(line: string) {
  let width = 0, result = "";
  for (const ch of line) {
    const size = bytes.encode(ch).length;
    if (width + size > 75) {
      result += "\r\n ";
      width = 1;
    }
    result += ch;
    width += size;
  }
  return result;
}
const compact = (iso: string) => iso.slice(0,19).replace(/[-:]/g,"") + "Z";
export function writeCalendar(entries: Entry[]): string {
  const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Market Note//My Calendar//JA","CALSCALE:GREGORIAN"];
  const now = compact(new Date().toISOString());
  for (const event of entries) {
    if (event.kind !== "event") continue;
    if (!isMoment(event.start) || !isMoment(event.end) || event.end <= event.start) throw invalid();
    const id = localId.test(event.id) ? event.id : "e_" + crypto.randomUUID();
    const encode = (time:string) => event.allDay ? ";VALUE=DATE:" + time.slice(0,10).replaceAll("-","") :
      ":" + compact(new Date(time + ":00+09:00").toISOString());
    const title = event.title.replace(/([\\;,])/g,"\\$1").replace(/\r\n?|\n/g,"\\n");
    lines.push("BEGIN:VEVENT","UID:" + id + "@market-note-jp.github.io","DTSTAMP:" + now,
      "DTSTART" + encode(event.start),"DTEND" + encode(event.end),"SUMMARY:" + title,"END:VEVENT");
  }
  return lines.map(fold).join("\r\n") + "\r\nEND:VCALENDAR\r\n";
}
