import assert from 'node:assert/strict';
import test from 'node:test';
import { publishLiveRecord, requestLivePublication, updateLiveRecord } from './live-publication-client.js';

function response(status, payload) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return payload; },
  };
}

test('manual publication sends authenticated approve and publish operations', async () => {
  const calls = [];
  const user = { async getIdToken() { return 'admin-token'; } };
  await publishLiveRecord({
    collectionName: 'live_events',
    id: 'event-1',
    user,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return response(200, { ok: true });
    },
  });

  assert.deepEqual(calls.map(call => JSON.parse(call.options.body).operation), ['approve', 'publish']);
  assert.ok(calls.every(call => call.url === '/api/analytics?operation=live-publication'));
  assert.ok(calls.every(call => call.options.headers.Authorization === 'Bearer admin-token'));
});

test('published-record updates approve and refresh the public projection', async () => {
  const operations = [];
  await updateLiveRecord({
    collectionName: 'live_announcements',
    id: 'announcement-1',
    user: { async getIdToken() { return 'admin-token'; } },
    fetchImpl: async (_url, options) => {
      operations.push(JSON.parse(options.body).operation);
      return response(200, { ok: true });
    },
  });
  assert.deepEqual(operations, ['approve', 'update']);
});

test('publication errors are surfaced and unauthenticated calls are rejected', async () => {
  await assert.rejects(requestLivePublication({
    collectionName: 'live_events',
    id: 'event-1',
    operation: 'publish',
    user: { async getIdToken() { return 'admin-token'; } },
    fetchImpl: async () => response(403, { error: 'Admin access required.' }),
  }), /Admin access required/);

  await assert.rejects(requestLivePublication({
    collectionName: 'live_events',
    id: 'event-1',
    operation: 'publish',
  }), /Authentication required/);
});
