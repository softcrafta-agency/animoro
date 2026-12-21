import { AnimeCache } from './anime-cache.js';

export const GLOBAL_POPULAR_WEEK_CACHE_MS = 7 * 24 * 60 * 60 * 1000;

export function getUtcWeekKey(date = new Date()) {
  const current = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  current.setUTCDate(current.getUTCDate() - ((current.getUTCDay() + 6) % 7));
  return current.toISOString().slice(0, 10);
}

export function createGlobalPopularWeekService({
  animeService,
  cache = new AnimeCache(),
  ttlMs = GLOBAL_POPULAR_WEEK_CACHE_MS,
} = {}) {
  if (!animeService) throw new TypeError('Anime service is required.');

  return {
    async get({ now = new Date(), page = 1, limit = 20 } = {}) {
      const weekKey = getUtcWeekKey(now);
      const cacheKey = `global-popular-week:${weekKey}`;
      try {
        const result = await cache.getOrLoad(cacheKey, () =>
          animeService.trending({ page, limit, weekKey }), ttlMs, ttlMs);
        return {
          ...result.value,
          cached: result.cached,
          stale: result.stale,
          weekKey,
          fallbackWeekKey: result.stale ? weekKey : '',
          label: 'Most Popular This Week',
        };
      } catch (error) {
        const priorKeys = [...cache.entries.keys()]
          .filter(key => key.startsWith('global-popular-week:') && key !== cacheKey)
          .sort()
          .reverse();
        for (const priorKey of priorKeys) {
          const entry = cache.entries.get(priorKey);
          if (!entry?.value) continue;
          return {
            ...entry.value,
            cached: true,
            stale: true,
            weekKey,
            fallbackWeekKey: priorKey.slice('global-popular-week:'.length),
            label: 'Most Popular This Week',
          };
        }
        throw error;
      }
    },
  };
}
