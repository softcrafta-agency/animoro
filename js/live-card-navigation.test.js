import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { getLiveEventDetailUrl } from './live-card-navigation-core.js';

const root = new URL('../', import.meta.url);
const [liveJs, liveHtml] = await Promise.all([
  readFile(new URL('js/live.js', root), 'utf8'),
  readFile(new URL('live.html', root), 'utf8'),
]);

test('Live event cards include internal detail links and keyboard navigation', () => {
  assert.match(liveJs, /data-event-card="\$\{escapeHtml\(detailUrl\)\}"/);
  assert.match(liveJs, /bindEventCardNavigation\(grid\)/);
  assert.match(liveJs, /event\.key === 'Enter' \|\| event\.key === ' '/);
  assert.match(liveJs, /window\.location\.assign\(card\.dataset\.eventCard\)/);
});

test('Historical event detail slugs are loaded from the public seed', () => {
  assert.match(liveJs, /seed\.find\(item => item\.slug === eventSlug\)/);
  assert.match(liveJs, /bannerUrl: seedEvent\.bannerUrl \|\| seedEvent\.coverImageUrl \|\| ''/);
});

test('Live detail pages include core event sections and unavailable states', () => {
  assert.match(liveJs, /Event information/);
  assert.match(liveJs, /<h2>Schedule<\/h2>/);
  assert.match(liveJs, /Official YouTube trailer/);
  assert.match(liveJs, /Schedule information is not available/);
  assert.match(liveJs, /Official YouTube trailer information is not available/);
});

test('Live detail route uses the server-rendered event route', async () => {
  const vercel = JSON.parse(await readFile(new URL('vercel.json', root), 'utf8'));
  assert.ok(vercel.rewrites.some(rewrite =>
    rewrite.source === '/live/:slug*' &&
    rewrite.destination === '/api/analytics?service=live-event-page&slug=:slug*'
  ));
});

test('Live detail URLs are built only for valid slugs', () => {
  assert.equal(getLiveEventDetailUrl({ slug: 'jump-festa-2027' }), '/live/jump-festa-2027');
  assert.equal(getLiveEventDetailUrl({ slug: 'Jump Festa 2027' }), '');
  assert.equal(getLiveEventDetailUrl({ slug: '' }), '');
});

