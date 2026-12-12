import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const result=await build({entryPoints:["planner/market.tsx"],write:false,bundle:true,format:"esm",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const {marketIndex,marketDraft,standard} = await import("data:text/javascript;base64,"+Buffer.from(result.outputFiles[0].contents).toString("base64"));

test("market dates stay in Japan time and copies do not mutate the public calendar",()=>{
  const index = marketIndex(standard);
  const items=index.get("2026-12-16");
  assert.ok(items.length>=4);
  assert.equal(items.filter(item=>item.time==="08:50").length>=2,true);
  const original=items.find(item=>item.time==="08:50");
  const copy=marketDraft(original);
  assert.equal(copy.start,"2026-12-16T08:50");
  assert.equal(copy.end,"2026-12-16T09:50");
  assert.equal(copy.links[0],original.sourceUrl);
  copy.title="取引統計を確認";
  assert.notEqual(original.title,copy.title);
  assert.equal(copy.version,0);
  const marketHoliday=marketDraft(index.get("2026-12-25").find(e=>e.category==="休場"));
  assert.equal(marketHoliday.allDay,true);
  assert.equal(marketHoliday.end,"2026-12-26T00:00");
  const filtered = [...marketIndex({region:"米国",category:"経済指標",important:true}).values()].flat();
  assert.ok(filtered.length && filtered.every(e=>e.region==="米国" && e.category==="経済指標" && e.importance==="高"));
});

test("the local document has no analytics or data transport and is reached by full-page navigation",()=>{
  const html=readFileSync("planner/index.html","utf8");
  assert.match(html,/connect-src 'none'/);
  assert.match(html,/form-action 'none'/);
  assert.match(html,/name="referrer" content="no-referrer"/);
  assert.doesNotMatch(html,/gtag|google-analytics|googletagmanager|https?:/);
  for (const name of ["calendar","cash","editor","files","finance","market","storage"]) {
    const source=readFileSync("planner/"+name+(name==="storage"?".ts":".tsx"),"utf8");
    assert.doesNotMatch(source,/\bfetch\s*\(|\bXMLHttpRequest\b|sendBeacon\s*\(|\/api\/|dangerouslySetInnerHTML/);
  }
  for (const name of ["app/calendar/page.tsx","app/upcoming-events.tsx"]) {
    assert.match(readFileSync(name,"utf8"),/<a className="planner-entry" href=\{plannerPath\}/);
  }
});
