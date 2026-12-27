import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getAnimeCanonicalUrl,
  getAnimePath,
  getAnimeSlug,
  isValidAnimeDetailSlug,
  normalizeAnimeSlug,
} from './anime-url.js';

test('anime URL helpers normalize legacy MAL suffixes while preserving configured clean slugs', () => {
  assert.equal(normalizeAnimeSlug('Attack-On-Titan--16498'), 'attack-on-titan');
  assert.equal(getAnimeSlug({ title: 'Provider title', slug: 'manual-title' }), 'manual-title');
  assert.equal(getAnimeSlug({ title: 'Naruto', slug: 'naruto--20' }), 'naruto');
  assert.equal(isValidAnimeDetailSlug('naruto--20'), true);
});

test('anime detail paths and canonical URLs never expose MAL IDs', () => {
  const anime = { title: 'Attack on Titan', slug: 'attack-on-titan--16498', malId: 16498 };

  assert.equal(getAnimePath(anime), '/anime/attack-on-titan');
  assert.equal(getAnimeCanonicalUrl(anime), 'https://www.animoro.in/anime/attack-on-titan');
});
