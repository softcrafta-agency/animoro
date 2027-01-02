import test from 'node:test';
import assert from 'node:assert/strict';
import { createJikanPagesHandler } from '../functions/api/jikan.js';
import { createTenraiPagesHandler } from '../functions/api/tenrai.js';

function jsonResponse(status, payload, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function anilistResponse() {
  return jsonResponse(200, {
    data: {
      Page: {
        pageInfo: { total: 1, currentPage: 1, lastPage: 1, hasNextPage: false },
        media: [{
          id: 100,
          idMal: 200,
          title: { romaji: 'Test Anime', english: 'Test Anime', native: '' },
          coverImage: { extraLarge: '', large: 'https://example.com/cover.jpg', medium: '' },
          bannerImage: '',
          description: '',
          genres: ['Action'],
          averageScore: 80,
          popularity: 1000,
          season: 'WINTER',
          seasonYear: 2025,
          startDate: { year: 2025, month: 1, day: 1 },
          status: 'FINISHED',
          episodes: 12,
          format: 'TV',
          source: 'MANGA',
        }],
      },
    },
  });
}

test('Cloudflare Jikan unified routes return the expected list envelopes', async () => {
  const calls = [];
  const handler = createJikanPagesHandler({
    fetchImpl: async (input, init) => {
      calls.push({ url: String(input), init });
      return anilistResponse();
    },
    logger: { info() {}, warn() {} },
  });

  const popular = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=global-popular-week&page=1&limit=20',
  ));
  assert.equal(popular.status, 200);
  assert.match(popular.headers.get('cache-control'), /s-maxage=900/);
  assert.equal(popular.headers.get('x-jikan-proxy'), '1');
  const popularBody = await popular.json();
  assert.equal(popularBody.label, 'Most Popular This Week');
  assert.equal(popularBody.data[0].malId, 200);

  const regional = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=regional-trending&region=IN&page=1&limit=25',
  ));
  assert.equal(regional.status, 200);
  const regionalBody = await regional.json();
  assert.equal(regionalBody.region, 'IN');
  assert.equal(regionalBody.estimatedRegionalRanking, true);
  assert.equal(regionalBody.data[0].malId, 200);
  assert.match(regionalBody.analyticsSource, /Provider popularity/);

  const search = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=anime&page=1&limit=20',
  ));
  assert.equal(search.status, 200);
  const searchBody = await search.json();
  assert.equal(searchBody.pagination.current_page, 1);
  assert.equal(searchBody.data[0].title, 'Test Anime');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.init.method === 'POST'));

  const upcoming = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=upcoming&page=1&limit=20',
  ));
  assert.equal(upcoming.status, 200);
  assert.equal((await upcoming.json()).data[0].malId, 200);

  const now = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=now&page=1&limit=20',
  ));
  assert.equal(now.status, 200);
  assert.equal((await now.json()).data[0].malId, 200);

  const genre = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=anime&page=1&limit=20&genres=1',
  ));
  assert.equal(genre.status, 200);
  assert.equal((await genre.json()).data[0].malId, 200);
  assert.equal(calls.length, 6);
  const genreVariables = JSON.parse(calls[5].init.body).variables;
  assert.deepEqual(genreVariables.genreIn, ['Action']);
});

test('Cloudflare Jikan validates unsupported resources and supports HEAD', async () => {
  const handler = createJikanPagesHandler({
    fetchImpl: async () => jsonResponse(200, { data: [] }),
    logger: { info() {}, warn() {} },
  });
  const invalid = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=unknown',
  ));
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).type, 'InvalidRequest');

  const head = await handler(new Request(
    'https://animoro.test/api/jikan?resource=anime',
    { method: 'HEAD' },
  ));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  const method = await handler(new Request(
    'https://animoro.test/api/jikan',
    { method: 'POST' },
  ));
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('allow'), 'GET, HEAD');
});

test('Cloudflare Jikan falls back to Jikan when AniList times out', async () => {
  const handler = createJikanPagesHandler({
    fetchImpl: async input => {
      if (String(input).includes('graphql.anilist.co')) {
        const error = new Error('simulated AniList connection timeout');
        error.name = 'AbortError';
        throw error;
      }
      return jsonResponse(200, {
        data: [{ mal_id: 654, title: 'Fallback Anime', images: { jpg: {} } }],
        pagination: { last_visible_page: 1, has_next_page: false },
      });
    },
    logger: { info() {}, warn() {} },
  });
  const response = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=anime&page=1&limit=20',
  ));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.source, 'jikan');
  assert.equal(body.data[0].malId, 654);
  assert.deepEqual(body.diagnostics.attempted, ['anilist', 'jikan']);
});

test('Cloudflare Jikan logs provider name, safe error details, and HTTP status', async () => {
  const warnings = [];
  const handler = createJikanPagesHandler({
    fetchImpl: async input => {
      const error = new Error(String(input).includes('graphql.anilist.co')
        ? 'fetch failed; api_key=do-not-log'
        : 'connection timed out');
      error.status = String(input).includes('graphql.anilist.co') ? 502 : 504;
      throw error;
    },
    logger: {
      info() {},
      warn(...args) { warnings.push(args); },
    },
  });
  const response = await handler(new Request(
    'https://animoro.test/api/jikan?provider=unified&resource=global-popular-week&page=1&limit=20',
  ));
  assert.equal(response.status, 503);
  const providerWarnings = warnings.filter(([message]) =>
    message === 'Anime provider request failed'
  );
  assert.deepEqual(providerWarnings.map(([, details]) => ({
    provider: details.provider,
    errorName: details.errorName,
    httpStatus: details.httpStatus,
  })), [
    { provider: 'anilist', errorName: 'Error', httpStatus: 502 },
    { provider: 'jikan', errorName: 'Error', httpStatus: 504 },
  ]);
  assert.match(providerWarnings[0][1].errorMessage, /api_key=\[redacted\]/i);
  assert.doesNotMatch(JSON.stringify(providerWarnings), /do-not-log/);
});

test('Cloudflare Tenrai validates requests and returns validated anime data', async () => {
  let requestedUrl;
  const handler = createTenraiPagesHandler({
    fetchImpl: async url => {
      requestedUrl = String(url);
      return jsonResponse(200, {
        data: [{ mal_id: 321, title: 'Test Anime' }],
        pagination: { has_next_page: false },
      });
    },
    logger: { warn() {} },
  });
  const response = await handler(new Request(
    'https://animoro.test/api/tenrai?resource=anime&page=1&limit=20',
  ));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-tenrai-proxy'), '1');
  assert.match(response.headers.get('cache-control'), /s-maxage=900/);
  assert.match(requestedUrl, /api\.tenrai\.org\/v1\/anime\?/);
  assert.equal((await response.json()).data[0].mal_id, 321);
});

test('Cloudflare Tenrai rejects invalid query, malformed payload, and unsupported methods', async () => {
  const invalidHandler = createTenraiPagesHandler({
    fetchImpl: async () => jsonResponse(200, { data: [] }),
    logger: { warn() {} },
  });
  const invalidQuery = await invalidHandler(new Request(
    'https://animoro.test/api/tenrai?resource=anime&page=0',
  ));
  assert.equal(invalidQuery.status, 400);
  assert.equal((await invalidQuery.json()).type, 'InvalidRequest');
  const repeatedQuery = await invalidHandler(new Request(
    'https://animoro.test/api/tenrai?resource=anime&resource=upcoming',
  ));
  assert.equal(repeatedQuery.status, 400);

  const malformedHandler = createTenraiPagesHandler({
    fetchImpl: async () => jsonResponse(200, { data: {} }),
    logger: { warn() {} },
  });
  const malformed = await malformedHandler(new Request(
    'https://animoro.test/api/tenrai?resource=anime',
  ));
  assert.equal(malformed.status, 502);
  assert.equal((await malformed.json()).type, 'UpstreamUnavailable');

  const method = await invalidHandler(new Request(
    'https://animoro.test/api/tenrai',
    { method: 'POST' },
  ));
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('allow'), 'GET, HEAD');
});
