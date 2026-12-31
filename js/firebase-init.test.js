import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('Firebase initialization does not start third-party analytics before consent', async () => {
  const source = await readFile(new URL('./firebase-init.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /firebase\/analytics|initializeAnalytics/);
});
