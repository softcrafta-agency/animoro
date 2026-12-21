import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('Live and news scheduled automation use independent Vercel Cron routes', async () => {
  const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));

  assert.deepEqual(vercel.crons, [
    { path: '/api/analytics?service=live-discovery', schedule: '0 */6 * * *' },
    { path: '/api/analytics?service=news-automation', schedule: '0 1 * * *' },
  ]);
});
