import {
  getMangaDexCacheControl,
  getMangaDexRequestUrl,
  isValidMangaDexPayload,
} from '../../api/_lib/mangadex.js';

const UPSTREAM_TIMEOUT_MS = 10000;
const USER_AGENT = 'Animoro/2.0 (+https://www.animoro.in)';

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
      'X-MangaDex-Proxy': '1',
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
      'X-MangaDex-Proxy': '1',
      ...headers,
    },
  });
}

function errorResponse(request, status, message, type, headers = {}) {
  return request.method === 'HEAD'
    ? headResponse(status, 'no-store', headers)
    : jsonResponse(status, { error: message, type }, 'no-store', headers);
}

export function createMangaDexPagesHandler({
  fetchImpl = fetch,
  logger = console,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
} = {}) {
  return async function mangaDexPagesHandler({ request }) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return errorResponse(request, 405, 'Method Not Allowed', 'MethodNotAllowed', { Allow: 'GET, HEAD' });
    }

    const query = queryFromRequest(request);
    const resource = String(query.resource || '');
    let url;
    try {
      url = getMangaDexRequestUrl(query);
    } catch (error) {
      return errorResponse(request, 400, error.message, 'InvalidRequest');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const upstream = await fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: controller.signal,
      });

      let payload;
      try {
        payload = await upstream.json();
      } catch {
        if (upstream.ok) {
          logger.warn?.('MangaDex proxy returned invalid JSON.', { status: 502, resource });
          return errorResponse(request, 502, 'MangaDex returned invalid JSON.', 'UpstreamUnavailable');
        }
      }

      if (!upstream.ok) {
        const status = upstream.status || 502;
        const retryAfter = upstream.headers?.get('retry-after');
        const headers = retryAfter ? { 'Retry-After': retryAfter } : {};
        logger.warn?.('MangaDex proxy request failed.', { status, resource });
        return errorResponse(
          request,
          status,
          `MangaDex request failed (${status}).`,
          status === 429 ? 'RateLimitExceeded' : status >= 500 ? 'UpstreamUnavailable' : 'UpstreamRequestError',
          headers,
        );
      }
      if (!isValidMangaDexPayload(payload, resource)) {
        logger.warn?.('MangaDex proxy returned invalid metadata.', { status: 502, resource });
        return errorResponse(request, 502, 'MangaDex returned an invalid metadata response.', 'UpstreamUnavailable');
      }

      const cacheControl = getMangaDexCacheControl(resource);
      return request.method === 'HEAD'
        ? headResponse(200, cacheControl)
        : jsonResponse(200, payload, cacheControl);
    } catch (error) {
      const status = error?.name === 'AbortError' ? 504 : Number(error?.status) || 502;
      logger.warn?.('MangaDex proxy request failed.', { status, resource });
      return errorResponse(
        request,
        status,
        status === 504 ? 'MangaDex request timed out.' : 'MangaDex is temporarily unavailable.',
        status === 429 ? 'RateLimitExceeded' : 'UpstreamUnavailable',
        error?.retryAfter ? { 'Retry-After': error.retryAfter } : {},
      );
    } finally {
      clearTimeout(timeout);
    }
  };
}

const mangaDexPagesHandler = createMangaDexPagesHandler();

export function onRequest(context) {
  return mangaDexPagesHandler(context);
}
