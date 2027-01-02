import {
  createTenraiRequestError,
  getTenraiCacheControl,
  getTenraiRequestUrl,
  isValidTenraiPayload,
} from '../../api/_lib/tenrai.js';

const UPSTREAM_TIMEOUT_MS = 10000;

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
      'X-Content-Type-Options': 'nosniff',
      'X-Tenrai-Proxy': '1',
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
      'X-Content-Type-Options': 'nosniff',
      'X-Tenrai-Proxy': '1',
      ...headers,
    },
  });
}

export function createTenraiPagesHandler({
  fetchImpl = fetch,
  logger = console,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
} = {}) {
  return async function tenraiPagesHandler(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse(405, { error: 'Method Not Allowed' }, 'no-store', {
        Allow: 'GET, HEAD',
      });
    }

    const query = queryFromRequest(request);
    let url;
    try {
      url = getTenraiRequestUrl(query);
    } catch (error) {
      if (Number(error?.status) === 400) {
        return jsonResponse(400, { error: error.message, type: 'InvalidRequest' });
      }
      throw error;
    }
    if (!url) {
      return jsonResponse(400, {
        error: 'Unsupported Tenrai request.',
        type: 'InvalidRequest',
      });
    }

    const resource = String(query.resource || '');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const upstream = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      let payload;
      try {
        payload = await upstream.json();
      } catch {
        if (upstream.ok) throw createTenraiRequestError(502, 'Tenrai returned invalid JSON.');
        payload = null;
      }
      if (!upstream.ok) {
        const error = createTenraiRequestError(
          upstream.status || 502,
          payload?.message || payload?.error ||
            `Tenrai request failed (${upstream.status || 502}).`,
        );
        error.retryAfter = upstream.headers?.get('retry-after');
        throw error;
      }
      if (!isValidTenraiPayload(payload, resource)) {
        throw createTenraiRequestError(502, 'Tenrai returned an invalid anime data response.');
      }

      const cacheControl = getTenraiCacheControl(resource);
      if (request.method === 'HEAD') return headResponse(200, cacheControl);
      return jsonResponse(200, payload, cacheControl);
    } catch (error) {
      const upstreamStatus = error?.name === 'AbortError' ? 504 : Number(error?.status) || 502;
      if (upstreamStatus >= 500) {
        logger.warn?.('Tenrai proxy request failed.', error?.message || error);
      }
      const status = upstreamStatus >= 400 && upstreamStatus <= 599 ? upstreamStatus : 502;
      const headers = error?.retryAfter ? { 'Retry-After': error.retryAfter } : {};
      return request.method === 'HEAD'
        ? headResponse(status, 'no-store', headers)
        : jsonResponse(status, {
          error: error?.message || 'Tenrai is temporarily unavailable.',
          type: status === 429
            ? 'RateLimitExceeded'
            : status >= 500 ? 'UpstreamUnavailable' : 'UpstreamRequestError',
        }, 'no-store', headers);
    } finally {
      clearTimeout(timeout);
    }
  };
}

const tenraiPagesHandler = createTenraiPagesHandler();

export function onRequest({ request }) {
  return tenraiPagesHandler(request);
}
