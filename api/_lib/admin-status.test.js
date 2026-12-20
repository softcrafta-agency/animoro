import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminStatusHandler, isServerSuperAdmin } from './admin-status.js';

function response() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('admin status trusts verified token and server-controlled admin document', async () => {
  const services = {
    auth: { verifyIdToken: async () => ({ uid: 'document-admin', email: 'admin@example.com' }) },
    firestore: { collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => ({ role: 'admin' }) }) }) }) },
  };
  const res = response();
  await createAdminStatusHandler({ getServices: () => services })({
    headers: { authorization: 'Bearer valid-token' },
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.authorized, true);
});

test('admin status denies unregistered users', async () => {
  const services = {
    auth: { verifyIdToken: async () => ({ uid: 'unknown', email: 'unknown@example.com' }) },
    firestore: { collection: () => ({ doc: () => ({ get: async () => ({ exists: false }) }) }) },
  };
  const res = response();
  await createAdminStatusHandler({ getServices: () => services })({
    headers: { authorization: 'Bearer valid-token' },
  }, res);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.authorized, false);
});

test('email-based super-admin access requires a verified email claim', () => {
  const token = { uid: 'email-user', email: 'SOFTCRAFTA@gmail.com' };
  assert.equal(isServerSuperAdmin(token, {}), false);
  assert.equal(isServerSuperAdmin({ ...token, email_verified: true }, {}), true);
  assert.equal(isServerSuperAdmin({ uid: 'X5WFM4C88cecVqry3wr4luIIVAv1' }, {}), true);
});
