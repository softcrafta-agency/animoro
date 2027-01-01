import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getDiscoveryCacheKey,
  isDiscoveryCacheFresh,
  rankArticles,
} from './discovery-ranking.js';

test('article ranking only ranks published, deduplicated articles', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const ranked = rankArticles([
    {
      slug: 'a',
      status: 'published',
      title: 'A',
      publishedAt: '2026-11-01T00:00:00.000Z',
      qualityScore: 90,
      completenessScore: 85,
      accuracyScore: 95,
      editorialVerified: true,
      views: 100,
      recentViews: 20,
    },
    {
      slug: 'a',
      status: 'published',
      title: 'Duplicate',
      publishedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      slug: 'draft',
      status: 'draft',
      title: 'Draft',
      publishedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      slug: 'private',
      status: 'published',
      private: true,
      title: 'Private',
      publishedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      slug: 'unlisted',
      status: 'published',
      isPublic: false,
      title: 'Unlisted',
      publishedAt: '2026-11-01T00:00:00.000Z',
    },
  ], { mode: 'best', now });

  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].slug, 'a');
  assert.equal(ranked[0].discoveryRank, 1);
});

test('hidden gems require verified quality and completeness and prefer lower comparative exposure', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const ranked = rankArticles([
    {
      slug: 'verified-gem',
      status: 'published',
      title: 'Verified Gem',
      publishedAt: '2026-09-01T00:00:00.000Z',
      qualityScore: 90,
      completenessScore: 80,
      accuracyScore: 90,
      editorialVerified: true,
      views: 20,
    },
    {
      slug: 'low-quality',
      status: 'published',
      title: 'Low Quality',
      publishedAt: '2026-09-01T00:00:00.000Z',
      qualityScore: 40,
      completenessScore: 40,
      editorialVerified: true,
      views: 10,
    },
  ], { mode: 'hidden-gems', now });

  assert.deepEqual(ranked.map(article => article.slug), ['verified-gem']);
  assert.equal(ranked[0].discoveryReason, 'Quality and low comparative exposure');
});

test('trending uses recent views and growth rather than lifetime views alone', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const ranked = rankArticles([
    {
      slug: 'old-popular',
      status: 'published',
      title: 'Old Popular',
      publishedAt: '2026-01-01T00:00:00.000Z',
      views: 10000,
      recentViews: 20,
      viewGrowth: 5,
      impressions: 100,
      ctr: 1,
    },
    {
      slug: 'new-trending',
      status: 'published',
      title: 'New Trending',
      publishedAt: '2026-12-20T00:00:00.000Z',
      views: 200,
      recentViews: 180,
      viewGrowth: 500,
      impressions: 1000,
      ctr: 8,
    },
  ], { mode: 'trending', now });

  assert.equal(ranked[0].slug, 'new-trending');
});

test('editorial overrides can include or exclude articles', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const articles = [
    { slug: 'excluded', status: 'published', title: 'Excluded', publishedAt: '2026-12-01T00:00:00.000Z' },
    { slug: 'included', status: 'published', title: 'Included', publishedAt: '2026-12-01T00:00:00.000Z' },
  ];
  const ranked = rankArticles(articles, {
    mode: 'trending',
    now,
    editorialOverrides: new Map([
      ['slug:excluded', { excluded: true }],
      ['slug:included', { included: true }],
    ]),
  });

  assert.deepEqual(ranked.map(article => article.slug), ['included']);
});

test('cache keys and freshness are separate and reproducible', () => {
  assert.equal(getDiscoveryCacheKey('article', 'Hidden Gems'), 'discovery_article_hidden-gems');
  assert.throws(() => getDiscoveryCacheKey('unknown', 'best'), /A discovery system/);
  assert.equal(isDiscoveryCacheFresh({
    fetchedAt: '2026-12-28T12:00:00.000Z',
    items: [{ slug: 'one' }],
  }, Date.parse('2026-12-28T15:00:00.000Z'), 6 * 60 * 60 * 1000), true);
});
