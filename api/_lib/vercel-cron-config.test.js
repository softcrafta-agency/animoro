import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('Vercel Hobby cron jobs run daily and keep their existing API paths', async () => {
  const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));

  assert.deepEqual(vercel.crons, [
    { path: '/api/analytics', schedule: '0 0 * * *' },
    { path: '/api/analytics?service=live-discovery&sync=1', schedule: '0 0 * * *' },
  ]);
});
