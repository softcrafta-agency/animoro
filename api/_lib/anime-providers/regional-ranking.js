import { AnimeCache } from './anime-cache.js';

export const REGIONAL_RANKING_CACHE_MS = 30 * 60 * 1000;

export function deduplicateRegionalItems(items) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter(item => {
    if (!item || typeof item !== 'object') return false;
    const malId = Number(item.malId);
    const anilistId = Number(item.anilistId);
    const key = Number.isInteger(malId) && malId > 0
      ? `mal:${malId}`
      : Number.isInteger(anilistId) && anilistId > 0
        ? `anilist:${anilistId}`
        : item.slug
          ? `slug:${String(item.slug).toLowerCase()}`
          : '';
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function providerPopularitySignal(item) {
  const popularity = Number(item?.popularity);
  if (!Number.isFinite(popularity) || popularity <= 0) return 0;
  if (item?.source === 'jikan' || item?.source === 'tenrai') {
    return 100 / (1 + Math.log10(1 + popularity));
  }
  return Math.min(100, 100 * Math.log10(1 + popularity) / 6);
}

function providerTrendSignal(rank) {
  return rank <= 0 ? 0 : 100 / (1 + Math.log10(1 + rank));
}

function ratingSignal(item) {
  const rating = Number(item?.rating ?? item?.score);
  if (!Number.isFinite(rating) || rating <= 0) return 0;
  const normalized = rating > 10 ? rating / 10 : rating;
  return Math.max(0, Math.min(100, (normalized / 10) * 100));
}

function recencySignal(item, now) {
  const year = Number(item?.releaseYear || item?.year);
  if (!Number.isInteger(year) || year < 1900) return 0;
  const currentYear = now.getUTCFullYear();
  const age = currentYear - year;
  if (age <= 0) return 100;
  if (age === 1) return 80;
  if (age === 2) return 55;
  if (age <= 4) return 30;
  if (age <= 7) return 15;
  return 5;
}

function airingSignal(item) {
  return String(item?.status || '').toLowerCase() === 'airing' ? 100 : 0;
}

export function calculateRegionalAnimeRanking({
  items,
  analyticsItems = [],
  region = 'IN',
  now = new Date(),
  limit = 20,
} = {}) {
  const analyticsViews = new Map();
  for (const item of (Array.isArray(analyticsItems) ? analyticsItems : [])) {
    const malMatch = /^mal:(\d+)$/.exec(String(item?.animeId || ''));
    const key = malMatch ? `mal:${malMatch[1]}`
      : item?.slug ? `slug:${String(item.slug).toLowerCase()}` : '';
    if (!key) continue;
    analyticsViews.set(key, (analyticsViews.get(key) || 0) + Number(item?.views || 0));
  }
  const maxAnalyticsViews = Math.max(1, ...analyticsViews.values());
  const unique = deduplicateRegionalItems(items);

  const ranked = unique.map((item, index) => {
    const malId = Number(item.malId);
    const analyticsKey = Number.isInteger(malId) && malId > 0
      ? `mal:${malId}`
      : item.slug ? `slug:${String(item.slug).toLowerCase()}` : '';
    const views = analyticsViews.get(analyticsKey) || 0;

    const score =
      providerTrendSignal(index + 1) * 0.34 +
      providerPopularitySignal(item) * 0.24 +
      ratingSignal(item) * 0.10 +
      recencySignal(item, now) * 0.12 +
      airingSignal(item) * 0.08 +
      (views > 0 ? 100 * views / maxAnalyticsViews : 0) * 0.12;

    return {
      ...item,
      estimatedRegion: region,
      estimatedRankingScore: Number(score.toFixed(4)),
      estimatedRegionalViews: views,
    };
  }).sort((left, right) =>
    right.estimatedRankingScore - left.estimatedRankingScore ||
    String(left.title || '').localeCompare(String(right.title || ''), 'en', { sensitivity: 'base' })
  ).slice(0, Math.max(0, Math.min(100, Number(limit) || 20)));

  return ranked;
}

export function createRegionalRankingService({
  animeService,
  cache = new AnimeCache(),
  ttlMs = REGIONAL_RANKING_CACHE_MS,
  loadAnalytics = async () => ({ items: [], lastUpdatedAt: null, complete: false }),
  now = () => new Date(),
} = {}) {
  if (!animeService) throw new TypeError('Anime service is required.');

  return {
    async get({ region = 'IN', page = 1, limit = 20 } = {}) {
      const current = now();
      const weekKey = current.toISOString().slice(0, 10);
      const normalizedRegion = String(region || 'IN').trim().toUpperCase() === 'IN' ? 'IN' : 'GLOBAL';
      const cacheKey = `regional-trending:${normalizedRegion}:${weekKey}`;
      const result = await cache.getOrLoad(cacheKey, async () => {
        const provider = await animeService.trending({ page: 1, limit: Math.max(limit, 50) });
        const analytics = await loadAnalytics().catch(() => ({
          items: [],
          lastUpdatedAt: null,
          complete: false,
        }));
        const items = calculateRegionalAnimeRanking({
          items: provider.items || [],
          analyticsItems: analytics.items || [],
          region: normalizedRegion,
          now: current,
          limit,
        });
        return {
          items,
          source: provider.source || 'providers',
          analyticsSource: analytics.items?.length
            ? 'Animoro consented detail-page analytics'
            : 'Provider popularity and recent airing signals',
          lastUpdatedAt: analytics.lastUpdatedAt || current.toISOString(),
          methodology: [
            'Estimated popularity for India; this is not provider-native Indian regional data.',
            'Combines provider trend/popularity signals, ratings, recent releases, airing status, and consented Animoro detail views.',
            'Airing status is only a recent-interest signal and does not itself prove Indian popularity.',
          ],
        };
      }, ttlMs, 24 * 60 * 60 * 1000);
      return {
        ...result.value,
        cached: result.cached,
        stale: result.stale,
        region: normalizedRegion,
      };
    },
  };
}
