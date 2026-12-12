import { compute, monthsThrough, monthAt, paymentDate, validDate, validAmount, validMonth, MAX_YEAR } from './core.mjs';

export function updateMonthly(data, month, kind, value) {
  if (!validMonth(month) || (kind !== 'card' && kind !== 'salary')) throw Error('月と項目を確認してください。');
  if (value !== '' && !validAmount(value)) throw Error('金額は0以上の整数で入力してください。');
  const overrides = {...data.overrides};
  const row = {...overrides[month]};
  if (value === '') delete row[kind]; else row[kind] = Number(value);
  if (Object.keys(row).length) overrides[month] = row;
  else delete overrides[month];
  return overrides;
}

export function startingPage(state, selected) {
  const index = monthsThrough(state.baseDate, selected.slice(0,7)) - 1;
  return index < 0 || index >= state.months ? 0 : Math.floor(index / 12);
}

export function forecastFor(state) {
  if (!validDate(state.baseDate) || state.months < 1 || state.months > monthsThrough(state.baseDate, MAX_YEAR + '-12')) throw Error('予測期間を確認してください。');
  const result = compute(state);
  if (!result.ledgerPage) throw Error('基準日を確認してください。');
  const end = paymentDate(monthAt(state.baseDate, state.months - 1), 0);
  const warnings = [];
  if (result.ready && result.firstNegative) warnings.push(result.firstNegative + 'に銀行残高がマイナスになる見込みです。');
  if (result.cardEstimateShort) warnings.push('カードに含めた固定費が、入力済みのカード引落額を上回る月があります。');
  if (state.fixed.some(f => f.method === 'bank' && !validAmount(f.amount))) warnings.push('金額未入力の口座払い固定費があります。');
  if (state.fixed.some(f => f.paymentMonths?.length === 0 || (f.startMonth && f.endMonth && f.startMonth > f.endMonth))) warnings.push('発生月や期間を確認する必要のある固定費があります。');
  if (state.extras.some(e => !validDate(e.date) || !validAmount(e.amount))) warnings.push('日付や金額が未入力の臨時入出金があります。');
  if (state.extras.some(e => validDate(e.date) && (e.date <= state.baseDate || e.date > end))) warnings.push('基準日以前・予測期間外の臨時入出金は計算から除外しています。');
  return {...result,end,warnings};
}

export function monthlyCSV(rows) {
  const header = '月,手取り給与,カード引落,口座払い固定費,臨時収支,月間収支,月末残高（銀行口座）,月末残高（証券口座）,月末残高（合計）';
  return '\uFEFF' + [header, ...rows.map(r => [r.month, r.salary, r.card, r.fixed, r.extra, r.net, r.bankBalance, r.brokerageBalance, r.totalBalance].join(','))].join('\r\n');
}

// Only plot a screen-sized sample. Keep low and high values within each interval.
export function sampledCurve(opening, rows, width = 150) {
  const points = [{ index:0, value:Number(opening) }];
  const step = Math.max(1,Math.ceil(rows.length / width));
  for (let i=0; i<rows.length; i+=step) {
    let lo=i,hi=i;
    for (let j=i+1; j<Math.min(i+step,rows.length); ++j) {
      if (rows[j].totalBalance < rows[lo].totalBalance) lo=j;
      if (rows[j].totalBalance > rows[hi].totalBalance) hi=j;
    }
    for (const index of [...new Set([lo,hi])].sort((a,b)=>a-b)) {
      points.push({index:index+1,value:Number(rows[index].totalBalance)});
    }
  }
  if (points.at(-1).index !== rows.length) points.push({index:rows.length,value:Number(rows.at(-1).totalBalance)});
  return points;
}
