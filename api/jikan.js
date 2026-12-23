import { createJikanError, getJikanRequestUrl, isValidJikanPayload } from './_lib/jikan.js';
import { createAniListProvider } from './_lib/anime-providers/anilist.js';
import { createJikanProvider } from './_lib/anime-providers/jikan.js';
import { createAnimeService, ANIME_CACHE_TTL } from './_lib/anime-providers/anime-service.js';
import { AnimeCache } from './_lib/anime-providers/anime-cache.js';
import { TENRAI_GENRES } from '../js/tenrai-genres.js';
import { createGlobalPopularWeekService } from './_lib/anime-providers/global-popular-week.js';
import { AnimeCache as ProviderAnimeCache } from './_lib/anime-providers/anime-cache.js';
import { createRegionalRankingService } from './_lib/anime-providers/regional-ranking.js';
import { readPreaggregatedRanking } from './analytics.js';
import { getAdminServices } from './_lib/firebase-admin.js';

const UPSTREAM_TIMEOUT_MS = 9000;
const CACHE_CONTROL = 'public, s-maxage=3600, stale-while-revalidate=86400';
const UNIFIED_CACHE = new AnimeCache();
const UNIFIED_SERVICE = createAnimeService({
  anilist: createAniListProvider({ timeoutMs: 3500, requestGapMs: 0 }),
  jikan: createJikanProvider({ timeoutMs: 3500, requestGapMs: 0 }),
  cache: UNIFIED_CACHE,
  ttl: ANIME_CACHE_TTL,
});
const GLOBAL_POPULAR_WEEK_SERVICE = createGlobalPopularWeekService({
  animeService: UNIFIED_SERVICE,
  cache: new ProviderAnimeCache(),
});
const REGIONAL_RANKING_SERVICE = createRegionalRankingService({
  animeService: UNIFIED_SERVICE,
  cache: new ProviderAnimeCache(),
  loadAnalytics: async () => {
    const { firestore } = getAdminServices();
    return readPreaggregatedRanking(firestore, 'week', new Date());
  },
});

const VALID_UNIFIED_ORDER_BY = new Set(['popularity', 'score', 'title', 'start_date', 'members']);

function positiveInteger(value, fallback, maximum) {
  const number = Number.parseInt(String(value || ''), 10);
  return Number.isInteger(number) && number > 0 && number <= maximum ? number : fallback;
}

function genreNames(query) {
  const raw = String(query.genres || query.genre || '').trim();
  if (!raw) return [];
  return raw.split(',').map(value => {
    const id = value.trim();
    const slug = Object.entries(TENRAI_GENRES).find(([, mappedId]) => String(mappedId) === id)?.[0];
    if (!slug) return id;
    const name = slug.split('-').map(part => `${part.charAt(0).toUpperCase()}${part.slice(1)}`).join(' ');
    return name === 'Sci Fi' ? 'Sci-Fi' : name;
  }).filter(Boolean);
}

function currentSeason(date = new Date()) {
  const month = date.getUTCMonth();
  return {
    season: ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'fall', 'fall', 'fall', 'winter'][month],
    year: String(date.getUTCFullYear()),
  };
}

async function handleUnifiedAnime(request, response, logger = console) {
  const requestStartedAt = Date.now();
  const query = request.query || {};
  const resource = String(query.resource || 'anime').trim();
  const page = positiveInteger(query.page, 1, 1000);
  const limit = positiveInteger(query.limit, 24, 100);
  const orderBy = String(query.order_by || 'popularity').trim().toLowerCase();
  const sort = String(query.sort || 'asc').trim().toLowerCase();
  if (!VALID_UNIFIED_ORDER_BY.has(orderBy) || !['asc', 'desc'].includes(sort)) {
    return sendJson(response, 400, { error: 'Invalid unified anime request parameters.', type: 'InvalidRequest' });
  }
  const options = {
    page,
    limit,
    query: String(query.q || query.query || '').trim().slice(0, 100),
    genre: genreNames(query).join(','),
    genres: genreNames(query),
    type: String(query.type || '').trim().toLowerCase(),
    status: String(query.status || '').trim().toLowerCase(),
    season: String(query.season || '').trim().toLowerCase(),
    year: String(query.year || query.season_year || '').trim(),
    orderBy,
    sort,
  };

  try {
    let result;
    if (resource === 'regional-trending') {
      const region = String(query.region || 'IN').trim().toUpperCase();
      if (region !== 'IN' && region !== 'GLOBAL') {
        return sendJson(response, 400, { error: 'Region must be IN or GLOBAL.', type: 'InvalidRequest' });
      }
      result = await REGIONAL_RANKING_SERVICE.get({ region, page, limit });
      return sendJson(response, 200, request.method === 'HEAD' ? {} : {
        data: (result.items || []).slice(0, limit),
        region: result.region,
        estimatedRegionalRanking: region === 'IN',
        source: result.source || '',
        analyticsSource: result.analyticsSource || '',
        methodology: result.methodology || [],
        lastUpdatedAt: result.lastUpdatedAt || null,
        cached: Boolean(result.cached),
        stale: Boolean(result.stale),
        label: region === 'IN' ? 'Trending in India — estimated' : 'Global trending',
      }, 'public, s-maxage=900, stale-while-revalidate=86400');
    } else if (resource === 'global-popular-week') {
      result = await GLOBAL_POPULAR_WEEK_SERVICE.get({ page, limit, now: new Date() });
      return sendJson(response, 200, request.method === 'HEAD' ? {} : {
        data: (result.items || []).slice(0, limit),
        source: result.source || '',
        cached: Boolean(result.cached),
        stale: Boolean(result.stale),
        weekKey: result.weekKey,
        fallbackWeekKey: result.fallbackWeekKey || '',
        label: result.label,
      }, 'public, s-maxage=900, stale-while-revalidate=604800');
    } else if (resource === 'detail') {
      const malId = positiveInteger(query.id || query.mal_id, 0, Number.MAX_SAFE_INTEGER);
      const anilistId = positiveInteger(query.anilist_id, 0, Number.MAX_SAFE_INTEGER);
      result = await UNIFIED_SERVICE.details(anilistId || null, malId || null);
      const detailsDiagnostics = result.diagnostics || {};
      logger.info?.('Unified anime provider', {
        resource,
        attempted: detailsDiagnostics.attempted,
        selected: detailsDiagnostics.selected,
        failures: detailsDiagnostics.failures,
        durationMs: detailsDiagnostics.durationMs,
        cacheHit: detailsDiagnostics.cacheHit,
      });
      return sendJson(response, 200, request.method === 'HEAD' ? {} : {
        data: result.item,
        source: result.source || '',
        cached: Boolean(result.cached),
        stale: Boolean(result.stale),
        diagnostics: detailsDiagnostics,
      }, 'public, s-maxage=21600, stale-while-revalidate=86400');
    } else if (resource === 'top' || resource === 'trending') result = await UNIFIED_SERVICE.trending(options);
    else if (resource === 'popular') result = await UNIFIED_SERVICE.popular(options);
    else if (resource === 'season') result = await UNIFIED_SERVICE.seasonal(options);
    else if (resource === 'now') {
      const now = currentSeason();
      result = await UNIFIED_SERVICE.seasonal({ ...options, season: now.season, year: now.year });
    } else if (resource === 'upcoming') result = await UNIFIED_SERVICE.upcoming(options);
    else if (resource === 'anime') result = await UNIFIED_SERVICE.search(options);
    else return sendJson(response, 400, { error: 'Unsupported anime request.', type: 'InvalidRequest' });

    const aniPagination = result.pagination || {};
    const lastPage = Number(aniPagination.lastPage || aniPagination.last_visible_page || aniPagination.last_page || 1);
    return sendJson(response, 200, request.method === 'HEAD' ? {} : {
      data: (result.items || []).filter(item =>
        item && (Number.isInteger(Number(item.malId)) && Number(item.malId) > 0 || item.anilistId)
      ),
      pagination: {
        current_page: page,
        last_visible_page: lastPage,
        lastPage,
        has_next_page: aniPagination.hasNextPage === true ||
          aniPagination.has_next_page === true ||
          page < lastPage,
        items: { total: Number(aniPagination.total || aniPagination.items?.total || 0) },
      },
      source: result.source || '',
      cached: Boolean(result.cached),
      stale: Boolean(result.stale),
      diagnostics: result.diagnostics || {},
    }, 'public, s-maxage=900, stale-while-revalidate=86400');
  } catch (error) {
    logger.warn?.('Unified anime provider failed', {
      resource,
      durationMs: Date.now() - requestStartedAt,
      failureType: error.type || 'ProviderUnavailable',
    });
    const diagnostics = error.diagnostics || {};
    response.setHeader('X-Anime-Provider-Attempted', (diagnostics.attempted || []).join(','));
    return sendJson(response, error.status === 400 ? 400 : 503, {
      error: error.message || 'Anime data is temporarily unavailable.',
      type: error.type || 'ProviderUnavailable',
      diagnostics: {
        attempted: diagnostics.attempted || [],
        failures: diagnostics.failures || [],
        durationMs: Date.now() - requestStartedAt,
      },
    });
  }
}

function sendJson(response, statusCode, payload, cacheControl = 'no-store') {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', cacheControl);
  response.setHeader('X-Jikan-Proxy', '1');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(payload));
}

export function createJikanHandler({ fetchImpl = fetch, logger = console, timeoutMs = UPSTREAM_TIMEOUT_MS } = {}) {
  return async function jikanHandler(request, response) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      return sendJson(response, 405, { error: 'Method Not Allowed' });
    }

    const query = request.query || {};
    if (query.provider === 'unified') return handleUnifiedAnime(request, response, logger);
    const url = getJikanRequestUrl(query);
    if (!url) return sendJson(response, 400, { error: 'Unsupported Jikan request.' });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const upstream = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      let payload = null;
      try {
        payload = await upstream.json();
      } catch {
        if (upstream.ok) throw createJikanError(502, 'Jikan returned invalid JSON.');
      }
      if (!upstream.ok) {
        throw createJikanError(upstream.status || 502, payload?.message || 'Anime data is temporarily unavailable.');
      }
      if (!isValidJikanPayload(payload, query.resource)) {
        throw createJikanError(502, 'Jikan returned an invalid anime data response.');
      }
      return sendJson(response, 200, request.method === 'HEAD' ? {} : payload, CACHE_CONTROL);
    } catch (error) {
      const status = error?.name === 'AbortError' ? 504 : Number(error?.status) || 502;
      if (status >= 500) logger.warn?.('Jikan proxy request failed.', error?.message || error);
      const responseStatus = status === 429 || status === 504
        ? status
        : status >= 400 && status < 500 ? status : 502;
      return sendJson(response, responseStatus, {
        error: error?.message || 'Anime data is temporarily unavailable.',
      });
    } finally {
      clearTimeout(timeout);
    }
  };
}

export default createJikanHandler();
