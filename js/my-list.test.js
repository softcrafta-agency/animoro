import assert from 'node:assert/strict';
import test from 'node:test';
import { buildArticleRecord, buildListRecord, getListKey } from './my-list.js';

test('anime library records keep only display metadata and no watch-tracking fields', () => {
  const record = buildListRecord({
    kind: 'anime',
    slug: 'frieren--52991',
    title: "Frieren: Beyond Journey's End",
    coverImage: 'https://images.example.test/frieren.jpg',
    rating: 9.3,
    releaseYear: '2023',
    genres: ['Adventure', 'Fantasy'],
    episodes: 28,
    watchStatus: 'watching',
    episodesWatched: 12,
  });

  assert.equal(getListKey(record), 'anime:frieren--52991');
  assert.equal(record.rating, 9.3);
  assert.equal(record.releaseYear, '2023');
  assert.equal('watchStatus' in record, false);
  assert.equal('episodesWatched' in record, false);
  assert.equal('episodes' in record, false);
});

test('article library records use the canonical path and omit complete content and supplied URLs', () => {
  const record = buildArticleRecord({
    slug: 'reading-guide',
    title: 'A Reading Guide',
    excerpt: 'A concise summary.',
    category: 'Guides',
    coverImage: 'https://images.example.test/guide.jpg',
    publishedAt: '2026-05-01T00:00:00.000Z',
    readingTime: 5,
    content: '<p>Private article content must not be copied.</p>',
    url: 'https://example.invalid/wrong-path',
  });

  assert.equal(record.path, '/blog/reading-guide');
  assert.deepEqual(record.categories, ['Guides']);
  assert.equal(record.readingTime, 5);
  assert.equal('content' in record, false);
  assert.equal('url' in record, false);
});
