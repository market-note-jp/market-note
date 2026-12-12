import assert from "node:assert/strict";
import test from "node:test";
import { defaults, LIMIT, STORAGE_KEY, normalize } from "../planner/balance/core.mjs";
import { calendarBalances } from "../planner/balance/forecast.mjs";
import { forecastFor, monthlyCSV, startingPage, updateMonthly } from "../planner/balance/manager.mjs";
import { decodeCopy, encodeCopy, hasInputs } from "../planner/balance/transfer.mjs";

const blank = { ...defaults(), baseDate: "2028-02-26", months: 2 };
const sample = {
  ...blank, bankBalance: 10000, brokerageBalance: 30000, salaryDay: 31, cardDay: 0,
  overrides: { "2028-02": { salary: 25000, card: 5000 } },
  fixed: [
    { name: "家賃", method: "bank", day: 31, amount: 7000, paymentMonths: [2] },
    { name: "内訳", method: "card", day: 31, amount: 3000 },
  ],
  extras: [
    { type: "expense", date: "2028-02-26", amount: 90000 },
    { type: "to-brokerage", date: "2028-02-27", amount: 12000 },
    { type: "brokerage-income", date: "2028-02-29", amount: 500 },
    { type: "to-bank", date: "2028-03-02", amount: 4000 },
    { type: "income", date: "2028-04-01", amount: 90000 },
  ],
};

test("first use is empty, zero is distinct from a missing balance", () => {
  assert.equal(STORAGE_KEY, "market-note.planner.balance.v4");
  assert.equal(hasInputs(blank), false);
  assert.deepEqual(blank.fixed, []);
  assert.deepEqual(blank.extras, []);
  assert.equal(forecastFor(blank).ready, false);
  assert.equal(forecastFor({ ...blank, bankBalance: 0 }).ready, true);
});

test("daily balances agree with month ends, leap dates and account transfers", () => {
  const {days,end} = calendarBalances(sample, "2028-02-25", "2028-04-02");
  assert.equal(end, "2028-03-31");
  assert.equal(days.has("2028-02-25"), false);
  assert.equal(days.has("2028-04-01"), false);
  assert.equal(days.get("2028-02-26").items.length, 0);
  assert.equal([...days.values()].flatMap(x=>x.items).length, 6);
  assert.deepEqual(days.get("2028-02-27").balances, {bank:-2000n, brokerage:42000n, total:40000n});
  assert.equal(days.get("2028-02-27").net, 0);
  const leap = days.get("2028-02-29");
  assert.deepEqual([leap.items.length, leap.income, leap.expense, leap.net], [4,25500,12000,13500]);
  assert.deepEqual(leap.balances, {bank:11000n, brokerage:42500n, total:53500n});
  assert.deepEqual(days.get("2028-03-31").balances, {bank:15000n, brokerage:38500n, total:53500n});
  const result = forecastFor(normalize(sample));
  assert.equal(result.minBankBalance, -2000n);
  assert.equal(result.firstNegative, "2028-02-27");
  assert.equal(result.endBalance, 53500n);
  assert.equal(result.difference, 13500n);
  assert.equal(result.ledgerPage(0,50).length,6);
  assert.equal(monthlyCSV(result.rows).split("\r\n")[1], "2028-02,25000,5000,7000,500,13500,11000,42500,53500");
});

test("monthly edits remain intact outside a shorter forecast and preserve explicit zero", () => {
  const modified = { ...sample, overrides:updateMonthly(sample,"2028-03","salary",0) };
  assert.equal(modified.overrides["2028-03"].salary,0);
  const reduced = normalize({ ...modified, months:1 });
  assert.equal(reduced.overrides["2028-03"].salary,0);
  assert.equal(updateMonthly(reduced,"2028-03","salary","")["2028-03"],undefined);
  assert.equal(startingPage({...blank,months:14},"2029-02-01"),1);
  assert.throws(()=>updateMonthly(sample,"2028-02","salary",-1));
  assert.throws(()=>updateMonthly(sample,"2028-02","salary",LIMIT+1));
});

test("very long forecasts preserve integer yen across the safe number boundary", () => {
  const result = forecastFor(normalize({
    ...blank, bankBalance: 1, months: 1000,
    fixed: Array(10).fill({day:31, method:"bank", amount:LIMIT}),
  }));
  assert.equal(result.endBalance, 1n - 10000n*BigInt(LIMIT));
  assert.equal(result.ledgerPage(9999,1)[0].dayEndBankBalance,result.endBalance);
});

test("local backup round trips, reads previous versions and rejects malformed inputs", () => {
  assert.deepEqual(decodeCopy(JSON.stringify(sample)), normalize(sample));
  const code = encodeCopy(sample);
  assert.deepEqual(decodeCopy(code),normalize(sample));
  assert.throws(()=>decodeCopy(code.slice(0,-6)));
  for (const version of [1,2,3,4]) {
    const data = decodeCopy(JSON.stringify({...blank,version,balance:120,bankBalance:240,salary:350}));
    assert.equal(data.bankBalance,version>=3?240:120);
    if (version===1) assert.equal(data.overrides["2028-03"].salary,350);
  }
  for (const bad of [blank, {}, {...sample,bankBalance:-1}, {...sample,baseDate:"2028-02-30"},
      {...sample,extras:[{type:"bad"}]}, {...sample,overrides:{"2028-02":{salary:1.5}}}]) {
    assert.throws(()=>decodeCopy(JSON.stringify(bad)));
  }
});
