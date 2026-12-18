import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('Vercel Cron is configured through the existing analytics function', async () => {
  const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
  const cron = vercel.crons?.find(item => item.path === '/api/analytics');
  assert.ok(cron);
  assert.equal(cron.schedule, '*/30 * * * *');
  assert.equal(cron.path, '/api/analytics');

  const apiFiles = (await import('node:fs/promises').then(fs => fs.readdir(new URL('../../api/', import.meta.url))))
    .filter(name => /\.(?:js|mjs|ts)$/.test(name) && !name.startsWith('_'));
  assert.equal(apiFiles.length, 12);
});

test('published news posts remain in existing homepage, search and sitemap surfaces', async () => {
  const home = await readFile(new URL('../../js/home.js', import.meta.url), 'utf8');
  const search = await readFile(new URL('../../js/search.js', import.meta.url), 'utf8');
  const sitemap = await readFile(new URL('../../api/_lib/sitemap.js', import.meta.url), 'utf8');
  assert.match(home, /postsInCategory\(posts, 'Anime News'\)/);
  assert.match(search, /where\('status', '==', 'published'\)/);
  assert.match(sitemap, /status.*published/);
});
