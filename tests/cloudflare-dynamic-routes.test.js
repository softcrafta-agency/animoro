import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAnimePagesHandler } from '../functions/anime/[slug].js';
import { createManhwaPagesHandler } from '../functions/manhwa/[slug].js';

const animeTemplate = await readFile(new URL('../anime.html', import.meta.url), 'utf8');
const manhwaTemplate = await readFile(new URL('../manhwa.html', import.meta.url), 'utf8');

const animeFixtures = [
  { id: 21, idMal: 21, title: { english: 'One Piece', romaji: 'One Piece', native: 'ワンピース' } },
  { id: 269, idMal: 269, title: { english: 'Bleach', romaji: 'Bleach', native: 'ブリーチ' } },
  { id: 20, idMal: 20, title: { english: 'Naruto', romaji: 'Naruto', native: 'ナルト' } },
].map(anime => ({
  ...anime,
  coverImage: { extraLarge: `https://images.example/${anime.id}.jpg`, large: '', medium: '' },
  bannerImage: '',
  description: `${anime.title.english} synopsis`,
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
}));

function firestoreValue(value) {
  if (value === null) return { nullValue: null };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (typeof value === 'object') {
    return {
      mapValue: {
        fields: Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, firestoreValue(entry)])),
      },
    };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return { integerValue: String(value) };
  throw new TypeError(`Unsupported fixture value: ${typeof value}`);
}

function firestoreDocument(record, id = 'anime-record') {
  return {
    name: `projects/animoro-b9268/databases/(default)/documents/anime/${id}`,
    fields: Object.fromEntries(Object.entries(record).map(([key, value]) => [key, firestoreValue(value)])),
  };
}

function animeContext(slug, { assetsFetch, method = 'GET' } = {}) {
  return {
    request: new Request(`https://www.animoro.in/anime/${slug}`, { method }),
    params: { slug },
    env: { ASSETS: { fetch: assetsFetch } },
  };
}

function providerFetch({ animeRecords = [], searchResults = animeFixtures } = {}) {
  return async (input, init = {}) => {
    const url = String(input);
    if (url.endsWith(':runQuery')) {
      const records = animeRecords.filter(record => record.visibility === 'published');
      return Response.json(records.map(record => ({
        document: firestoreDocument(record, record.slug),
      })));
    }
    if (url.includes('graphql.anilist.co')) {
      const body = JSON.parse(init.body);
      if (body.query.includes('AnimeDetail')) {
        const anime = animeFixtures.find(item => item.id === body.variables.id || item.idMal === body.variables.idMal);
        return Response.json({ data: { Media: anime || null } });
      }
      const search = String(body.variables.search || '').toLowerCase();
      return Response.json({
        data: {
          Page: {
            pageInfo: { total: searchResults.length, currentPage: 1, lastPage: 1, hasNextPage: false },
            media: searchResults.filter(anime => anime.title.english.toLowerCase().replace(/\s+/g, '-') === search),
          },
        },
      });
    }
    if (url.includes('api.jikan.moe')) {
      return Response.json({ data: [], pagination: { has_next_page: false } });
    }
    if (url.includes('api.tenrai.org')) {
      return Response.json({ data: [], pagination: { has_next_page: false } });
    }
    throw new Error(`Unexpected request: ${url}`);
  };
}

test('Cloudflare anime Pages route renders provider-backed detail pages with SEO for multiple slugs', async () => {
  const assetPaths = [];
  const handler = createAnimePagesHandler({
    fetchImpl: providerFetch(),
    logger: { warn() {}, error() {} },
  });

  for (const anime of animeFixtures) {
    const response = await handler(animeContext(anime.title.english.toLowerCase().replace(/\s+/g, '-'), {
      assetsFetch: async url => {
        assetPaths.push(new URL(url).pathname);
        return new Response(animeTemplate);
      },
    }));
    assert.equal(response.status, 200, anime.title.english);
    const html = await response.text();
    assert.match(html, new RegExp(`<h2>${anime.title.english}</h2>`));
    assert.match(html, new RegExp(`<link rel="canonical" href="https://www\\.animoro\\.in/anime/${anime.title.english.toLowerCase().replace(/\s+/g, '-')}"`));
    assert.match(html, /property="og:image" content="https:\/\/images\.example\//);
    assert.match(html, /"@type":"TVSeries"/);
    assert.match(html, /id="animeDetailData" type="application\/json"/);
    assert.doesNotMatch(html, /id="animeListJsonLd"/);
  }
  assert.deepEqual(assetPaths, ['/anime', '/anime', '/anime']);
});

test('Cloudflare anime route renders published Firestore editorial records without provider credentials', async () => {
  const manualRecord = {
    slug: 'animoro-editorial-anime',
    title: 'Animoro Editorial Anime',
    visibility: 'published',
    status: 'published',
    synopsis: 'An editorially managed anime profile.',
    coverImage: 'https://images.example/editorial-anime.jpg',
    malId: 456,
  };
  const handler = createAnimePagesHandler({
    fetchImpl: providerFetch({ animeRecords: [manualRecord] }),
    logger: { warn() {}, error() {} },
  });
  const response = await handler(animeContext(manualRecord.slug, {
    assetsFetch: async () => new Response(animeTemplate),
  }));
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<h2>Animoro Editorial Anime<\/h2>/);
  assert.match(html, /id="animeDetailData" type="application\/json">\{"id":"animoro-editorial-anime","malId":456,"slug":"animoro-editorial-anime","title":"Animoro Editorial Anime"/);
  assert.match(html, /https:\/\/www\.animoro\.in\/anime\/animoro-editorial-anime/);
});

test('Cloudflare anime route rejects invalid, missing, and unpublished records', async () => {
  let providerRequests = 0;
  const invalidHandler = createAnimePagesHandler({
    fetchImpl: async () => {
      providerRequests += 1;
      return Response.json([]);
    },
    logger: { warn() {}, error() {} },
  });
  const assetsFetch = async () => new Response(animeTemplate);
  const invalid = await invalidHandler(animeContext('Bad_Slug', { assetsFetch }));
  assert.equal(invalid.status, 404);
  assert.equal(providerRequests, 0);

  const noMatchHandler = createAnimePagesHandler({
    fetchImpl: providerFetch({ searchResults: [] }),
    logger: { warn() {}, error() {} },
  });
  const missing = await noMatchHandler(animeContext('not-a-real-anime', { assetsFetch }));
  assert.equal(missing.status, 404);

  const unpublishedHandler = createAnimePagesHandler({
    fetchImpl: providerFetch({
      animeRecords: [{
        slug: 'one-piece',
        title: 'Private One Piece',
        visibility: 'published',
        status: 'draft',
        malId: 21,
      }],
      searchResults: [],
    }),
    logger: { warn() {}, error() {} },
  });
  const unpublished = await unpublishedHandler(animeContext('one-piece', { assetsFetch }));
  assert.equal(unpublished.status, 404);
});

test('Cloudflare anime route returns canonical redirects and supports HEAD', async () => {
  const handler = createAnimePagesHandler({
    fetchImpl: providerFetch(),
    logger: { warn() {}, error() {} },
  });
  const assetsFetch = async () => new Response(animeTemplate);
  const legacy = await handler(animeContext('one-piece--21', { assetsFetch }));
  assert.equal(legacy.status, 301);
  assert.equal(legacy.headers.get('location'), '/anime/one-piece');

  const head = await handler(animeContext('one-piece', { method: 'HEAD', assetsFetch }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

function manhwaContext(slug, { assetsFetch, method = 'GET' } = {}) {
  return {
    request: new Request(`https://www.animoro.in/manhwa/${slug}`, { method }),
    params: { slug },
    env: { ASSETS: { fetch: assetsFetch } },
  };
}

const featuredManhwa = {
  id: 140407,
  slug: 'the-greatest-estate-developer',
  title: 'The Greatest Estate Developer',
  contentType: 'Manhwa',
  isConfirmedManhwa: true,
  countryName: 'South Korea',
  originalLanguageName: 'Korean',
  originalLanguage: 'ko',
  synopsis: 'A civil engineer wakes up in a fantasy world.',
  genres: ['Comedy', 'Fantasy'],
  tags: ['Webtoon'],
  authors: ['Back-kyung Moon'],
  artists: ['Hyunsoo Kim'],
  releaseYear: 2019,
  status: 'Completed',
  rating: 90,
  coverImage: 'https://images.example/manhwa.jpg',
  siteUrl: 'https://www.webtoons.com/',
};

test('Cloudflare manhwa Pages route server-renders detail data, SEO, and structured data', async () => {
  const handler = createManhwaPagesHandler({
    getDetails: async slug => ({
      item: featuredManhwa,
      recommendations: [{ ...featuredManhwa, id: 1, slug: 'related-comic', title: 'Related Comic' }],
    }),
    logger: { error() {} },
  });
  const response = await handler(manhwaContext(featuredManhwa.slug, {
    assetsFetch: async url => {
      assert.equal(new URL(url).pathname, '/manhwa');
      return new Response(manhwaTemplate);
    },
  }));
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<h1 class="manhwa-detail-title" id="manhwaDetailTitle">The Greatest Estate Developer<\/h1>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/manhwa\/the-greatest-estate-developer"/);
  assert.match(html, /property="og:image" content="https:\/\/images\.example\/manhwa\.jpg"/);
  assert.match(html, /id="manhwaDetailData" type="application\/json"/);
  assert.match(html, /"@type":"ComicSeries"/);
  assert.match(html, /id="manhwaLanding"[^>]*hidden/);
  assert.match(html, /id="manhwaDetailPage" class="manhwa-detail-page" aria-labelledby/);
  assert.match(html, /Related Comic/);
});

test('Cloudflare manhwa route handles missing details, malformed slugs, and HEAD', async () => {
  let detailRequests = 0;
  const handler = createManhwaPagesHandler({
    getDetails: async () => {
      detailRequests += 1;
      const error = new Error('not found');
      error.notFound = true;
      throw error;
    },
    logger: { error() {} },
  });
  const assetsFetch = async () => new Response(manhwaTemplate);
  const invalid = await handler(manhwaContext('Bad_Slug', { assetsFetch }));
  assert.equal(invalid.status, 404);
  assert.equal(detailRequests, 0);

  const missing = await handler(manhwaContext('missing-comic', { assetsFetch }));
  assert.equal(missing.status, 404);

  const headHandler = createManhwaPagesHandler({
    getDetails: async () => ({ item: featuredManhwa, recommendations: [] }),
    logger: { error() {} },
  });
  const head = await headHandler(manhwaContext(featuredManhwa.slug, {
    method: 'HEAD',
    assetsFetch,
  }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('Cloudflare manhwa route falls back to client hydration for unconfirmed provider failures', async () => {
  const loggedErrors = [];
  const handler = createManhwaPagesHandler({
    getDetails: async () => {
      const error = new Error('provider unavailable');
      error.status = 404;
      throw error;
    },
    logger: { error(...args) { loggedErrors.push(args); } },
  });
  const response = await handler(manhwaContext('falling-for-it--195198', {
    assetsFetch: async () => new Response(manhwaTemplate),
  }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-manhwa-rendering'), 'client-hydration-fallback');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const html = await response.text();
  assert.match(html, /<title>Comic Details \| Animoro<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/manhwa\/falling-for-it--195198"/);
  assert.match(html, /id="manhwaLanding"[^>]*hidden/);
  assert.match(html, /id="manhwaDetailPage" class="manhwa-detail-page" aria-labelledby/);
  assert.match(html, /js\/manhwa-search\.js/);
  assert.deepEqual(loggedErrors[0][1], {
    errorName: 'Error',
    errorCode: undefined,
    errorStatus: 404,
    errorType: undefined,
  });
});

test('Cloudflare static redirects preserve legacy anime and manhwa URL aliases', async () => {
  const redirects = await readFile(new URL('../public/_redirects', import.meta.url), 'utf8');
  assert.match(redirects, /^\/anime-list \/anime\.html 200$/m);
  assert.match(redirects, /^\/anime\.html\/\* \/anime\/:splat 301$/m);
  assert.match(redirects, /^\/manhwa\.html\/\* \/manhwa\/:splat 301$/m);
});
