import assert from 'node:assert/strict';
import test from 'node:test';
import { jstWallTimeToInstant, wallTimeToInstant } from './time.js';

test('wall-clock event times are converted using their selected timezone', () => {
  assert.equal(
    wallTimeToInstant('2026-12-20T21:38', 'Asia/Kolkata')?.toISOString(),
    '2026-12-20T16:08:00.000Z',
  );
  assert.equal(
    wallTimeToInstant('2026-12-21T09:00', 'Asia/Tokyo')?.toISOString(),
    '2026-12-21T00:00:00.000Z',
  );
  assert.equal(
    jstWallTimeToInstant('2026-12-21T09:00')?.toISOString(),
    '2026-12-21T00:00:00.000Z',
  );
});

test('wall-clock conversion rejects invalid dates, zones, and nonexistent local times', () => {
  assert.equal(wallTimeToInstant('2026-02-30T09:00', 'Asia/Kolkata'), null);
  assert.equal(wallTimeToInstant('2026-12-21T09:00', 'Invalid/Timezone'), null);
  assert.equal(wallTimeToInstant('2026-03-08T02:30', 'America/New_York'), null);
});
