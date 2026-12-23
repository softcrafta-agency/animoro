import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canonicalNewsUrl,
  deduplicateNewsStories,
  enrichStoriesWithAniList,
  fetchRssSources,
  newsFingerprint,
  normalizeNewsTitle,
  parseRssXml,
} from './news-discovery.js';

test('normalizes titles, canonical URLs and story fingerprints', () => {
  assert.equal(normalizeNewsTitle('  Naruto:   Shippuden &amp; Boruto!! '), 'naruto shippuden and boruto');
  assert.equal(
    canonicalNewsUrl('https://Example.COM/story?id=1&utm_source=rss&fbclid=abc#section'),
    'https://example.com/story?id=1'
  );
  assert.equal(
    newsFingerprint({ title: 'New Season!', publisher: 'Studio', animeId: '123', publishedAt: '2026-01-02T10:00:00Z' }),
    newsFingerprint({ title: '  NEW season ', publisher: 'studio', animeId: '123', publishedAt: '2026-01-02T12:00:00Z' })
  );
});

test('deduplicates canonical URLs, normalized titles and fingerprints', () => {
  const stories = deduplicateNewsStories([
    { title: 'New Anime Season!', url: 'https://example.com/story?utm_source=rss', publisher: 'Studio', animeId: '1' },
    { title: 'New Anime Season!', url: 'https://example.com/duplicate', publisher: 'Studio', animeId: '1' },
    { title: 'Another Story', url: 'https://example.com/story', publisher: 'Other', animeId: '2' },
  ]);
  assert.equal(stories.length, 1);
});

test('parses RSS and Atom-style feed entries', () => {
  const rss = parseRssXml(`<?xml version="1.0"?><rss><channel><item>
    <title>Official &amp; Final Announcement</title>
    <link>https://example.com/story?utm_medium=rss</link>
    <pubDate>2026-01-02</pubDate>
    <description>Details</description>
    <media:thumbnail url="https://example.com/news.webp"/>
    <category>Anime News</category>
  </item></channel></rss>`, { id: 'source-1', publisher: 'Example' });
  assert.equal(rss.length, 1);
  assert.equal(rss[0].url, 'https://example.com/story');
  assert.equal(rss[0].publisher, 'Example');
  assert.equal(rss[0].coverImage, 'https://example.com/news.webp');
  assert.deepEqual(rss[0].categories, ['Anime News']);

  const atom = parseRssXml(`<feed><entry><title>Atom story</title><link href="https://example.com/atom"/><updated>2026-01-03</updated></entry></feed>`);
  assert.equal(atom.length, 1);
  assert.equal(atom[0].url, 'https://example.com/atom');
});

test('RSS fetch isolates source failures', async () => {
  const result = await fetchRssSources([
    { id: 'ok', name: 'OK', url: 'https://example.com/feed', enabled: true },
    { id: 'bad', name: 'Bad', url: 'https://example.com/missing', enabled: true },
  ], {
    fetchImpl: async url => {
      if (url.endsWith('/missing')) return { ok: false, status: 404 };
      return { ok: true, text: async () => '<rss><channel><item><title>Story</title><link>https://example.com/story</link></item></channel></rss>' };
    },
  });
  assert.equal(result.stories.length, 1);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].sourceId, 'bad');
});

test('AniList enrichment attaches media metadata', async () => {
  const enriched = await enrichStoriesWithAniList([{ title: 'Naruto - New announcement', url: 'https://example.com/naruto' }], {
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ data: { Media: { id: 20, idMal: 20, title: { romaji: 'Naruto' }, genres: ['Action'] } } }),
    }),
  });
  assert.equal(enriched[0].anilist.id, 20);
  assert.equal(enriched[0].animeId, '20');
});
