import { deduplicateAnime } from './normalize-anime.js';
import { AnimeCache } from './anime-cache.js';
import { ProviderCircuitBreaker } from './provider-circuit-breaker.js';

export const ANIME_CACHE_TTL = {
  search: 15 * 60 * 1000,
  discovery: 60 * 60 * 1000,
  seasonal: 3 * 60 * 60 * 1000,
  upcoming: 3 * 60 * 60 * 1000,
  detail: 24 * 60 * 60 * 1000,
};

function stableParams(operation, params = {}) {
  return JSON.stringify([operation, Object.keys(params).sort().reduce((result, key) => {
    if (params[key] !== undefined && params[key] !== null && params[key] !== '') result[key] = params[key];
    return result;
  }, {})]);
}

function unusableList(result) {
  return !result || !Array.isArray(result.items) || result.items.length === 0;
}

function logProviderFailure(logger, provider, error) {
  const message = String(error?.message || error || 'Unknown provider error')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b(api[_-]?key|access[_-]?token|secret)\s*[:=]\s*["']?[^,"'\s}]+/gi, '$1=[redacted]')
    .slice(0, 500);
  const status = Number(error?.status ?? error?.response?.status);

  logger.warn?.('Anime provider request failed', {
    provider,
    errorName: typeof error?.name === 'string' ? error.name.slice(0, 100) : 'Error',
    errorMessage: message,
    httpStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
  });
}

export function createAnimeService({
  anilist,
  jikan,
  cache = new AnimeCache(),
  ttl = ANIME_CACHE_TTL,
  circuitBreaker = new ProviderCircuitBreaker(),
  totalTimeoutMs = 7000,
  logger = console,
} = {}) {
  if (!anilist) throw new TypeError('AniList provider is required.');
  if (!jikan) throw new TypeError('Jikan provider is required.');

  async function withFallback(operation, params = {}, kind = 'discovery') {
    const cacheKey = stableParams(operation, params);
    const startedAt = Date.now();
    const diagnostics = {
      attempted: [],
      selected: '',
      failures: [],
      durationMs: 0,
      cacheHit: false,
      stale: false,
    };
    const result = await cache.getOrLoad(cacheKey, async () => {
      const callPrimary = operation === 'details'
        ? () => anilist.details(params.id, params.malId)
        : () => anilist[operation](params);
      const callFallback = operation === 'details'
        ? () => jikan.details(params.malId || params.id)
        : () => jikan[operation](params);
      const remainingBudget = () => Math.max(250, totalTimeoutMs - (Date.now() - startedAt));
      const bounded = task => new Promise((resolve, reject) => {
        let settled = false;
        const timeout = setTimeout(() => {
          if (!settled) {
            settled = true;
            const error = new Error('Unified anime provider request budget exhausted.');
            error.status = 504;
            error.type = 'RequestBudgetExceeded';
            reject(error);
          }
        }, remainingBudget());
        Promise.resolve().then(task).then(value => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          resolve(value);
        }).catch(error => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          reject(error);
        });
      });

      try {
        if (circuitBreaker.isOpen('anilist')) {
          throw { status: 503, type: 'CircuitOpen', message: 'AniList circuit is open.' };
        }
        diagnostics.attempted.push('anilist');
        const primary = await bounded(callPrimary);
        const usable = operation === 'details'
          ? Boolean(primary?.item?.malId || primary?.item?.anilistId)
          : !unusableList(primary);
        if (usable) {
          circuitBreaker.recordSuccess('anilist');
          diagnostics.selected = 'anilist';
          return { ...primary, source: 'anilist', stale: false };
        }
        throw { status: 502, type: 'NoUsableData', message: 'AniList returned unusable data.' };
      } catch (error) {
        if (error?.type === 'InvalidRequest') throw error;
        logProviderFailure(logger, 'anilist', error);
        if (error?.status !== 400) {
          circuitBreaker.recordFailure('anilist');
          diagnostics.failures.push(`anilist:${error?.type || error?.name || (error?.status ? `http-${error.status}` : 'request')}`);
        } else {
          diagnostics.failures.push(`anilist:http-400`);
        }
        try {
          if (circuitBreaker.isOpen('jikan')) {
            throw { status: 503, type: 'CircuitOpen', message: 'Jikan circuit is open.' };
          }
          diagnostics.attempted.push('jikan');
          const fallback = await bounded(callFallback);
          const usable = operation === 'details'
            ? Boolean(fallback?.item?.malId || fallback?.item?.anilistId)
            : !unusableList(fallback);
          if (usable) {
            circuitBreaker.recordSuccess('jikan');
            diagnostics.selected = 'jikan';
            return { ...fallback, source: 'jikan', stale: false };
          }
          throw { status: 502, type: 'NoUsableData', message: 'Jikan returned unusable data.' };
        } catch (fallbackError) {
          logProviderFailure(logger, 'jikan', fallbackError);
          if (fallbackError?.status !== 400) {
            circuitBreaker.recordFailure('jikan');
            diagnostics.failures.push(`jikan:${fallbackError?.type || fallbackError?.name || (fallbackError?.status ? `http-${fallbackError.status}` : 'request')}`);
          } else {
            diagnostics.failures.push('jikan:http-400');
          }
        }
      }
      const unavailable = new Error('AniList and Jikan are temporarily unavailable.');
      unavailable.type = 'ProvidersUnavailable';
      unavailable.diagnostics = diagnostics;
      throw unavailable;
    }, ttl[kind] || ttl.discovery);
    diagnostics.durationMs = Date.now() - startedAt;
    diagnostics.cacheHit = Boolean(result.cached);
    diagnostics.stale = Boolean(result.stale);
    return {
      ...result.value,
      cached: result.cached,
      stale: Boolean(result.stale),
      diagnostics,
    };
  }

  return {
    search(params = {}) {
      return withFallback('search', params, 'search');
    },
    details(id, malId = null) {
      return withFallback('details', { id, malId }, 'detail');
    },
    trending(params = {}) {
      return withFallback('trending', params);
    },
    popular(params = {}) {
      return withFallback('popular', params);
    },
    seasonal(params = {}) {
      return withFallback('seasonal', params, 'seasonal');
    },
    upcoming(params = {}) {
      return withFallback('upcoming', params, 'upcoming');
    },
  };
}

export { deduplicateAnime };
