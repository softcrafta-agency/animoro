import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveSourceManagementHandler } from './live-source-management-handler.js';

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

function firestoreFor(doc = null, adminUid = null) {
  const ref = {
    get: async () => doc ? { exists: true, id: doc.id, data: () => doc.data } : { exists: false },
    set: async () => {},
  };
  return {
    collection(name) {
      if (name === 'admins') return {
        doc: uid => ({
          get: async () => ({ exists: uid === adminUid, data: () => ({ role: 'admin' }) }),
        }),
      };
      if (name === 'live_official_sources') return {
        doc: () => ref,
        orderBy: () => ({ get: async () => ({ docs: doc ? [{ id: doc.id, data: () => doc.data }] : [] }) }),
      };
    },
  };
}

test('source management rejects unauthenticated requests', async () => {
  const handler = createLiveSourceManagementHandler({ getServices: () => ({ auth: {}, firestore: firestoreFor() }) });
  const res = response();
  await handler({ headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 401);
});

test('source management rejects authenticated non-admin requests', async () => {
  const handler = createLiveSourceManagementHandler({
    getServices: () => ({
      auth: { verifyIdToken: async () => ({ uid: 'user-1' }) },
      firestore: firestoreFor(),
    }),
  });
  const res = response();
  await handler({ headers: { authorization: 'Bearer token' }, query: {} }, res);
  assert.equal(res.statusCode, 403);
});

test('authorized admin can list private sources', async () => {
  const handler = createLiveSourceManagementHandler({
    getServices: () => ({
      auth: { verifyIdToken: async () => ({ uid: 'X5WFM4C88cecVqry3wr4luIIVAv1' }) },
      firestore: firestoreFor({ id: 'source-1', data: { name: 'Official' } }, 'X5WFM4C88cecVqry3wr4luIIVAv1'),
    }),
  });
  const res = response();
  await handler({ headers: { authorization: 'Bearer token' }, query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.payload.sources[0].id, 'source-1');
});

test('create rejects malformed source URLs', async () => {
  const handler = createLiveSourceManagementHandler({
    getServices: () => ({
      auth: { verifyIdToken: async () => ({ uid: 'X5WFM4C88cecVqry3wr4luIIVAv1' }) },
      firestore: firestoreFor(null, 'X5WFM4C88cecVqry3wr4luIIVAv1'),
    }),
  });
  const res = response();
  await handler({
    headers: { authorization: 'Bearer token' },
    body: { operation: 'create', id: 'source-1', name: 'Official', url: 'ftp://official.example/feed', officialWebsite: 'https://official.example', allowedHosts: ['official.example'] },
  }, res);
  assert.equal(res.statusCode, 400);
});
