import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { validateHistoricalSeed } from './import-live-historical-events.mjs';

test('historical Live seed validates as completed, verified records', async () => {
  const records = JSON.parse(await readFile(new URL('../public/live-historical-events.json', import.meta.url), 'utf8'));
  const validation = validateHistoricalSeed(records);
  assert.equal(validation.valid, true);
  assert.deepEqual(validation.errors, []);
  assert.equal(new Set(records.map(record => record.sourceUrl)).size, records.length);
  const expected = {
    historical_animejapan_2026: ['2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31'],
    historical_animejapan_2025: ['2025-03-22', '2025-03-23', '2025-03-24', '2025-03-25'],
    historical_animejapan_2024: ['2024-03-23', '2024-03-24', '2024-03-25', '2024-03-26'],
  };
  for (const record of records.filter(item => expected[item.id])) {
    assert.equal(record.startAt.slice(0, 10), expected[record.id][0]);
    assert.equal(record.endAt.slice(0, 10), expected[record.id][1]);
    assert.equal(record.businessStartAt.slice(0, 10), expected[record.id][2]);
    assert.equal(record.businessEndAt.slice(0, 10), expected[record.id][3]);
  }
  assert.equal(records.find(item => item.id === 'historical_jumpfesta_2027').startAt.slice(0, 10), '2026-12-19');
  assert.equal(records.find(item => item.id === 'historical_jumpfesta_2027').endAt.slice(0, 10), '2026-12-20');
  assert.equal(records.find(item => item.id === 'historical_onepiece_day_2025').startAt.slice(0, 10), '2025-08-09');
  assert.equal(records.find(item => item.id === 'historical_onepiece_day_2025').endAt.slice(0, 10), '2025-08-10');
});

test('historical Live seed rejects future events and duplicate official URLs', async () => {
  const records = [{
    id: 'future',
    title: 'Future event',
    slug: 'future-event',
    category: 'convention',
    classification: 'event_report',
    startAt: '2099-01-01T09:00:00+09:00',
    endAt: '2099-01-02T17:00:00+09:00',
    venue: 'Official venue',
    location: 'Japan',
    organizer: 'Official organizer',
    sourceUrl: 'https://example.jp/event',
    sourceName: 'Official',
    verificationStatus: 'verified',
  }];
  assert.equal(validateHistoricalSeed(records).valid, false);

  records[0].startAt = '2025-01-01T09:00:00+09:00';
  records[0].endAt = '2025-01-02T17:00:00+09:00';
  assert.equal(validateHistoricalSeed([...records, { ...records[0], id: 'duplicate' }]).valid, false);
});
