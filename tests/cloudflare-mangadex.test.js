import assert from 'node:assert/strict';
import test from 'node:test';
import { createMangaDexPagesHandler } from '../functions/api/mangadex.js';

function jsonResponse(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

test('Cloudflare MangaDex route proxies validated search and detail requests', async () => {
  const requests = [];
  const handler = createMangaDexPagesHandler({
    fetchImpl: async (url, init) => {
      requests.push({ url: new URL(url), init });
      return jsonResponse(200, requests.length === 1
        ? { result: 'ok', response: 'collection', data: [], total: 0 }
        : { result: 'ok', response: 'entity', data: { id: 'manga-id' } });
    },
    logger: { warn() {} },
  });

  const search = await handler({
    request: new Request('https://animoro.test/api/mangadex?resource=search&title=falling%20for%20it&limit=12'),
  });
  assert.equal(search.status, 200);
  assert.equal(search.headers.get('x-mangadex-proxy'), '1');
  assert.match(search.headers.get('cache-control'), /s-maxage=900/);
  assert.equal((await search.json()).response, 'collection');
  assert.equal(requests[0].url.hostname, 'api.mangadex.org');
  assert.equal(requests[0].url.pathname, '/manga');
  assert.equal(requests[0].url.searchParams.get('title'), 'falling for it');
  assert.deepEqual(requests[0].init.headers, {
    Accept: 'application/json',
    'User-Agent': 'Animoro/2.0 (+https://www.animoro.in)',
  });

  const detail = await handler({
    request: new Request('https://animoro.test/api/mangadex?resource=detail&id=01234567-89ab-cdef-0123-456789abcdef'),
  });
  assert.equal(detail.status, 200);
  assert.match(detail.headers.get('cache-control'), /s-maxage=21600/);
  assert.equal((await detail.json()).data.id, 'manga-id');
  assert.equal(requests[1].url.pathname, '/manga/01234567-89ab-cdef-0123-456789abcdef');
});

test('Cloudflare MangaDex route rejects invalid parameters and methods', async () => {
  let upstreamRequests = 0;
  const handler = createMangaDexPagesHandler({
    fetchImpl: async () => {
      upstreamRequests += 1;
      return jsonResponse(200, { result: 'ok', response: 'collection', data: [], total: 0 });
    },
    logger: { warn() {} },
  });

  for (const url of [
    'https://animoro.test/api/mangadex?resource=search&resource=detail',
    'https://animoro.test/api/mangadex?resource=detail&id=195198',
    'https://animoro.test/api/mangadex?resource=unknown',
  ]) {
    const response = await handler({ request: new Request(url) });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).type, 'InvalidRequest');
  }

  const method = await handler({
    request: new Request('https://animoro.test/api/mangadex?resource=search', { method: 'POST' }),
  });
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('allow'), 'GET, HEAD');
  assert.equal(upstreamRequests, 0);
});

test('Cloudflare MangaDex route preserves upstream failures, timeout, and HEAD semantics', async () => {
  const rateLimited = createMangaDexPagesHandler({
    fetchImpl: async () => jsonResponse(429, { error: 'Too many requests' }, { 'Retry-After': '30' }),
    logger: { warn() {} },
  });
  const limited = await rateLimited({
    request: new Request('https://animoro.test/api/mangadex?resource=search'),
  });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '30');
  assert.equal((await limited.json()).type, 'RateLimitExceeded');

  const timedOut = createMangaDexPagesHandler({
    timeoutMs: 5,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    }),
    logger: { warn() {} },
  });
  const timeout = await timedOut({
    request: new Request('https://animoro.test/api/mangadex?resource=search'),
  });
  assert.equal(timeout.status, 504);
  assert.equal((await timeout.json()).type, 'UpstreamUnavailable');

  const head = createMangaDexPagesHandler({
    fetchImpl: async () => jsonResponse(200, { result: 'ok', response: 'collection', data: [], total: 0 }),
    logger: { warn() {} },
  });
  const headResponse = await head({
    request: new Request('https://animoro.test/api/mangadex?resource=search', { method: 'HEAD' }),
  });
  assert.equal(headResponse.status, 200);
  assert.equal(await headResponse.text(), '');
});
