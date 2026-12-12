import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(name, dates) {
  const source = readFileSync(new URL("../planner/" + name + ".ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 },
  });
  const result = {};
  new Function("require", "exports", outputText)(path => {
    assert.equal(path, "./dates");
    return dates;
  }, result);
  return result;
}

const dates = load("dates");
const {inspectSchedule, getEntries} = load("storage", dates);
const item = {...dates.makeEntry("2028-02-29"), title:"決算を確認", note:"控え", links:["https://example.com/"]};
const file = (entries, images = {}) => new Blob([JSON.stringify({
  format:"market-note-schedule", version:1, entries, images,
})]);

test("preview is local, non-mutating, and accepts events, daily notes and empty files", async () => {
  const memo = {...dates.makeEntry("2028-02-29", true), note:"確認した"};
  assert.equal((await inspectSchedule(file([item, memo]))).count, 2);
  assert.equal((await inspectSchedule(file([]))).count, 0);
  if (typeof indexedDB === "undefined") await assert.rejects(getEntries(), /保存設定/);
});

test("invalid backups cannot turn URLs, dates, duplicate IDs or invalid photos into entries", async () => {
  for (const patch of [
    {kind:"holiday"}, {kind:"google"}, {id:"__proto__"}, {start:"2028-02-30T09:00"},
    {allDay:true}, {end:item.start}, {links:["javascript:alert(1)"]},
    {links:["https://user:password@example.org/"]}, {note:"x".repeat(8001)},
  ]) {
    await assert.rejects(inspectSchedule(file([{...item,...patch}])), /読み込めません/);
  }
  const id = crypto.randomUUID();
  const pics = [{...item,photos:[{id,caption:"添付"}]}];
  await assert.rejects(inspectSchedule(file(pics, {[id]:"data:image/png;base64,AA=="})));
  await assert.rejects(inspectSchedule(file(pics, {[id]:"https://example.org/test.png"})));
  await assert.rejects(inspectSchedule(file(pics, {[id]:"data:image/svg+xml;base64,AA=="})));
  await assert.rejects(inspectSchedule(file([item,item])));
  await assert.rejects(inspectSchedule(file([dates.makeEntry("2028-02-29", true)])));
  await assert.rejects(inspectSchedule(new Blob(["{}"])));
});

test("optional Google link contains only title and times, never notes or links", () => {
  const url = new URL(dates.createLink(item));
  assert.equal(url.origin, "https://calendar.google.com");
  assert.equal(url.searchParams.get("text"), item.title);
  assert.equal(url.searchParams.get("dates"), "20280229T000000Z/20280229T010000Z");
  assert.deepEqual([...url.searchParams.keys()], ["action","text","dates","stz","etz"]);
  const evening = {...item, start:"2028-02-29T23:00", end:"2028-03-01T00:00"};
  assert.equal(dates.onDay(evening, "2028-03-01"), false);
  assert.equal(dates.onDay(evening, "2028-02-29"), true);
});
