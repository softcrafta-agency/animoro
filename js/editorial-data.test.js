import assert from 'node:assert/strict';
import test from 'node:test';
import { isPublicPost, requireConfiguredFirestore } from './editorial-data.js';

test('published article loading reports missing Firebase configuration instead of an empty success', () => {
  assert.throws(
    () => requireConfiguredFirestore({ isConfigured: false, db: null }),
    /Firebase is not configured/
  );
  assert.throws(
    () => requireConfiguredFirestore({ isConfigured: true, db: null }),
    /Firebase is not configured/
  );
});

test('public article filtering excludes non-public and deleted posts', () => {
  assert.equal(isPublicPost({ status: 'published' }), true);
  assert.equal(isPublicPost({ status: 'draft' }), false);
  assert.equal(isPublicPost({ status: 'published', deleted: true }), false);
  assert.equal(isPublicPost({ status: 'published', isPrivate: true }), false);
  assert.equal(isPublicPost({ status: 'published', visibility: 'private' }), false);
  assert.equal(isPublicPost({ status: 'published', public: false }), false);
  assert.equal(isPublicPost({ status: 'published', deletedAt: new Date() }), false);
});
