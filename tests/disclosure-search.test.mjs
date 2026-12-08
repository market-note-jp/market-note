import assert from 'node:assert/strict';
import test from 'node:test';
import { filterDisclosures, mergeDisclosures, readDisclosureIndex } from '../lib/disclosures.ts';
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
