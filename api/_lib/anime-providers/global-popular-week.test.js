import assert from 'node:assert/strict';
import test from 'node:test';
import { AnimeCache } from './anime-cache.js';
import {
  createGlobalPopularWeekService,
  getUtcWeekKey,
} from './global-popular-week.js';

test('global popular week uses UTC Monday week keys', () => {
  assert.equal(getUtcWeekKey(new Date('2026-12-21T12:00:00.000Z')), '2026-12-21');
  assert.equal(getUtcWeekKey(new Date('2026-12-27T12:00:00.000Z')), '2026-12-21');
  assert.equal(getUtcWeekKey(new Date('2026-12-28T12:00:00.000Z')), '2026-12-28');
});

test('global popular week caches a provider snapshot and refreshes for a new week', async () => {
  let calls = 0;
  const animeService = {
    async trending(params) {
      calls += 1;
      return {
        items: [{ malId: calls, title: `Popular ${calls}`, source: 'anilist' }],
        source: 'anilist',
      };
    },
  };
  const cache = new AnimeCache();
  const service = createGlobalPopularWeekService({
    animeService,
    cache,
    ttlMs: 1000,
  });

  const first = await service.get({ now: new Date('2026-12-21T12:00:00.000Z') });
  const cached = await service.get({ now: new Date('2026-12-21T13:00:00.000Z') });
  assert.equal(calls, 1);
  assert.equal(first.cached, false);
  assert.equal(cached.cached, true);

  const nextWeek = await service.get({ now: new Date('2026-12-28T12:00:00.000Z') });
  assert.equal(calls, 2);
  assert.equal(nextWeek.weekKey, '2026-12-28');
});

test('global popular week safely returns the latest prior cached week after provider failure', async () => {
  const cache = new AnimeCache();
  const animeService = {
    async trending(params) {
      if (params.weekKey === '2026-12-21') {
        return { items: [{ malId: 20, title: 'Naruto' }], source: 'anilist' };
      }
      throw new Error('Providers unavailable');
    },
  };
  const service = createGlobalPopularWeekService({ animeService, cache, ttlMs: 1000 });

  await service.get({ now: new Date('2026-12-21T12:00:00.000Z') });
  const fallback = await service.get({ now: new Date('2026-12-28T12:00:00.000Z') });

  assert.equal(fallback.cached, true);
  assert.equal(fallback.stale, true);
  assert.equal(fallback.fallbackWeekKey, '2026-12-21');
  assert.equal(fallback.items[0].title, 'Naruto');
});
