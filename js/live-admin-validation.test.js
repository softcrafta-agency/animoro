import assert from 'node:assert/strict';
import test from 'node:test';
import { assertLiveAdminRecord } from './live-admin-validation.js';

test('active Live admin writes pass compatible records through Live 2.0 validation', () => {
  const event = {
    title: 'Official event',
    slug: 'official-event',
    status: 'upcoming',
  };
  assert.equal(assertLiveAdminRecord('live_events', event), event);
});

test('active Live admin writes reject incomplete records', () => {
  assert.throws(
    () => assertLiveAdminRecord('live_events', { title: '', slug: '' }),
    /Invalid live_events/,
  );
  assert.throws(
    () => assertLiveAdminRecord('live_event_streams', { title: 'Stream', url: '' }),
    /Invalid live_event_streams/,
  );
});
