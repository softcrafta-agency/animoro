import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('Admin Articles query loads the whole collection and does not hide drafts', async () => {
  const source = await readFile(new URL('./admin-posts.js', import.meta.url), 'utf8');
  assert.match(source, /query\(collection\(db, 'posts'\)\)/);
  assert.doesNotMatch(source, /query\(collection\(db, 'posts'\),\s*where\('status'/);
  assert.doesNotMatch(source, /orderBy\('createdAt'/);
  assert.match(source, /await verifyAdminStatus\(user\)/);
  assert.match(source, /getAdminPostsLoadError\(error\)/);
  assert.match(source, /Firestore Permission Denied/);
  assert.match(source, /admins\/\{uid\}/);
});

test('Admin authentication requires an admin document and does not use email or UID bypasses', async () => {
  const source = await readFile(new URL('./auth.js', import.meta.url), 'utf8');
  assert.match(source, /getDocFromServer/);
  assert.match(source, /doc\(db, 'admins', user\.uid\)/);
  assert.match(source, /EXPECTED_FIREBASE_PROJECT_ID/);
  assert.doesNotMatch(source, /X5WFM4C88cecVqry3wr4luIIVAv1/);
  assert.doesNotMatch(source, /softcrafta@gmail\.com/);
  assert.doesNotMatch(source, /ensureAdminRecord/);
});
