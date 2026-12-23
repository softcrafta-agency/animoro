import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('anime rating badges have transparent backgrounds and retain readable star styling', async () => {
  const css = await readFile(new URL('../css/animoro.css', import.meta.url), 'utf8');
  const scoreStyle = css.match(/\.score\s*\{([^}]+)\}/)?.[1] || '';
  const posterScoreStyle = css.match(/\.poster-badge\.score\s*\{([^}]+)\}/)?.[1] || '';

  assert.match(scoreStyle, /background:\s*transparent/);
  assert.match(scoreStyle, /color:\s*#fff/i);
  assert.match(posterScoreStyle, /background:\s*transparent/);
  assert.match(posterScoreStyle, /color:\s*#fff/i);
  assert.match(css, /\.poster-badge\.score svg\s*\{[^}]*fill:\s*var\(--color-primary-light\)/);
});
