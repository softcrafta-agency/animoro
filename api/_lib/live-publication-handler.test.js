import assert from 'node:assert/strict';
import test from 'node:test';
import { createLivePublicationHandler } from './live-publication-handler.js';

function response() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('Live publication handler denies unauthorized verified users', async () => {
  const services = {
    auth: { verifyIdToken: async () => ({ uid: 'unknown', email: 'unknown@example.com' }) },
    firestore: { collection: () => ({ doc: () => ({ get: async () => ({ exists: false }) }) }) },
  };
  const res = response();
  await createLivePublicationHandler({ getServices: () => services })({
    headers: { authorization: 'Bearer valid-token' },
    body: { collectionName: 'live_events', id: 'event', operation: 'publish' },
  }, res);
  assert.equal(res.statusCode, 403);
});
