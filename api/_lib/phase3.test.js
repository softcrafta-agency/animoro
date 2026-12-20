import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('existing Vercel Cron jobs and schedules are preserved', async () => {
  const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(vercel.crons, [
    { path: '/api/analytics', schedule: '0 0 * * *' },
  ]);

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

test('News automation queue uses the existing Animoro admin theme tokens', async () => {
  const css = await readFile(new URL('../../css/admin.css', import.meta.url), 'utf8');
  const styles = css.slice(css.indexOf('/* ANIMORO NEWS AUTOMATION */'));
  assert.match(styles, /\.news-automation-card\s*\{[^}]*background:\s*var\(--bg-surface\)/);
  assert.match(styles, /\.news-automation-dialog\s*\{[^}]*color:\s*var\(--text-primary\)/);
  assert.doesNotMatch(styles, /\.news-automation-card\s*\{[^}]*background:\s*#fff/);
});
