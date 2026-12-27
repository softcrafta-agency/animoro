import assert from 'node:assert/strict';
import test from 'node:test';
import { createAniListProvider } from './anilist.js';
import { buildAniListQuery } from './anilist.js';
import { createJikanProvider } from './jikan.js';
import { AnimeCache } from './anime-cache.js';
import { createAnimeService } from './anime-service.js';
import { ProviderCircuitBreaker } from './provider-circuit-breaker.js';
import {
  normalizeAniListAnime,
  normalizeJikanAnime,
  deduplicateAnime,
} from './normalize-anime.js';

test('AniList search query declares genre filters with the supported String type', () => {
  const query = buildAniListQuery('search', { genreIn: ['Action'] });
  assert.match(query, /\$genreIn: \[String\]/);
  assert.doesNotMatch(query, /\$genreIn: \[Genre\]/);
  assert.match(query, /stats \{ scoreDistribution \{ amount \} \}/);
});

function response(status, payload, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => headers[name.toLowerCase()] || null },
    async json() { return payload; },
  };
}

test('AniList search succeeds and normalizes MAL and AniList identities', async () => {
  const provider = createAniListProvider({
    requestGapMs: 0,
    fetchImpl: async (_url, options) => {
      assert.equal(JSON.parse(options.body).variables.search, 'Naruto');
      return response(200, {
        data: {
          Page: {
            pageInfo: { total: 1, currentPage: 1, lastPage: 1, hasNextPage: false },
            media: [{
              id: 20,
              idMal: 20,
              title: { romaji: 'Naruto', english: 'Naruto', native: 'ナルト' },
              coverImage: { large: 'https://cdn.example.test/naruto.jpg' },
              genres: ['Action'],
              averageScore: 80,
              popularity: 100000,
              season: 'FALL',
              seasonYear: 2002,
              status: 'FINISHED',
              episodes: 220,
              format: 'TV',
              source: 'MANGA',
            }],
          },
        },
      });
    },
  });

  const result = await provider.search({ query: 'Naruto', page: 1, limit: 24 });
  assert.equal(result.items[0].anilistId, 20);
  assert.equal(result.items[0].malId, 20);
  assert.equal(result.items[0].slug, 'naruto');
  assert.equal(result.items[0].source, 'anilist');
  assert.equal(result.items[0].rating, 8);
});

test('AniList GraphQL and rate-limit errors are structured without retry waiting', async () => {
  const graphqlProvider = createAniListProvider({
    requestGapMs: 0,
    fetchImpl: async () => response(200, { data: {}, errors: [{ message: 'Invalid field' }] }),
  });
  await assert.rejects(graphqlProvider.search({ query: 'Test' }), /Invalid field/);

  let attempts = 0;
  const rateLimitProvider = createAniListProvider({
    requestGapMs: 0,
    fetchImpl: async () => {
      attempts += 1;
      return response(429, { errors: [{ message: 'Too many requests' }] }, { 'retry-after': '1' });
    },
  });
  await assert.rejects(rateLimitProvider.search({ query: 'Test' }), /rate limit/i);
  assert.equal(attempts, 1);
});

test('AniList timeout is surfaced as a provider timeout', async () => {
  const provider = createAniListProvider({
    requestGapMs: 0,
    timeoutMs: 5,
    fetchImpl: (_url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    }),
  });
  await assert.rejects(provider.search({ query: 'Test' }), /timed out/i);
});

test('AniList 429 does not retry by waiting and Jikan timeout is structured', async () => {
  let anilistAttempts = 0;
  const anilist = createAniListProvider({
    requestGapMs: 0,
    waitImpl: async delay => { throw new Error(`unexpected wait ${delay}`); },
    fetchImpl: async () => {
      anilistAttempts += 1;
      return response(429, { errors: [{ message: 'Too many requests' }] }, { 'retry-after': '5' });
    },
  });
  await assert.rejects(anilist.search({ query: 'Test' }), /rate limit/i);
  assert.equal(anilistAttempts, 1);

  const jikan = createJikanProvider({
    requestGapMs: 0,
    timeoutMs: 5,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    }),
  });
  await assert.rejects(jikan.search({ query: 'Test' }), /timed out/i);
});

test('Jikan fallback succeeds when AniList fails', async () => {
  const cache = new AnimeCache();
  const anilist = {
    search: async () => { throw new Error('AniList unavailable'); },
  };
  const jikan = {
    search: async () => ({
      items: [normalizeJikanAnime({ mal_id: 20, title: 'Naruto', score: 8.1 })],
      pagination: { last_visible_page: 1 },
    }),
  };
  const service = createAnimeService({ anilist, jikan, cache, ttl: { search: 1000, discovery: 1000, detail: 1000, seasonal: 1000, upcoming: 1000 } });

  const result = await service.search({ query: 'Naruto' });
  assert.equal(result.source, 'jikan');
  assert.equal(result.items[0].malId, 20);

  const cached = await service.search({ query: 'Naruto' });
  assert.equal(cached.cached, true);
  assert.equal(cached.source, 'jikan');
});

test('AniList timeout, 429, and invalid data each fall through to Jikan', async () => {
  const failureCases = [
    async () => { const error = new Error('timeout'); error.status = 504; throw error; },
    async () => { const error = new Error('rate limit'); error.status = 429; throw error; },
    async () => ({ items: [], pagination: {} }),
  ];

  for (const failAniList of failureCases) {
    const anilist = { search: failAniList };
    const jikan = {
      search: async () => ({
        items: [normalizeJikanAnime({ mal_id: 20, title: 'Naruto', score: 8.1 })],
        pagination: { last_visible_page: 1 },
      }),
    };
    const service = createAnimeService({
      anilist,
      jikan,
      cache: new AnimeCache(),
      ttl: { search: 1000, discovery: 1000, detail: 1000, seasonal: 1000, upcoming: 1000 },
    });
    const result = await service.search({ query: 'Naruto' });
    assert.equal(result.source, 'jikan');
  }
});

test('AniList success does not call Jikan', async () => {
  let jikanCalls = 0;
  const anilist = {
    search: async () => ({
      items: [normalizeAniListAnime({
        id: 20,
        idMal: 20,
        title: { romaji: 'Naruto', english: 'Naruto' },
      })],
      pagination: { lastVisiblePage: 1 },
    }),
  };
  const jikan = {
    search: async () => {
      jikanCalls += 1;
      return { items: [], pagination: {} };
    },
  };
  const service = createAnimeService({
    anilist,
    jikan,
    cache: new AnimeCache(),
  });
  const result = await service.search({ query: 'Naruto' });
  assert.equal(result.source, 'anilist');
  assert.equal(jikanCalls, 0);
});

test('Both providers failing produces a structured provider error', async () => {
  const anilist = { search: async () => { throw new Error('down'); } };
  const jikan = { search: async () => { throw new Error('down'); } };
  const service = createAnimeService({ anilist, jikan });

  await assert.rejects(
    service.search({ query: 'Unavailable' }),
    error => error.type === 'ProvidersUnavailable'
  );
});

test('A provider bad request is not recorded as an outage and can fall back to Jikan', async () => {
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 2, recoveryMs: 100 });
  const badRequest = () => {
    const error = new Error('AniList request failed (400).');
    error.status = 400;
    error.type = 'ProviderRequestError';
    throw error;
  };
  const service = createAnimeService({
    anilist: { search: badRequest },
    jikan: { search: async () => ({ items: [{ malId: 20, title: 'Naruto' }] }) },
    circuitBreaker: breaker,
  });

  const result = await service.search({});
  assert.equal(result.source, 'jikan');
  assert.equal(result.items[0].title, 'Naruto');
  assert.equal(breaker.isOpen('anilist'), false);
  assert.equal(breaker.failures.get('anilist'), undefined);
});

test('Client validation errors are returned without provider fallback or circuit failures', async () => {
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 2, recoveryMs: 100 });
  const invalidRequest = () => {
    const error = new Error('Invalid request.');
    error.status = 400;
    error.type = 'InvalidRequest';
    throw error;
  };
  let jikanCalls = 0;
  const service = createAnimeService({
    anilist: { search: invalidRequest },
    jikan: { search: async () => { jikanCalls += 1; return { items: [] }; } },
    circuitBreaker: breaker,
  });

  await assert.rejects(() => service.search({}), error => error.type === 'InvalidRequest');
  assert.equal(jikanCalls, 0);
  assert.equal(breaker.failures.get('anilist'), undefined);
});

test('Circuit breaker stops repeated calls and allows a later recovery attempt', async () => {
  const breaker = new ProviderCircuitBreaker({ failureThreshold: 2, recoveryMs: 100 });
  breaker.recordFailure('anilist', 1000);
  assert.equal(breaker.isOpen('anilist', 1000), false);
  breaker.recordFailure('anilist', 1000);
  assert.equal(breaker.isOpen('anilist', 1050), true);
  assert.equal(breaker.isOpen('anilist', 1110), false);
  breaker.recordSuccess('anilist');
  assert.equal(breaker.isOpen('anilist', 1111), false);
});

test('Unified fallback is bounded by a total request budget', async () => {
  const slow = () => new Promise((_resolve, reject) => setTimeout(() => {
    const error = new Error('Provider timeout');
    error.status = 504;
    reject(error);
  }, 200));
  const anilist = { search: slow };
  const jikan = { search: slow };
  const service = createAnimeService({
    anilist,
    jikan,
    totalTimeoutMs: 25,
  });

  const startedAt = Date.now();
  await assert.rejects(
    service.search({ query: 'Naruto' }),
    error => error.type === 'ProvidersUnavailable'
  );
  assert.ok(Date.now() - startedAt < 500);
});

test('Normalization preserves IDs and safely handles missing fields', () => {
  const anilist = normalizeAniListAnime({
    id: 100,
    idMal: null,
    title: { romaji: null, english: null, native: '未確認' },
    stats: { scoreDistribution: [{ amount: 125 }, { amount: 75 }] },
  });
  assert.equal(anilist.anilistId, 100);
  assert.equal(anilist.malId, null);
  assert.equal(anilist.coverImage, '');
  assert.equal(anilist.rating, '');
  assert.equal(anilist.scoredBy, 200);

  const jikan = normalizeJikanAnime({ mal_id: 101, title: 'Missing Data', members: 25000 });
  assert.equal(jikan.malId, 101);
  assert.equal(jikan.coverImage, '');
  assert.equal(jikan.score, null);
  assert.equal(jikan.members, 25000);
});

test('Duplicate detection prefers MAL identity and removes duplicate provider records', () => {
  const first = normalizeJikanAnime({ mal_id: 20, title: 'Naruto' });
  const duplicate = normalizeAniListAnime({
    id: 20,
    idMal: 20,
    title: { romaji: 'Naruto', english: 'Naruto' },
  });

  test('duplicate clean slugs are omitted rather than linking to an ambiguous anime profile', () => {
    const duplicates = [
      normalizeJikanAnime({ mal_id: 20, title: 'Same Title' }),
      normalizeJikanAnime({ mal_id: 21, title: 'Same Title' }),
      normalizeJikanAnime({ mal_id: 22, title: 'Unique Title' }),
    ];
    const items = deduplicateAnime(duplicates);

    assert.deepEqual(items.map(item => item.malId), [22]);
    assert.deepEqual(
      deduplicateAnime(duplicates, { preserveSlugCollisions: true }).map(item => item.malId),
      [20, 21, 22]
    );
  });
  assert.equal(deduplicateAnime([first, duplicate]).length, 1);
});

test('Anime cache supports fresh, stale, and in-flight results', async () => {
  const cache = new AnimeCache();
  let loads = 0;
  const loader = () => {
    loads += 1;
    return Promise.resolve({ items: [{ malId: 1 }] });
  };

  const first = await cache.getOrLoad('search:naruto', loader, 1000, 5000);
  const second = await cache.getOrLoad('search:naruto', loader, 1000, 5000);
  assert.equal(loads, 1);
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);

  const staleCache = new AnimeCache();
  await staleCache.getOrLoad('detail:1', () => Promise.resolve({ item: { malId: 1 } }), 0, 5000);
  const stale = await staleCache.getOrLoad(
    'detail:1',
    () => Promise.reject(new Error('Provider unavailable')),
    0,
    5000,
  );
  assert.equal(stale.cached, true);
  assert.equal(stale.stale, true);
  assert.equal(stale.value.item.malId, 1);
});

test('Provider failure uses stale cache or returns a controlled error without cache', async () => {
  const staleCache = new AnimeCache();
  staleCache.set(
    JSON.stringify(['details', { malId: 20 }]),
    { item: { malId: 20, title: 'Naruto' }, source: 'anilist', stale: false },
    0,
    5000,
  );
  const staleService = createAnimeService({
    anilist: { details: async () => { throw new Error('AniList unavailable'); } },
    jikan: { details: async () => { throw new Error('Jikan unavailable'); } },
    cache: staleCache,
  });
  const stale = await staleService.details(null, 20);
  assert.equal(stale.cached, true);
  assert.equal(stale.stale, true);
  assert.equal(stale.item.malId, 20);

  const emptyService = createAnimeService({
    anilist: { details: async () => { throw new Error('AniList unavailable'); } },
    jikan: { details: async () => { throw new Error('Jikan unavailable'); } },
    cache: new AnimeCache(),
  });
  await assert.rejects(
    emptyService.details(null, 20),
    error => error.type === 'ProvidersUnavailable'
  );
});

test('Jikan provider validates detail and seasonal operations', async () => {
  const provider = createJikanProvider({
    requestGapMs: 0,
    fetchImpl: async url => {
      if (url.pathname.endsWith('/full')) return response(200, { data: { mal_id: 20, title: 'Naruto' } });
      if (url.pathname.includes('/seasons/2026/spring')) return response(200, { data: [{ mal_id: 300, title: 'Season Title' }], pagination: {} });
      throw new Error(`Unexpected Jikan URL: ${url}`);
    },
  });

  const detail = await provider.details(20);
  assert.equal(detail.item.malId, 20);
  const seasonal = await provider.seasonal({ season: 'spring', year: 2026, page: 1, limit: 24 });
  assert.equal(seasonal.items[0].malId, 300);
});

test('AniList detail preserves AniList and MAL IDs and Jikan fallback preserves MAL identity', async () => {
  let calls = 0;
  const anilist = createAniListProvider({
    requestGapMs: 0,
    fetchImpl: async () => {
      calls += 1;
      return response(200, {
        data: {
          Media: {
            id: 20,
            idMal: 20,
            title: { romaji: 'Naruto', english: 'Naruto' },
            coverImage: { large: 'https://cdn.example.test/naruto.jpg' },
            averageScore: null,
            episodes: null,
            genres: [],
            status: 'FINISHED',
          },
        },
      });
    },
  });
  const detail = await anilist.details(20, 20);
  assert.equal(detail.item.anilistId, 20);
  assert.equal(detail.item.malId, 20);
  assert.equal(detail.item.coverImage, 'https://cdn.example.test/naruto.jpg');
  assert.equal(detail.item.episodes, null);

  const jikan = createJikanProvider({
    requestGapMs: 0,
    fetchImpl: async () => response(200, {
      data: { mal_id: 20, title: 'Naruto', images: {}, score: null, episodes: null, genres: [] },
    }),
  });
  const fallback = await jikan.details(20);
  assert.equal(fallback.item.malId, 20);
  assert.equal(fallback.item.anilistId, null);
  assert.equal(fallback.item.coverImage, '');
});
