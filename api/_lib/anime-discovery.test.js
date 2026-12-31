import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  getDiscoveryCanonical,
  getDiscoveryPage,
  getDiscoveryPageCount,
} from './anime-discovery.js';

test('discovery pagination accepts only bounded positive page values', () => {
  assert.equal(getDiscoveryPage({ url: '/anime/genre/action', query: {} }), 1);
  assert.equal(getDiscoveryPage({ url: '/anime/genre/action?page=3', query: {} }), 3);
  assert.equal(getDiscoveryPage({ url: '/anime/genre/action?page=0', query: {} }), null);
  assert.equal(getDiscoveryPage({ url: '/anime/genre/action?page=-1', query: {} }), null);
  assert.equal(getDiscoveryPage({ url: '/anime/genre/action?page=20001', query: {} }), null);
});

test('discovery canonicals keep page one canonical and use unique paginated URLs', () => {
  const definition = { canonical: 'https://www.animoro.in/anime/genre/action' };
  assert.equal(getDiscoveryCanonical(definition, 1), definition.canonical);
  assert.equal(getDiscoveryCanonical(definition, 2), `${definition.canonical}?page=2`);
});

test('discovery page counts use source pagination and avoid infinite crawling', () => {
  assert.equal(getDiscoveryPageCount({ pagination: { last_visible_page: 8 } }), 8);
  assert.equal(getDiscoveryPageCount({ pagination: { last_page: 4 } }), 4);
  assert.equal(getDiscoveryPageCount({}), 1);
});

test('canonical discovery responses declare index and unknown-query variants declare noindex', async () => {
  const source = await readFile(new URL('./anime-discovery.js', import.meta.url), 'utf8');
  assert.match(source, /setMeta\(html, 'name', 'robots', hasUnknownQuery \? 'noindex, follow' : 'index, follow'\)/);
  assert.match(source, /setHeader\('X-Robots-Tag', hasUnknownQuery \? 'noindex, follow' : 'index, follow'\)/);
});
