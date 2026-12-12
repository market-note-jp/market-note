import {normalize,validDate,validAmount,validMonth,EXTRA_TYPES} from './core.mjs';

export function hasInputs(data) {
  return [data.bankBalance, data.brokerageBalance, data.target].some(validAmount) ||
    data.fixed.some(item => validAmount(item.amount)) ||
    data.extras.some(item => validAmount(item.amount)) ||
    Object.values(data.overrides).some(row => validAmount(row.salary) || validAmount(row.card));
}

// A copy is data, not a password. The checksum detects partial/edited pastes.
function checksum(bytes) {
  let n = 2166136261;
  for (const b of bytes) n = Math.imul(n ^ b, 16777619);
  return (n >>> 0).toString(16).padStart(8, '0');
}
export function prepare(raw) {
  if (!validDate(raw?.baseDate) || !Array.isArray(raw.fixed) || !Array.isArray(raw.extras) ||
      raw.fixed.length > 100 || raw.extras.length > 100)
    throw Error('保存データと残高の基準日を確認してください。');
  // Refuse damaged financial backups before the user can replace their saved values.
  const badAmount = v => v != null && v !== '' && !validAmount(v);
  const invalidRow = row => !row || typeof row !== 'object' || Array.isArray(row);
  const wrongMonth = month => !!month && !validMonth(month);
  if ([raw.version >= 3 ? raw.bankBalance : raw.balance,raw.brokerageBalance,raw.target].some(badAmount) ||
      (raw.version === 1 && [raw.salary,raw.card].some(badAmount)) ||
      raw.fixed.some(row => invalidRow(row) || badAmount(row.amount) ||
        wrongMonth(row.startMonth) || wrongMonth(row.endMonth) ||
        (row.method != null && !['bank','card'].includes(row.method)) ||
        (row.paymentMonths != null && (!Array.isArray(row.paymentMonths) ||
          row.paymentMonths.some(n => !Number.isInteger(n) || n<1 || n>12)))) ||
      raw.extras.some(row => invalidRow(row) || badAmount(row.amount) || (row.date && !validDate(row.date)) ||
        (row.type != null && (typeof row.type !== 'string' || !Object.hasOwn(EXTRA_TYPES,row.type)))) ||
      (raw.overrides != null && (invalidRow(raw.overrides) ||
        Object.entries(raw.overrides).some(([month,row]) => !validMonth(month) || invalidRow(row) ||
          badAmount(row.salary) || badAmount(row.card))))) {
    throw Error('金額や日付の形式を確認してください。保存内容は変更されていません。');
  }
  const data = normalize(raw);
  if (!hasInputs(data)) throw Error('残高や入出金が空です。入力内容を確認してください。');
  return data;
}

export function encodeCopy(raw) {
  const bytes = new TextEncoder().encode(JSON.stringify(prepare(raw)));
  if (bytes.length > 600000) throw Error('データが大きいため、バックアップ保存を使ってください。');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return 'BN1.' + checksum(bytes) + '.' + btoa(binary);
}

export function decodeCopy(text) {
  if (typeof text !== 'string' || text.length > 10000000) throw Error('バックアップファイルから読み込んでください。');
  const trimmed = text.trim();
  let source;
  try {
    if (trimmed.startsWith('{')) {
      source = JSON.parse(trimmed);
    } else {
      const parts = trimmed.replace(/\s/g, '').split('.');
      if (parts.length !== 3 || parts[0] !== 'BN1' || parts[2].length > 800000) throw Error();
      const bytes = Uint8Array.from(atob(parts[2]), c => c.charCodeAt(0));
      if (parts[1] !== checksum(bytes)) throw Error();
      source = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
    }
  } catch {
    throw Error('データを読み取れません。元の画面でもう一度コピーし、全文を貼り付けてください。');
  }
  return prepare(source);
}
