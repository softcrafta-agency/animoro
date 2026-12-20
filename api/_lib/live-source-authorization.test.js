import assert from 'node:assert/strict';
import test from 'node:test';
import { authorizeLiveSourceSynchronization } from './live-source-authorization.js';

test('source synchronization rejects unauthenticated requests', () => {
  const result = authorizeLiveSourceSynchronization({ authorization: { authorized: false, status: 401 }, sourceWriteAllowed: true });
  assert.equal(result.authorized, false);
  assert.equal(result.status, 401);
});

test('source synchronization requires an admin role', () => {
  const result = authorizeLiveSourceSynchronization({
    authorization: { authorized: true, role: 'editor', uid: 'editor-1' },
    sourceWriteAllowed: true,
  });
  assert.equal(result.authorized, false);
  assert.equal(result.status, 403);
});

test('source synchronization allows enabled admin requests and cron only when enabled', () => {
  assert.equal(authorizeLiveSourceSynchronization({
    authorization: { authorized: true, role: 'admin', uid: 'admin-1' },
    sourceWriteAllowed: true,
  }).authorized, true);
  assert.equal(authorizeLiveSourceSynchronization({ isCron: true, sourceWriteAllowed: false }).authorized, false);
  assert.equal(authorizeLiveSourceSynchronization({ isCron: true, sourceWriteAllowed: true }).authorized, true);
});
