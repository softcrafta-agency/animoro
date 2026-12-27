import assert from 'node:assert/strict';
import test from 'node:test';
import { createMangaDexHandler } from './mangadex-handler.js';

function createResponse() {
  return {
    headers: {},
    statusCode: 0,
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body = '') {
      this.body = body;
    },
  };
}

function upstreamResponse(status, payload, headers = new Headers()) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    json: async () => payload,
  };
}

test('proxies valid MangaDex search requests server-side with safe metadata and caching', async () => {
  let requestedUrl;
  let requestedOptions;
  const handler = createMangaDexHandler({
    fetchImpl: async (url, options) => {
      requestedUrl = url;
      requestedOptions = options;
      return upstreamResponse(200, { result: 'ok', response: 'collection', total: 0, data: [] });
    },
  });
  const response = createResponse();

  await handler({ method: 'GET', query: { resource: 'search', title: 'Lore Olympus' } }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(requestedUrl.origin, 'https://api.mangadex.org');
  assert.equal(requestedUrl.searchParams.get('title'), 'Lore Olympus');
  assert.equal(requestedOptions.headers['User-Agent'], 'Animoro/2.0 (+https://www.animoro.in)');
  assert.equal(requestedOptions.headers.Accept, 'application/json');
  assert.match(response.headers['cache-control'], /s-maxage=900/);
  assert.equal(response.headers['x-mangadex-proxy'], '1');
  assert.deepEqual(JSON.parse(response.body).data, []);
});

test('rejects invalid MangaDex inputs without making an upstream request', async () => {
  let requested = false;
  const handler = createMangaDexHandler({
    fetchImpl: async () => {
      requested = true;
      return upstreamResponse(200, { result: 'ok', response: 'collection', data: [] });
    },
  });
  const response = createResponse();

  await handler({ method: 'GET', query: { resource: 'detail', id: 'invalid' } }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(JSON.parse(response.body).type, 'InvalidRequest');
  assert.equal(requested, false);
});

test('preserves MangaDex rate limits and upstream failures', async () => {
  const handler = createMangaDexHandler({
    fetchImpl: async () => upstreamResponse(429, {}, new Headers({ 'retry-after': '30' })),
    logger: { warn() {} },
  });
  const response = createResponse();

  await handler({ method: 'GET', query: { resource: 'search' } }, response);

  assert.equal(response.statusCode, 429);
  assert.equal(response.headers['retry-after'], '30');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(JSON.parse(response.body).type, 'RateLimitExceeded');
});

test('reports invalid success responses and upstream bot challenges explicitly', async () => {
  const invalidHandler = createMangaDexHandler({
    fetchImpl: async () => upstreamResponse(200, { result: 'ok', response: 'collection', data: {} }),
    logger: { warn() {} },
  });
  const invalidResponse = createResponse();
  await invalidHandler({ method: 'GET', query: { resource: 'search' } }, invalidResponse);

  const blockedHandler = createMangaDexHandler({
    fetchImpl: async () => upstreamResponse(403, { error: 'Bot challenge not passed.' }),
    logger: { warn() {} },
  });
  const blockedResponse = createResponse();
  await blockedHandler({ method: 'GET', query: { resource: 'search' } }, blockedResponse);

  assert.equal(invalidResponse.statusCode, 502);
  assert.equal(blockedResponse.statusCode, 403);
  assert.deepEqual(JSON.parse(blockedResponse.body), {
    error: 'MangaDex request failed (403).',
    type: 'UpstreamRequestError',
  });
});

test('rejects unsupported methods and returns a timeout for slow upstream requests', async () => {
  let requested = false;
  const methodHandler = createMangaDexHandler({
    fetchImpl: async () => {
      requested = true;
      return upstreamResponse(200, { result: 'ok', response: 'collection', data: [] });
    },
  });
  const methodResponse = createResponse();
  await methodHandler({ method: 'POST', query: { resource: 'search' } }, methodResponse);

  const timeoutHandler = createMangaDexHandler({
    timeoutMs: 5,
    fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const error = new Error('Request aborted.');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    }),
    logger: { warn() {} },
  });
  const timeoutResponse = createResponse();
  await timeoutHandler({ method: 'GET', query: { resource: 'search' } }, timeoutResponse);

  assert.equal(methodResponse.statusCode, 405);
  assert.equal(methodResponse.headers.allow, 'GET, HEAD');
  assert.equal(requested, false);
  assert.equal(timeoutResponse.statusCode, 504);
});
