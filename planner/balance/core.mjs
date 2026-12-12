export const STORAGE_KEY = 'market-note.planner.balance.v4';
export const LIMIT = 1_000_000_000_000;
export const MAX_YEAR = 9999;
export const EXTRA_TYPES = {
  income: {label: '銀行へ入金', bank: 1, brokerage: 0},
  expense: {label: '銀行から出金', bank: -1, brokerage: 0},
  'brokerage-income': {label: '証券へ入金', bank: 0, brokerage: 1},
  'brokerage-expense': {label: '証券から出金', bank: 0, brokerage: -1},
  'to-brokerage': {label: '銀行 → 証券', bank: -1, brokerage: 1},
  'to-bank': {label: '証券 → 銀行', bank: 1, brokerage: -1},
};
const DEFAULT_MONTHS = 12;

export function todayTokyo() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const {year, month, day} = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return year + '-' + month + '-' + day;
}

export function newFixed(id, {name = '', method = 'bank'} = {}) {
  return {id, name, amount: '', method, day: 27, startMonth: '', endMonth: '', paymentMonths: null};
}

export function defaults() {
  return {
    version: 4, bankBalance: '', brokerageBalance: '', baseDate: todayTokyo(), salaryDay: 25, cardDay: 27,
    months: DEFAULT_MONTHS, target: '',
    fixed: [],
    extras: [], overrides: {},
  };
}

export function validMonth(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
    && +value.slice(0, 4) >= 2000;
}

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !validMonth(value.slice(0, 7))) return false;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function amount(value) {
  return validAmount(value) ? Number(value) : 0;
}

export function validAmount(value) {
  return (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)))
    && Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= LIMIT;
}

function day(value, fallback) {
  return Number.isInteger(+value) && +value >= 0 && +value <= 31 ? +value : fallback;
}

export function normalize(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('バックアップの形式を確認してください。');
  if (![1, 2, 3, 4].includes(raw.version)) throw Error('このバックアップのバージョンには対応していません。');

  const state = defaults();
  const cleanMoney = value => validAmount(value) ? amount(value) : '';
  state.bankBalance = cleanMoney(raw.version >= 3 ? raw.bankBalance : raw.balance);
  state.brokerageBalance = cleanMoney(raw.brokerageBalance);
  state.target = cleanMoney(raw.target);
  state.baseDate = validDate(raw.baseDate) ? raw.baseDate : state.baseDate;
  state.salaryDay = day(raw.salaryDay, 25);
  state.cardDay = day(raw.cardDay, 27);
  state.months = Number.isSafeInteger(+raw.months) && +raw.months > 0 ? +raw.months : DEFAULT_MONTHS;
  state.months = Math.min(state.months, monthsThrough(state.baseDate, MAX_YEAR + '-12'));
  if (Array.isArray(raw.fixed)) {
    state.fixed = raw.fixed.slice(0, 100).map((item, index) => ({
      id: 'fixed-' + index, name: String(item?.name ?? '固定費').slice(0, 80),
      amount: cleanMoney(item?.amount), method: item?.method === 'bank' ? 'bank' : 'card',
      day: day(item?.day, 27),
      startMonth: validMonth(item?.startMonth) ? item.startMonth : '',
      endMonth: validMonth(item?.endMonth) ? item.endMonth : '',
      paymentMonths: Array.isArray(item?.paymentMonths)
        ? [...new Set(item.paymentMonths.filter(month => Number.isInteger(month) && month >= 1 && month <= 12))]
          .sort((a, b) => a - b)
        : null,
    }));
  }
  if (Array.isArray(raw.extras)) {
    state.extras = raw.extras.slice(0, 100).map((item, index) => ({
      id: 'extra-' + index, name: String(item?.name ?? '臨時入出金').slice(0, 80),
      amount: cleanMoney(item?.amount), date: validDate(item?.date) ? item.date : '',
      type: Object.hasOwn(EXTRA_TYPES, item?.type) ? item.type : 'income',
    }));
  }
  if (raw.overrides && typeof raw.overrides === 'object') {
    for (const [month, values] of Object.entries(raw.overrides)) {
      if (!validMonth(month) || !values || typeof values !== 'object') continue;
      const monthly = {};
      for (const kind of ['salary', 'card']) {
        if (validAmount(values[kind])) monthly[kind] = amount(values[kind]);
      }
      if (Object.keys(monthly).length) state.overrides[month] = monthly;
    }
  }

  // Preserve the old defaults throughout the saved forecast, keeping explicit monthly amounts.
  if (raw.version === 1) {
    for (let index = 0; index < state.months; index++) {
      const month = monthAt(state.baseDate, index);
      const monthly = state.overrides[month] ?? {};
      for (const kind of ['salary', 'card']) {
        if (monthly[kind] === undefined && validAmount(raw[kind])) monthly[kind] = amount(raw[kind]);
      }
      if (Object.keys(monthly).length) state.overrides[month] = monthly;
    }
  }
  return state;
}

export function monthAt(baseDate, offset) {
  const index = +baseDate.slice(0, 4) * 12 + +baseDate.slice(5, 7) - 1 + offset;
  return Math.floor(index / 12) + '-' + String(index % 12 + 1).padStart(2, '0');
}

export function monthsThrough(baseDate, endMonth) {
  if (!validMonth(baseDate.slice(0, 7)) || !validMonth(endMonth)) return 0;
  return (+endMonth.slice(0, 4) - +baseDate.slice(0, 4)) * 12
    + +endMonth.slice(5) - +baseDate.slice(5, 7) + 1;
}

function daysInMonth(month) {
  const year = +month.slice(0, 4);
  const monthNumber = +month.slice(5, 7);
  return new Date(Date.UTC(year, monthNumber, 0, 12)).getUTCDate();
}

function dateOf(month, day) {
  return month + '-' + String(day).padStart(2, '0');
}

export function paymentDate(month, payday) {
  const last = daysInMonth(month);
  return dateOf(month, Math.min(last, payday || last));
}

function fixedOccurs(item, month) {
  return (!item.startMonth || month >= item.startMonth)
    && (!item.endMonth || month <= item.endMonth)
    && (item.paymentMonths == null || item.paymentMonths.includes(Number(month.slice(5))));
}

export function compute(state) {
  const issues = [];
  if (!validAmount(state.bankBalance)) issues.push('銀行口座残高');
  if (state.brokerageBalance !== '' && !validAmount(state.brokerageBalance)) issues.push('証券口座残高');
  const openingBankBalance = BigInt(amount(state.bankBalance));
  const openingBrokerageBalance = BigInt(amount(state.brokerageBalance));
  const openingBalance = openingBankBalance + openingBrokerageBalance;
  if (!validDate(state.baseDate)) {
    issues.push('残高の基準日');
    return {ready: false, issues, rows: [], eventCount: 0, openingBalance};
  }

  const baseDate = state.baseDate;
  const baseMonth = baseDate.slice(0, 7);
  const rows = [];
  const fixedBank = state.fixed
    .filter(item => item.method === 'bank' && amount(item.amount) > 0)
    .map(item => ({
      startMonth: item.startMonth, endMonth: item.endMonth, paymentMonths: item.paymentMonths,
      day: item.day, kind: 'fixed', name: item.name || '固定費',
      bankChange: -amount(item.amount), brokerageChange: 0, count: 1,
    }));
  const fixedBySchedule = new Map();
  for (const item of fixedBank) {
    const key = [item.day, item.startMonth, item.endMonth, item.paymentMonths?.join(',') ?? '*'].join('|');
    const group = fixedBySchedule.get(key) ?? {...item, bankChange: 0, count: 0};
    group.bankChange += item.bankChange;
    group.count++;
    fixedBySchedule.set(key, group);
  }
  const bankGroups = [...fixedBySchedule.values()];
  const fixedCard = state.fixed.filter(item => item.method === 'card' && amount(item.amount) > 0);

  const endMonth = monthAt(baseDate, state.months - 1);
  const endDate = paymentDate(endMonth, 0);
  const extrasByMonth = new Map();
  for (const item of state.extras) {
    const value = amount(item.amount);
    if (!validDate(item.date) || item.date <= baseDate || item.date > endDate || !value) continue;
    const month = item.date.slice(0, 7);
    const extras = extrasByMonth.get(month) ?? [];
    const type = EXTRA_TYPES[item.type];
    extras.push({
      day: +item.date.slice(8), kind: 'extra', name: item.name || type.label,
      bankChange: value * type.bank, brokerageChange: value * type.brokerage, count: 1,
    });
    extrasByMonth.set(month, extras);
  }

  function entriesForMonth(month, bankRules) {
    const monthly = state.overrides[month] ?? {};
    const lastDay = daysInMonth(month);
    const cutoff = month === baseMonth ? +baseDate.slice(8) : 0;
    const entries = [
      {day: state.salaryDay, kind: 'salary', name: '給与', bankChange: amount(monthly.salary), brokerageChange: 0, count: 1},
      {day: state.cardDay, kind: 'card', name: 'カード引落', bankChange: -amount(monthly.card), brokerageChange: 0, count: 1},
      ...bankRules.filter(item => fixedOccurs(item, month)),
      ...(extrasByMonth.get(month) ?? []),
    ];
    return entries.filter(entry => entry.bankChange || entry.brokerageChange)
      .map(entry => ({...entry, day: Math.min(lastDay, entry.day || lastDay)}))
      .filter(entry => entry.day > cutoff)
      .sort((a, b) => a.day - b.day);
  }

  let bankBalance = openingBankBalance;
  let brokerageBalance = openingBrokerageBalance;
  let minBankBalance = bankBalance;
  let minDate = baseDate;
  let firstNegative = null;
  const target = BigInt(amount(state.target));
  let targetDate = target > 0n && bankBalance >= target ? baseDate : null;
  const totals = {salary: 0n, card: 0n, fixed: 0n, extra: 0n, income: 0n, expense: 0n};
  const totalKeys = Object.keys(totals);
  let eventCount = 0;
  let cardEstimateShort = false;

  for (let index = 0; index < state.months; index++) {
    const month = monthAt(baseDate, index);
    const entries = entriesForMonth(month, bankGroups);
    const row = {
      month, salary: 0, card: 0, fixed: 0, extra: 0, income: 0, expense: 0,
      salaryDate: paymentDate(month, state.salaryDay), cardDate: paymentDate(month, state.cardDay),
      eventStart: eventCount,
    };
    for (const [entryIndex, entry] of entries.entries()) {
      const {kind, bankChange, brokerageChange, day} = entry;
      const value = bankChange + brokerageChange;
      if (kind === 'salary') row.salary += value;
      else if (kind === 'card') row.card -= value;
      else if (kind === 'fixed') row.fixed -= value;
      else row.extra += value;
      if (value > 0) row.income += value;
      else row.expense -= value;
      bankBalance += BigInt(bankChange);
      brokerageBalance += BigInt(brokerageChange);
      eventCount += entry.count;
      if (entries[entryIndex + 1]?.day === day) continue;
      if (bankBalance < minBankBalance) {
        minBankBalance = bankBalance;
        minDate = dateOf(month, day);
      }
      if (bankBalance < 0n && !firstNegative) firstNegative = dateOf(month, day);
      if (!targetDate && target > 0n && bankBalance >= target) targetDate = dateOf(month, day);
    }
    row.net = row.income - row.expense;
    row.bankBalance = bankBalance;
    row.brokerageBalance = brokerageBalance;
    row.totalBalance = bankBalance + brokerageBalance;
    row.eventEnd = eventCount;
    if (!cardEstimateShort && fixedCard.length && row.cardDate > baseDate && validAmount(state.overrides[month]?.card)) {
      const scheduledCardCosts = fixedCard.reduce((sum, item) => sum + (fixedOccurs(item, month) ? amount(item.amount) : 0), 0);
      cardEstimateShort = row.card < scheduledCardCosts;
    }
    for (const key of totalKeys) totals[key] += BigInt(row[key]);
    rows.push(row);
  }

  function ledgerPage(offset, size) {
    const page = [];
    for (const [index, row] of rows.entries()) {
      if (row.eventEnd <= offset) continue;
      if (row.eventStart >= offset + size) break;
      const entries = entriesForMonth(row.month, fixedBank)
        .sort((a, b) => a.day - b.day || a.name.localeCompare(b.name, 'ja'));
      let dayEndBankBalance = rows[index - 1]?.bankBalance ?? openingBankBalance;
      for (let start = 0; start < entries.length;) {
        const day = entries[start].day;
        let end = start;
        while (end < entries.length && entries[end].day === day) {
          dayEndBankBalance += BigInt(entries[end].bankChange);
          end++;
        }
        for (let itemIndex = start; itemIndex < end; itemIndex++) {
          const position = row.eventStart + itemIndex;
          if (position < offset || position >= offset + size) continue;
          const {name, bankChange, brokerageChange} = entries[itemIndex];
          page.push({date: dateOf(row.month, day), name, bankChange, brokerageChange, dayEndBankBalance});
        }
        start = end;
      }
    }
    return page;
  }

  const regularNet = totals.salary - totals.card - totals.fixed;
  const monthCount = BigInt(rows.length);
  const rounding = regularNet < 0n ? -(monthCount / 2n) : monthCount / 2n;
  const endBalance = bankBalance + brokerageBalance;
  return {
    ready: issues.length === 0, issues, rows, eventCount, ledgerPage, totals, cardEstimateShort,
    monthlyNet: (regularNet + rounding) / monthCount, openingBalance, endBalance,
    difference: endBalance - openingBalance, minBankBalance, minDate, firstNegative, targetDate,
  };
}
