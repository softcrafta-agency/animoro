import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { calculateAdminPostStats } from './admin-posts-core.js';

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

test('Admin authentication follows Firestore admin and super-admin authorization rules', async () => {
  const source = await readFile(new URL('./auth.js', import.meta.url), 'utf8');
  assert.match(source, /getDocFromServer/);
  assert.match(source, /doc\(db, 'admins', user\.uid\)/);
  assert.match(source, /EXPECTED_FIREBASE_PROJECT_ID/);
  assert.match(source, /emailVerified: user\.emailVerified/);
  const core = await readFile(new URL('./admin-auth-core.js', import.meta.url), 'utf8');
  assert.match(core, /X5WFM4C88cecVqry3wr4luIIVAv1/);
  assert.match(core, /softcrafta@gmail\.com/);
  assert.doesNotMatch(source, /ensureAdminRecord/);
});

test('Admin article dashboard statistics are calculated from the loaded Firestore records', () => {
  assert.deepEqual(calculateAdminPostStats([
    { status: 'published', views: 12, featured: true },
    { status: 'draft', views: '3', featured: false },
    { status: 'scheduled', views: 0 },
  ]), {
    total: 3,
    published: 1,
    draft: 1,
    featured: 1,
    totalViews: 15,
  });
});
