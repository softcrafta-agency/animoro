import { createJikanError, getJikanRequestUrl, isValidJikanPayload } from '../../api/_lib/jikan.js';
import { createAniListProvider } from '../../api/_lib/anime-providers/anilist.js';
import { createJikanProvider } from '../../api/_lib/anime-providers/jikan.js';
import { createAnimeService, ANIME_CACHE_TTL } from '../../api/_lib/anime-providers/anime-service.js';
import { AnimeCache } from '../../api/_lib/anime-providers/anime-cache.js';
import { createGlobalPopularWeekService } from '../../api/_lib/anime-providers/global-popular-week.js';
import { createRegionalRankingService } from '../../api/_lib/anime-providers/regional-ranking.js';
import { TENRAI_GENRES } from '../../js/tenrai-genres.js';

const UPSTREAM_TIMEOUT_MS = 9000;
const ANILIST_TIMEOUT_MS = 5500;
const JIKAN_PROVIDER_TIMEOUT_MS = 7000;
const UNIFIED_PROVIDER_TIMEOUT_MS = 14000;
const CACHE_CONTROL = 'public, s-maxage=3600, stale-while-revalidate=86400';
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
    const name = slug.split('-')
      .map(part => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
      .join(' ');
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

function queryFromRequest(request) {
  const values = new Map();
  for (const [key, value] of new URL(request.url).searchParams) {
    const current = values.get(key);
    values.set(key, current === undefined
      ? value
      : Array.isArray(current) ? [...current, value] : [current, value]);
  }
  return Object.fromEntries(values);
}

function jsonResponse(status, payload, cacheControl = 'no-store', headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Jikan-Proxy': '1',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

function headResponse(status, cacheControl = 'no-store', headers = {}) {
  return new Response(null, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Jikan-Proxy': '1',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

export function createJikanPagesHandler({
  fetchImpl = fetch,
  logger = console,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  loadAnalytics,
} = {}) {
  const unifiedService = createAnimeService({
    anilist: createAniListProvider({
      fetchImpl,
      timeoutMs: ANILIST_TIMEOUT_MS,
      requestGapMs: 0,
    }),
    jikan: createJikanProvider({
      fetchImpl,
      timeoutMs: JIKAN_PROVIDER_TIMEOUT_MS,
      requestGapMs: 0,
    }),
    cache: new AnimeCache(),
    ttl: ANIME_CACHE_TTL,
    totalTimeoutMs: UNIFIED_PROVIDER_TIMEOUT_MS,
    logger,
  });
  const globalPopularWeekService = createGlobalPopularWeekService({
    animeService: unifiedService,
    cache: new AnimeCache(),
  });
  const regionalRankingService = createRegionalRankingService({
    animeService: unifiedService,
    cache: new AnimeCache(),
    ...(loadAnalytics ? { loadAnalytics } : {}),
  });

  return async function jikanPagesHandler(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse(405, { error: 'Method Not Allowed' }, 'no-store', {
        Allow: 'GET, HEAD',
      });
    }

    const query = queryFromRequest(request);
    if (query.provider !== 'unified') {
      const url = getJikanRequestUrl(query);
      if (!url) return jsonResponse(400, { error: 'Unsupported Jikan request.' });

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
          throw createJikanError(upstream.status || 502,
            payload?.message || 'Anime data is temporarily unavailable.');
        }
        if (!isValidJikanPayload(payload, query.resource)) {
          throw createJikanError(502, 'Jikan returned an invalid anime data response.');
        }
        if (request.method === 'HEAD') return headResponse(200, CACHE_CONTROL);
        return jsonResponse(200, payload, CACHE_CONTROL);
      } catch (error) {
        const upstreamStatus = error?.name === 'AbortError' ? 504 : Number(error?.status) || 502;
        if (upstreamStatus >= 500) logger.warn?.('Jikan proxy request failed.', error?.message || error);
        const status = upstreamStatus === 429 || upstreamStatus === 504
          ? upstreamStatus
          : upstreamStatus >= 400 && upstreamStatus < 500 ? upstreamStatus : 502;
        return request.method === 'HEAD'
          ? headResponse(status)
          : jsonResponse(status, { error: error?.message || 'Anime data is temporarily unavailable.' });
      } finally {
        clearTimeout(timeout);
      }
    }

    const requestStartedAt = Date.now();
    const resource = String(query.resource || 'anime').trim();
    const page = positiveInteger(query.page, 1, 1000);
    const limit = positiveInteger(query.limit, 24, 100);
    const orderBy = String(query.order_by || 'popularity').trim().toLowerCase();
    const sort = String(query.sort || 'asc').trim().toLowerCase();
    if (!VALID_UNIFIED_ORDER_BY.has(orderBy) || !['asc', 'desc'].includes(sort)) {
      return jsonResponse(400, {
        error: 'Invalid unified anime request parameters.',
        type: 'InvalidRequest',
      });
    }

    const genres = genreNames(query);
    const options = {
      page,
      limit,
      query: String(query.q || query.query || '').trim().slice(0, 100),
      genre: genres.join(','),
      genres,
      type: String(query.type || '').trim().toLowerCase(),
      status: String(query.status || '').trim().toLowerCase(),
      season: String(query.season || '').trim().toLowerCase(),
      year: String(query.year || query.season_year || '').trim(),
      orderBy,
      sort,
    };
    const respond = (status, payload, cacheControl = 'no-store') =>
      request.method === 'HEAD'
        ? headResponse(status, cacheControl)
        : jsonResponse(status, payload, cacheControl);

    try {
      let result;
      if (resource === 'regional-trending') {
        const region = String(query.region || 'IN').trim().toUpperCase();
        if (region !== 'IN' && region !== 'GLOBAL') {
          return respond(400, { error: 'Region must be IN or GLOBAL.', type: 'InvalidRequest' });
        }
        result = await regionalRankingService.get({ region, page, limit });
        return respond(200, {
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
      }
      if (resource === 'global-popular-week') {
        result = await globalPopularWeekService.get({ page, limit, now: new Date() });
        return respond(200, {
          data: (result.items || []).slice(0, limit),
          source: result.source || '',
          cached: Boolean(result.cached),
          stale: Boolean(result.stale),
          weekKey: result.weekKey,
          fallbackWeekKey: result.fallbackWeekKey || '',
          label: result.label,
        }, 'public, s-maxage=900, stale-while-revalidate=604800');
      }
      if (resource === 'detail') {
        const malId = positiveInteger(query.id || query.mal_id, 0, Number.MAX_SAFE_INTEGER);
        const anilistId = positiveInteger(query.anilist_id, 0, Number.MAX_SAFE_INTEGER);
        result = await unifiedService.details(anilistId || null, malId || null);
        const diagnostics = result.diagnostics || {};
        logger.info?.('Unified anime provider', {
          resource,
          attempted: diagnostics.attempted,
          selected: diagnostics.selected,
          failures: diagnostics.failures,
          durationMs: diagnostics.durationMs,
          cacheHit: diagnostics.cacheHit,
        });
        return respond(200, {
          data: result.item,
          source: result.source || '',
          cached: Boolean(result.cached),
          stale: Boolean(result.stale),
          diagnostics,
        }, 'public, s-maxage=21600, stale-while-revalidate=86400');
      }
      if (resource === 'top' || resource === 'trending') {
        result = await unifiedService.trending(options);
      } else if (resource === 'popular') {
        result = await unifiedService.popular(options);
      } else if (resource === 'season') {
        result = await unifiedService.seasonal(options);
      } else if (resource === 'now') {
        result = await unifiedService.seasonal({ ...options, ...currentSeason() });
      } else if (resource === 'upcoming') {
        result = await unifiedService.upcoming(options);
      } else if (resource === 'anime') {
        result = await unifiedService.search(options);
      } else {
        return respond(400, { error: 'Unsupported anime request.', type: 'InvalidRequest' });
      }

      const pagination = result.pagination || {};
      const lastPage = Number(pagination.lastPage || pagination.last_visible_page ||
        pagination.last_page || 1);
      return respond(200, {
        data: (result.items || []).filter(item =>
          item && ((Number.isInteger(Number(item.malId)) && Number(item.malId) > 0) || item.anilistId)
        ),
        pagination: {
          current_page: page,
          last_visible_page: lastPage,
          lastPage,
          has_next_page: pagination.hasNextPage === true ||
            pagination.has_next_page === true ||
            page < lastPage,
          items: { total: Number(pagination.total || pagination.items?.total || 0) },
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
      const status = error.status === 400 ? 400 : 503;
      return respond(status, {
        error: error.message || 'Anime data is temporarily unavailable.',
        type: error.type || 'ProviderUnavailable',
        diagnostics: {
          attempted: diagnostics.attempted || [],
          failures: diagnostics.failures || [],
          durationMs: Date.now() - requestStartedAt,
        },
      });
    }
  };
}

const jikanPagesHandler = createJikanPagesHandler();

export function onRequest({ request }) {
  return jikanPagesHandler(request);
}
