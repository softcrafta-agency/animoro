import {
  getMangaDexCacheControl,
  getMangaDexRequestUrl,
  isValidMangaDexPayload,
} from './mangadex.js';

const UPSTREAM_TIMEOUT_MS = 10000;
const USER_AGENT = 'Animoro/2.0 (+https://www.animoro.in)';

function sendJson(response, statusCode, payload, cacheControl = 'no-store') {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', cacheControl);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-MangaDex-Proxy', '1');
  response.end(JSON.stringify(payload));
}

export function createMangaDexHandler({
  fetchImpl = fetch,
  logger = console,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
} = {}) {
  return async function mangaDexHandler(request, response) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      return sendJson(response, 405, { error: 'Method Not Allowed' });
    }

    const query = request.query || {};
    const resource = String(query.resource || '');
    let url;
    try {
      url = getMangaDexRequestUrl(query);
    } catch (error) {
      return sendJson(response, 400, { error: error.message, type: 'InvalidRequest' });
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
        if (upstream.ok) throw Object.assign(new Error('MangaDex returned invalid JSON.'), { status: 502 });
      }

      if (!upstream.ok) {
        const error = new Error(`MangaDex request failed (${upstream.status || 502}).`);
        error.status = upstream.status || 502;
        error.retryAfter = upstream.headers?.get('retry-after') || '';
        throw error;
      }
      if (!isValidMangaDexPayload(payload, resource)) {
        throw Object.assign(new Error('MangaDex returned an invalid metadata response.'), { status: 502 });
      }

      if (request.method === 'HEAD') {
        response.statusCode = 200;
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.setHeader('Cache-Control', getMangaDexCacheControl(resource));
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('X-MangaDex-Proxy', '1');
        return response.end();
      }
      return sendJson(response, 200, payload, getMangaDexCacheControl(resource));
    } catch (error) {
      const status = error?.name === 'AbortError' ? 504 : Number(error?.status) || 502;
      if (status >= 400) logger.warn?.('MangaDex proxy request failed.', { status, resource });
      if (error?.retryAfter) response.setHeader('Retry-After', error.retryAfter);
      return sendJson(response, status, {
        error: error?.message || 'MangaDex is temporarily unavailable.',
        type: status === 429
          ? 'RateLimitExceeded'
          : status >= 500
            ? 'UpstreamUnavailable'
            : 'UpstreamRequestError',
      });
    } finally {
      clearTimeout(timeout);
    }
  };
}

export default createMangaDexHandler();
