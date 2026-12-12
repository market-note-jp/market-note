import { amount, compute, monthAt, monthsThrough, normalize, paymentDate, validDate } from './core.mjs';

// Project only the displayed months. Keep the simulator's exact payment dates,
// ordering, month-end adjustments, card exclusions and transfer rules.
export function calendarBalances(raw, first, last) {
  if (!validDate(raw?.baseDate) || !Array.isArray(raw.fixed) || !Array.isArray(raw.extras) ||
      raw.fixed.length > 100 || raw.extras.length > 100) throw new Error('残高の保存データを確認してください。');
  const state = normalize(raw);
  const { baseDate } = state;
  const end = paymentDate(monthAt(baseDate, state.months - 1), 0);
  const days = new Map();
  const info = { state, end, days };
  if (first > end || last < baseDate) return info;
  const months = Math.min(state.months, monthsThrough(baseDate, last.slice(0, 7)));
  const calc = compute({ ...state, months });
  for (const [index, row] of calc.rows.entries()) {
    const { month, eventStart, eventEnd } = row;
    if (month < first.slice(0, 7)) continue;
    let bank = calc.rows[index - 1]?.bankBalance ?? BigInt(amount(state.bankBalance));
    let brokerage = calc.rows[index - 1]?.brokerageBalance ?? BigInt(amount(state.brokerageBalance));
    const entries = eventEnd > eventStart ? calc.ledgerPage(eventStart, eventEnd - eventStart) : [];
    let cursor = 0;
    const count = Number(paymentDate(month, 0).slice(8));
    for (let i = 1; i <= count; i++) {
      const date = month + '-' + String(i).padStart(2, '0');
      if (date < baseDate || date > last) continue;
      const items = [];
      let income = 0, expense = 0, transfers = 0;
      while (entries[cursor]?.date === date) {
        const item = entries[cursor++];
        const { bankChange: b, brokerageChange: s } = item;
        bank += BigInt(b);
        brokerage += BigInt(s);
        const value = b + s;
        if (value > 0) income += value;
        else if (value < 0) expense -= value;
        else transfers++;
        items.push({
          name: item.name, value, transferred: value === 0 ? Math.abs(b) : 0,
          account: value === 0 ? (b > 0 ? '証券から銀行へ' : '銀行から証券へ') : (b ? '銀行' : '証券'),
        });
      }
      if (date >= first) days.set(date, {
        items, income, expense, transfers, net: income - expense,
        balances: calc.ready ? { bank, brokerage, total: bank + brokerage } : null,
      });
    }
  }
  return info;
}
