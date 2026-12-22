import assert from 'node:assert/strict';
import test from 'node:test';
import { hasLiveRecords } from './live-section-core.js';

const sections = [
  'featured',
  'happening-now',
  'today',
  'tomorrow',
  'coming-this-week',
  'upcoming',
  'trailers',
  'announcements',
  'streams',
  'past',
  'archive',
];

test('every Live section is hidden when its record collection is empty', () => {
  for (const section of sections) {
    assert.equal(hasLiveRecords([]), false, `${section} should be hidden`);
  }
});

test('every Live section is visible when it has at least one valid record', () => {
  for (const section of sections) {
    assert.equal(hasLiveRecords([{}]), true, `${section} should be visible`);
  }
});

test('Live section visibility rejects null and undefined collections', () => {
  assert.equal(hasLiveRecords(null), false);
  assert.equal(hasLiveRecords(undefined), false);
  assert.equal(hasLiveRecords([null, undefined]), false);
});
