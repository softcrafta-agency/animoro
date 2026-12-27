import { getJikanRequestUrl, isValidJikanPayload } from '../jikan.js';
import { normalizeJikanAnime, deduplicateAnime } from './normalize-anime.js';

function providerError(status, message) {
  const error = new Error(message);
  error.status = status;
  error.type = status === 400 ? 'ProviderRequestError' : '';
  return error;
}

export function createJikanProvider({
  fetchImpl = fetch,
  timeoutMs = 3500,
  requestGapMs = 400,
  waitImpl = delay => new Promise(resolve => setTimeout(resolve, delay)),
} = {}) {
  let requestChain = Promise.resolve();
  let lastRequestAt = 0;

  async function fetchPayload(query) {
    const url = getJikanRequestUrl(query);
    if (!url) throw providerError(400, 'Unsupported Jikan request.');

    const request = requestChain.then(async () => {
      const delay = Math.max(0, lastRequestAt + requestGapMs - Date.now());
      if (delay) await waitImpl(delay);
      lastRequestAt = Date.now();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(url, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        let payload;
        try {
          payload = await response.json();
        } catch {
          throw providerError(response.status === 429 ? 429 : 502, 'Jikan returned invalid JSON.');
        }
        if (!response.ok) {
          throw providerError(response.status, payload?.message || payload?.error || `Jikan request failed (${response.status}).`);
        }
        if (!isValidJikanPayload(payload, query.resource)) {
          throw providerError(502, 'Jikan returned unusable anime data.');
        }
        return payload;
      } catch (error) {
        if (error?.name === 'AbortError') throw providerError(504, 'Jikan request timed out.');
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    });
    requestChain = request.catch(() => undefined);
    return request;
  }

  async function fetchSeasonal(season, year, page, limit) {
    const url = new URL(`seasons/${year}/${season}`, 'https://api.jikan.moe/v4/');
    url.searchParams.set('page', String(page));
    url.searchParams.set('limit', String(limit));
    const request = requestChain.then(async () => {
      const delay = Math.max(0, lastRequestAt + requestGapMs - Date.now());
      if (delay) await waitImpl(delay);
      lastRequestAt = Date.now();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(url, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        let payload;
        try {
          payload = await response.json();
        } catch {
          throw providerError(response.status === 429 ? 429 : 502, 'Jikan returned invalid JSON.');
        }
        if (!response.ok) {
          throw providerError(response.status, payload?.message || payload?.error || `Jikan request failed (${response.status}).`);
        }
        if (!isValidJikanPayload(payload, 'anime')) {
          throw providerError(502, 'Jikan returned unusable anime data.');
        }
        return payload;
      } catch (error) {
        if (error?.name === 'AbortError') throw providerError(504, 'Jikan request timed out.');
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    });
    requestChain = request.catch(() => undefined);
    return request;
  }

  function listResult(payload, kind = 'anime', { preserveSlugCollisions = false } = {}) {
    return {
      items: deduplicateAnime(
        (payload.data || []).map(item => normalizeJikanAnime(item, kind)).filter(Boolean),
        { preserveSlugCollisions }
      ),
      pagination: payload.pagination || {},
    };
  }

  return {
    async search({
      query = '',
      page = 1,
      limit = 24,
      type = '',
      status = '',
      orderBy = '',
      order_by = '',
      sort = '',
      preserveSlugCollisions = false,
    } = {}) {
      const payload = await fetchPayload({
        resource: 'anime',
        q: query,
        page,
        limit,
        type,
        status,
        order_by: orderBy || order_by,
        sort,
      });
      return listResult(payload, 'anime', { preserveSlugCollisions });
    },
    async details(id) {
      const malId = Number(id);
      if (!Number.isInteger(malId) || malId < 1) throw providerError(400, 'A valid MAL ID is required.');
      const payload = await fetchPayload({ resource: 'detail', id: malId });
      const item = normalizeJikanAnime(payload.data);
      if (!item) throw providerError(502, 'Jikan returned unusable anime detail data.');
      return { item };
    },
    async trending({ page = 1, limit = 24 } = {}) {
      const payload = await fetchPayload({ resource: 'top', page, limit });
      return listResult(payload);
    },
    async popular({ page = 1, limit = 24 } = {}) {
      const payload = await fetchPayload({ resource: 'top', page, limit });
      return listResult(payload);
    },
    async seasonal({ season, year, page = 1, limit = 24 } = {}) {
      const normalizedSeason = String(season || '').trim().toLowerCase();
      const seasonYear = Number(year);
      if (!['winter', 'spring', 'summer', 'fall'].includes(normalizedSeason) ||
          !Number.isInteger(seasonYear) || seasonYear < 1900) {
        throw providerError(400, 'A valid Jikan season and year are required.');
      }
      const payload = await fetchSeasonal(normalizedSeason, seasonYear, page, limit);
      return listResult(payload);
    },
    async upcoming({ page = 1, limit = 24 } = {}) {
      const payload = await fetchPayload({ resource: 'upcoming', page, limit });
      return listResult(payload, 'upcoming');
    },
  };
}
