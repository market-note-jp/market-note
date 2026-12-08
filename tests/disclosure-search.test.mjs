import assert from 'node:assert/strict';
import test from 'node:test';
import { createArchiveSearch, filterDisclosures, mergeDisclosures, readArchive, readDisclosureIndex, readMonth } from '../lib/disclosures.ts';
import references from '../data/disclosures/references.json' with { type: 'json' };

const seed = references.find(row => row.source === 'EDINET');
const { referenceUrl, ...metadata } = seed;
const date = metadata.date.slice(0, 10);
const index = { updatedAt: date + 'T20:00:00+09:00', from: date, through: date, records: [metadata] };

test('official metadata supersedes a citation without losing the link to the coverage', () => {
  const updated = readDisclosureIndex({ ...index, records: [{ ...metadata, title: '訂正後の書類名' }] });
  const rows = mergeDisclosures(references, updated);
  assert.equal(rows.length, references.length);
  const row = rows.find(row => row.id === seed.id);
  assert.equal(row.title, '訂正後の書類名');
  assert.equal(row.referenceUrl, referenceUrl);
});

test('search accepts company or code and a partial title, using NFKC and the chosen source', () => {
  const row = { ...seed, company: 'サンプル株式会社', code: '285A', title: '半期報告書' };
  assert.equal(filterDisclosures([row], '２８５ａ　半期', 'EDINET').length, 1);
  assert.equal(filterDisclosures([row], 'さんぷる 半期', '').length, 1);
  assert.equal(filterDisclosures([row], 'さんぷる', 'TDnet').length, 0);
});

test('untrusted snapshot cannot inject third-party document URLs or related links', () => {
  for (const url of ['javascript:alert(1)', 'https://not-edinet.example/doc.pdf',
    metadata.url.replace(seed.id, 'S0000000'), metadata.url + '?x=1']) {
    assert.throws(() => readDisclosureIndex({ ...index, records: [{ ...metadata, url }] }));
  }
  assert.throws(() => readDisclosureIndex({ ...index, records: [{ ...metadata, referenceUrl: 'https://other.example/' }] }));
  assert.throws(() => readDisclosureIndex({ ...index, updatedAt: '' }));
  assert.equal(readDisclosureIndex({ ...index, records: [] }).records.length, 0);
});

function archiveFixture(sizes) {
  const rows = new Map();
  const months = [];
  let id = 0;
  for (const [month, size] of sizes) {
    const records = Array.from({ length: size }, () => {
      const idText = 'S' + String(++id).padStart(7, '0');
      return { id: idText, source: 'EDINET', company: '投資信託', filer: '提出代理法人', code: '', edinetCode: 'E81234',
        fundCode: 'G12345', title: '有価証券報告書', date: month + '-15T15:00:00+09:00' };
    });
    rows.set(month, records);
    months.push({ month, count: size, path: 'months/' + month + '-1234567890abcdef.json' });
  }
  const manifest = { version: 2, updatedAt: '2026-12-08T20:00:00+09:00', targetFrom: '2016-12-09', from: '2020-01-01',
    through: '2026-12-08', ranges: [{ from: '2020-01-01', through: '2026-12-08' }], checkedDays: 2500, total: id, months };
  const fetched = [];
  const fetchMonth = async part => { fetched.push(part.month); return readMonth({ month: part.month, records: rows.get(part.month) }, part); };
  return { manifest, rows, fetchMonth, fetched };
}
const signal = () => new AbortController().signal;

test('manifest only accepts a month-bound local immutable path and matching totals', () => {
  const { manifest } = archiveFixture([['2025-10', 1]]);
  assert.equal(readArchive(manifest).total, 1);
  for (const path of ['https://elsewhere.example/2025-10.json', 'months/2025-11-1234567890abcdef.json',
    'months/2025-10-1234567890abcdef.json?raw', '../2025-10.json']) {
    assert.throws(() => readArchive({ ...manifest, months: [{ ...manifest.months[0], path }] }));
  }
  assert.throws(() => readArchive({ ...manifest, total: 0 }));
  assert.throws(() => readArchive({ ...manifest, total: 2, months: [...manifest.months, ...manifest.months] }));
});

test('filings without a PDF or stock code still match filer, fund and EDINET code', async () => {
  const f = archiveFixture([['2026-02', 1]]);
  const result = await createArchiveSearch(f.manifest, [], '提出代理 E81234 G12345', '', '')(1, f.fetchMonth, signal());
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].url, undefined);
  const bad = { ...f.rows.get('2026-02')[0], date: '2025-02-01T00:00:00+09:00' };
  assert.throws(() => readMonth({ month: '2026-02', records: [bad] }, f.manifest.months[0]));
  assert.throws(() => readMonth({ month: '2026-02', records: [] }, f.manifest.months[0]));
});

test('pages load months only as needed, retain order, and skip known matches before a bookmarked page', async () => {
  const f = archiveFixture([['2026-08', 45], ['2026-07', 40], ['2025-01', 1]]);
  const lookup = createArchiveSearch(f.manifest, [], '', '', '');
  const first = await lookup(1, f.fetchMonth, signal());
  assert.equal(first.rows.length, 40);
  assert.equal(first.next, true);
  assert.deepEqual(f.fetched, ['2026-08']);
  const second = await lookup(2, f.fetchMonth, signal());
  assert.equal(second.rows.length, 40);
  assert.equal(second.rows.filter(row => row.date.startsWith('2026-08')).length, 5);
  assert.equal(f.fetched.includes('2025-01'), false);
  assert.equal((await lookup(200, f.fetchMonth, signal())).page, 3);
  assert.equal((await lookup(1, f.fetchMonth, signal())).count, 86);
});

test('a sparse full-period query can pause, resume, target a year and avoid EDINET for TDnet', async () => {
  const f = archiveFixture([['2026-08', 2], ['2026-07', 1], ['2025-01', 1]]);
  f.rows.get('2025-01')[0].keywords = ['過去特有の検索語'];
  const lookup = createArchiveSearch(f.manifest, [], '過去特有の検索語', '', '');
  const partial = await lookup(1, f.fetchMonth, signal(), undefined, 2);
  assert.equal(partial.count, 0);
  assert.equal(partial.exact, false);
  assert.equal(partial.deferred, true);
  const complete = await lookup(1, f.fetchMonth, signal());
  assert.equal(complete.rows.length, 1);
  assert.deepEqual(f.fetched, ['2026-08', '2026-07', '2025-01']);
  f.fetched.length = 0;
  const year = await createArchiveSearch(f.manifest, [], '', '', '2025')(1, f.fetchMonth, signal());
  assert.equal(year.count, 1);
  assert.deepEqual(f.fetched, ['2025-01']);
  const none = await createArchiveSearch(f.manifest, references, '', 'TDnet', '')(1, () => {throw Error('unexpected request');}, signal());
  assert.ok(none.rows.every(row => row.source === 'TDnet'));
});

test('official amendments retain editorial links and a missing covered filing cannot reappear via a citation', async () => {
  const f = archiveFixture([['2026-02', 1]]);
  const live = f.rows.get('2026-02')[0];
  const cited = { ...live, title: '訂正前の件名', referenceUrl: 'https://example.test/article' };
  const missing = { ...cited, id: 'S0000000' };
  const result = await createArchiveSearch(f.manifest, [cited, missing], '', '', '')(1, f.fetchMonth, signal());
  assert.deepEqual(result.rows, [{ ...live, referenceUrl: cited.referenceUrl }]);
  assert.equal((await createArchiveSearch(f.manifest, [cited], '訂正前', '', '')(1, f.fetchMonth, signal())).count, 0);
});

test('a failed or cancelled shard read is not recorded as an empty month', async () => {
  const f = archiveFixture([['2025-01', 1]]);
  const lookup = createArchiveSearch(f.manifest, [], '', '', '');
  await assert.rejects(lookup(1, async () => { throw Error('unavailable'); }, signal()));
  const abort = new AbortController(); abort.abort();
  await assert.rejects(lookup(1, f.fetchMonth, abort.signal));
  assert.equal((await lookup(1, f.fetchMonth, signal())).count, 1);
});
