import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateRegionalAnimeRanking,
  deduplicateRegionalItems,
  createRegionalRankingService,
} from './regional-ranking.js';
import { AnimeCache } from './anime-cache.js';

test('regional ranking is estimated, recent, and separate from global popularity', () => {
  const now = new Date('2026-12-23T00:00:00Z');
  const ranked = calculateRegionalAnimeRanking({
    region: 'IN',
    now,
    limit: 10,
    analyticsItems: [
      { animeId: 'mal:1', slug: 'current-series--1', views: 100 },
      { animeId: 'mal:2', slug: 'classic-series--2', views: 10 },
    ],
    items: [
      { malId: 1, anilistId: 101, title: 'Current Series', status: 'airing', releaseYear: '2026', rating: 8.4, popularity: 1000, source: 'anilist' },
      { malId: 2, anilistId: 102, title: 'Classic Series', status: 'completed', releaseYear: '2002', rating: 9.2, popularity: 500000, source: 'anilist' },
    ],
  });

  assert.equal(ranked[0].malId, 1);
  assert.equal(ranked[0].estimatedRegion, 'IN');
  assert.equal(ranked[0].estimatedRegionalViews, 100);
  assert.equal(ranked[1].malId, 2);
  assert.notEqual(ranked[0].estimatedRankingScore, ranked[1].estimatedRankingScore);
});

test('duplicate regional identities are removed once by MAL or AniList identity', () => {
  const items = deduplicateRegionalItems([
    { malId: 1, anilistId: 101, title: 'First', slug: 'first--1' },
    { malId: 1, anilistId: 101, title: 'Duplicate', slug: 'duplicate--1' },
    { malId: null, anilistId: 202, title: 'AniList Only', slug: 'anilist-only' },
  ]);

  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'First');
  assert.equal(items[1].title, 'AniList Only');
});

test('regional ranking preserves stale cache data after provider failure', async () => {
  let providerCalls = 0;
  let analyticsCalls = 0;
  const animeService = {
    async trending() {
      providerCalls += 1;
      if (providerCalls > 1) throw new Error('provider unavailable');
      return {
        source: 'anilist',
        items: [
          { malId: 1, title: 'Fresh Series', status: 'airing', releaseYear: '2026', rating: 8.2, popularity: 50000, source: 'anilist' },
        ],
      };
    },
  };
  const service = createRegionalRankingService({
    animeService,
    cache: new AnimeCache(),
    ttlMs: 1000,
    loadAnalytics: async () => {
      analyticsCalls += 1;
      return { items: [{ animeId: 'mal:1', views: 25 }], lastUpdatedAt: '2026-12-23T00:00:00Z', complete: true };
    },
    now: () => new Date('2026-12-23T00:00:00Z'),
  });

  const fresh = await service.get({ region: 'IN', limit: 20 });
  assert.equal(fresh.items[0].malId, 1);
  assert.equal(fresh.cached, false);

  const cached = await service.get({ region: 'IN', limit: 20 });
  assert.equal(cached.cached, true);
  assert.equal(providerCalls, 1);

  await new Promise(resolve => setTimeout(resolve, 1100));
  const stale = await service.get({ region: 'IN', limit: 20 });
  assert.equal(stale.items[0].malId, 1);
  assert.equal(stale.cached, true);
  assert.equal(stale.stale, true);
  assert.equal(providerCalls, 2);
  assert.equal(analyticsCalls, 1);
});
