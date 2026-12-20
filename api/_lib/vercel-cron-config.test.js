import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('one daily Vercel Cron runs combined scheduled automation', async () => {
  const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));

  assert.deepEqual(vercel.crons, [
    { path: '/api/analytics', schedule: '0 0 * * *' },
  ]);
});
