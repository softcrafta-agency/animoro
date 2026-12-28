import assert from 'node:assert/strict';
import test from 'node:test';
import { buildArticleDiscoveryModel } from './article-discovery.js';

test('best 2026 discovery is limited to published 2026 posts and deduplicates slugs', () => {
  const ranked = buildArticleDiscoveryModel({
    now: new Date('2026-12-28T00:00:00.000Z'),
    mode: 'best',
    eligibleYear: 2026,
    posts: [
      { slug: 'one', status: 'published', title: 'One', publishedAt: '2026-05-01T00:00:00.000Z', views: 100 },
      { slug: 'one', status: 'published', title: 'Duplicate', publishedAt: '2026-06-01T00:00:00.000Z', views: 500 },
      { slug: 'two', status: 'published', title: 'Two', publishedAt: '2025-12-01T00:00:00.000Z', views: 900 },
      { slug: 'draft', status: 'draft', title: 'Draft', publishedAt: '2026-12-01T00:00:00.000Z', views: 1000 },
    ],
    events: [],
  });
  assert.deepEqual(ranked.map(post => post.slug), ['one']);
});

test('hidden gems stay empty unless explicit quality and editorial verification exist', () => {
  const ranked = buildArticleDiscoveryModel({
    now: new Date('2026-12-28T00:00:00.000Z'),
    mode: 'hidden-gems',
    posts: [
      {
        slug: 'gem',
        status: 'published',
        title: 'Gem',
        publishedAt: '2026-06-01T00:00:00.000Z',
        qualityScore: 90,
        completenessScore: 80,
        accuracyScore: 90,
        editorialVerified: true,
        views: 20,
      },
      {
        slug: 'unverified',
        status: 'published',
        title: 'Unverified',
        publishedAt: '2026-06-01T00:00:00.000Z',
        qualityScore: 90,
        completenessScore: 80,
        views: 10,
      },
    ],
    events: [],
  });
  assert.deepEqual(ranked.map(post => post.slug), ['gem']);
});

test('trending combines recent article analytics with prior-period growth', () => {
  const now = new Date('2026-12-28T00:00:00.000Z');
  const ranked = buildArticleDiscoveryModel({
    now,
    mode: 'trending',
    posts: [
      { slug: 'old', status: 'published', title: 'Old', publishedAt: '2026-01-01T00:00:00.000Z', views: 1000 },
      { slug: 'new', status: 'published', title: 'New', publishedAt: '2026-12-20T00:00:00.000Z', views: 100 },
    ],
    events: [
      { eventType: 'page_view', articleSlug: 'old', timestamp: new Date('2026-12-20T00:00:00.000Z') },
      ...Array.from({ length: 20 }, () => ({
        eventType: 'page_view',
        articleSlug: 'new',
        timestamp: new Date('2026-12-20T00:00:00.000Z'),
      })),
    ],
  });
  assert.equal(ranked[0].slug, 'new');
});
