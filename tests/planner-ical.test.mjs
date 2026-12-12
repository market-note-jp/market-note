import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";

const {outputFiles} = await build({
  entryPoints:["planner/ical.ts"], bundle:true, format:"esm", write:false,
});
const {readCalendar,writeCalendar} = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const calendar = (...events) => ["BEGIN:VCALENDAR","VERSION:2.0",...events,"END:VCALENDAR",""].join("\r\n");
const event = (uid,start,end,extra="") => ["BEGIN:VEVENT","UID:"+uid,"SUMMARY:予定", "DTSTART"+start,
  end && "DTEND"+end,extra,"END:VEVENT"].filter(Boolean).join("\r\n");

test("ICS imports UTC, floating JST, timezone-specific, folded, and all-day dates",async()=>{
  const file = calendar(
    event("a",":20261212T150000Z",":20261212T160000Z"),
    event("b",":20261212T091500",":20261212T102000"),
    event("c",";TZID=America/New_York:20260707T090000",';TZID="America/New_York":20260707T100000'),
    event("d",";TZID=America/New_York:20261207T090000",";TZID=America/New_York:20261207T100000"),
    event("e",";VALUE=DATE:20261212",";VALUE=DATE:20261214","BEGIN:VALARM\nSUMMARY:ignore\nEND:VALARM"),
    event("f",";VALUE=DATE:20240229","").replace("予定","仕入れ\\,\r\n 見積もり\\;担当A"),
  );
  const {entries,skipped} = await readCalendar(file);
  assert.equal(skipped,0);
  assert.deepEqual(entries.map(e=>e.start),[
    "2026-12-13T00:00","2026-12-12T09:15","2026-07-07T22:00","2026-12-07T23:00","2026-12-12T00:00","2024-02-29T00:00",
  ]);
  assert.equal(entries[4].allDay,true);
  assert.equal(entries[4].end,"2026-12-14T00:00");
  assert.equal(entries[5].title,"仕入れ,見積もり;担当A");
  assert.equal(entries[5].end,"2024-03-01T00:00");
  assert.deepEqual((await readCalendar(file)).entries, entries);
});

test("ICS skips unsupported, duplicate, incomplete, cancelled and invalid events",async()=>{
  const normal = (uid,extra) => event(uid,":20261212T090000",":20261212T100000",extra);
  const file = calendar(
    normal("a","RRULE:FREQ=DAILY"),normal("b","RECURRENCE-ID:20261212T090000"),
    normal("c","STATUS:CANCELLED"), normal("d"),normal("d"),normal(""),
    event("f",":20261212T090000",""), event("g",":20261212T090000",":20261212T090000"),
    event("h",";VALUE=DATE:20260229",""),
    event("i",";TZID=America/New_York:20260308T023000",";TZID=America/New_York:20260308T040000"),
    event("j",";TZID=America/New_York:20261101T013000",";TZID=America/New_York:20261101T040000"),
    event("k",";TZID=Not/AZone:20261101T013000",";TZID=Not/AZone:20261101T040000"),
    normal("l"),
  );
  assert.equal((await readCalendar(file)).skipped,12);
  assert.equal((await readCalendar(calendar("METHOD:CANCEL",normal("a")))).skipped,1);
  await assert.rejects(readCalendar("no calendar"));
  await assert.rejects(readCalendar(calendar(normal("a")).replace("END:VEVENT","END:VTIMEZONE")));
  await assert.rejects(readCalendar("a".repeat(5242881)));
  await assert.rejects(readCalendar(calendar(...Array(2001).fill(normal("a")))));
});

test("ICS export omits notes, links, attachments and non-events, retaining IDs and escaped titles",async()=>{
  const {entries} = await readCalendar(calendar(
    event("a",":20261212T150000Z",":20261212T160000Z"),
    event("b",";VALUE=DATE:20261212",""),
  ));
  entries[0].title = "日本語の件名".repeat(12) + "\\,;";
  const file = writeCalendar([...entries.map(e=>({...e,note:"secret",links:["https://secret.test/"],photos:[{id:"secret"}]})),
    {...entries[0],kind:"memo",title:"secret"},{...entries[0],kind:"holiday",title:"secret"}]);
  assert.doesNotMatch(file,/secret/);
  assert.ok(file.split("\r\n").every(line => Buffer.byteLength(line)<=75));
  assert.deepEqual((await readCalendar(file)).entries,entries);
  assert.doesNotMatch(writeCalendar([{...entries[1],title:"企画\r\nATTACH:malformed"}]),/\r\nATTACH:/);
});
