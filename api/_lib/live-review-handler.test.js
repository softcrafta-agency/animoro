import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveReviewHandler } from './live-review-handler.js';

function response() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end(payload) { this.payload = JSON.parse(payload); return this; },
  };
}

function services({ uid = 'user-1', admin = false, pending = null } = {}) {
  const pendingRef = {
    get: async () => pending ? { exists: true, data: () => pending } : { exists: false },
    set: async () => {},
  };
  return {
    auth: { verifyIdToken: async () => ({ uid }) },
    firestore: {
      collection(name) {
        if (name === 'admins') return { doc: () => ({ get: async () => ({ exists: admin, data: () => ({ role: 'admin' }) }) }) };
        if (name === 'live_discovery_pending') return {
          get: async () => ({ docs: pending ? [{ id: 'pending-1', data: () => pending }] : [] }),
          doc: () => pendingRef,
        };
        return { doc: () => ({ get: async () => ({ exists: false }), set: async () => {} }) };
      },
    },
  };
}

test('review API requires authentication', async () => {
  const handler = createLiveReviewHandler({ getServices: () => services() });
  const res = response();
  await handler({ headers: {}, body: {} }, res);
  assert.equal(res.statusCode, 401);
});

test('review API rejects authenticated non-admin', async () => {
  const handler = createLiveReviewHandler({ getServices: () => services({ uid: 'user-1', admin: false }) });
  const res = response();
  await handler({ headers: { authorization: 'Bearer token' }, body: { operation: 'list' } }, res);
  assert.equal(res.statusCode, 403);
});

test('authorized admin can list private pending records', async () => {
  const handler = createLiveReviewHandler({
    getServices: () => services({
      uid: 'admin-1',
      admin: true,
      pending: { title: 'Official update', reviewStatus: 'pending_review' },
    }),
  });
  const res = response();
  await handler({ headers: { authorization: 'Bearer token' }, body: { operation: 'list' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.records[0].title, 'Official update');
});
