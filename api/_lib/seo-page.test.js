import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeoPageHandler, renderGenrePage } from './seo-page.js';
import { getGenre } from '../../js/genre-data.js';
import { ANIME_COLLECTIONS } from '../../js/anime-collections.js';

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
      return body;
    },
  };
}

function createFirestore(records = {}, onQuery = () => {}) {
  return {
    collection(name) {
      const filters = [];
      let orderByCalls = 0;
      return {
        where(field, operator, value) {
          filters.push({ field, operator, value });
          return this;
        },
        orderBy() { orderByCalls += 1; return this; },
        limit() { return this; },
        async get() {
          onQuery({ name, filters: [...filters], orderByCalls });
          const matches = (records[name] || []).filter(record =>
            filters.every(({ field, value }) => field === 'categories'
              ? record.categories?.includes(value) || record.category === value
              : record[field] === value)
          );
          return {
            docs: matches.map((record, index) => ({
              id: record.id || String(index),
              data: () => record,
            })),
          };
        },
      };
    },
  };
}

function request(type, params = {}) {
  return { method: 'GET', query: { type, ...params }, url: '/' };
}

const templates = {
  anime: '<head><title>directory</title><meta name="description" content="directory"><meta property="og:title" content="directory"><meta property="og:description" content="directory"><meta property="og:url" content="directory"><link rel="canonical" href="directory"></head><h1 id="animePageTitle">Directory</h1><p id="animePageDescription">Directory</p><div id="animeDetail" hidden></div><section id="animeDirectorySection"></section>',
  upcoming: '<head><title>directory</title><meta name="description" content="directory"><meta property="og:title" content="directory"><meta property="og:description" content="directory"><meta property="og:url" content="directory"><link rel="canonical" href="directory"></head><div id="upcomingPageHeader"><h1>Upcoming Anime</h1></div><div id="upcomingDetail"></div><div id="upcomingFilters"></div><section id="verifiedUpcomingSection"></section><section><h2 id="upcomingDatabaseHeading">Directory</h2></section>',
  category: '<head><title>Anime Category — Animoro</title><meta name="robots" content="noindex, nofollow"><meta name="description" content="generic"><meta property="og:title" content="generic"><meta property="og:description" content="generic"><meta property="og:url" content="generic"><meta property="og:image" content="generic"><link rel="canonical" href="generic"></head><h1 id="categoryTitle">Anime News</h1><p id="categoryDescription">Loading</p><div id="categoryArticlesContainer"><div class="old-loading"><span>old loading state</span></div></div><!-- CATEGORY_PAGINATION -->',
  manhwa: '<head><title>Discover Comics</title><meta name="robots" content="index, follow"><meta name="description" content="generic"><meta property="og:title" content="generic"><meta property="og:description" content="generic"><meta property="og:url" content="generic"><meta property="og:image" content="generic"><link rel="canonical" href="generic"><script id="manhwaJsonLd" type="application/ld+json">{"@type":"CollectionPage"}</script></head><div id="manhwaLanding"><h1>Discover Comics</h1></div><section id="manhwaDetailPage" hidden><span id="manhwaBreadcrumbCurrentDetail">Details</span><div id="manhwaDetailContainer"></div></section><section id="manhwaRecommendationsSection" hidden><h2>Similar Recommendations</h2><div id="manhwaRecommendations"></div></section>',
  author: '<head><title>Author — Animoro</title><meta name="description" content="generic"><meta property="og:title" content="generic"><meta property="og:description" content="generic"><meta property="og:url" content="generic"><meta property="og:image" content="generic"><meta name="twitter:title" content="generic"><meta name="twitter:description" content="generic"><meta name="twitter:image" content="generic"><link rel="canonical" href="generic"></head><nav id="authorBreadcrumbCurrent">Author</nav><section id="authorProfile"></section><h2 id="authorArticlesHeading">Latest Articles</h2><div id="authorArticlesContainer"></div><!-- AUTHOR_PAGINATION -->',
};
const collectionTemplate = '<!doctype html><html lang="en"><head><title>Anime List</title><meta name="robots" content="index, follow"><meta name="description" content="old"><meta property="og:title" content="old"><meta property="og:description" content="old"><meta property="og:url" content="old"><meta property="og:image" content="old"><meta name="twitter:title" content="old"><meta name="twitter:description" content="old"><meta name="twitter:image" content="old"><link rel="canonical" href="old"></head><body><main><div id="animeCatalogue"><h1 id="animePageTitle">Old title</h1><p>Old catalogue</p></div><script id="animeListJsonLd" type="application/ld+json">{}</script><script id="animeFaqJsonLd" type="application/ld+json">{}</script></main></body></html>';

function collectionItems(count = 12) {
  return Array.from({ length: count }, (_, index) => ({
    malId: index + 1,
    slug: `anime-${index + 1}--${index + 1}`,
    title: `Anime ${index + 1}`,
    coverImage: `https://images.example.test/${index + 1}.jpg`,
    rating: 8.5,
    ratingProvider: 'MyAnimeList',
    ratingScale: 10,
    scoredBy: 1200,
    members: 15000,
    popularity: index + 1,
    source: 'jikan',
    type: 'TV',
    releaseYear: '2010',
    genres: ['Action'],
  }));
}

function fakeCollectionService(items, onIndexability = () => {}) {
  return {
    async load(collection) {
      return { items, source: 'jikan', fetchedAt: '2026-10-01T00:00:00.000Z', stale: false };
    },
    async updateIndexability(collection, firestore, state) {
      onIndexability({ collection, firestore, state });
    },
  };
}

test('valid anime detail renders clean canonical and social URLs in the initial response', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        anime: [{
          title: 'Naruto',
          slug: 'naruto',
          visibility: 'published',
          synopsis: 'Ninja story',
          type: 'TV',
          malId: 20,
        }],
      }),
    }),
    loadTemplate: async type => templates[type],
    fetchImpl: async () => assert.fail('A published Firestore profile should not need a provider request.'),
    logger: { error() { assert.fail('Valid anime details must not fail.'); } },
  });
  const response = createResponse();

  await handler(request('anime', { slug: 'naruto' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<title>Naruto \| Animoro<\/title>/);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/anime\/naruto"/);
  assert.match(response.body, /<meta property="og:url" content="https:\/\/www\.animoro\.in\/anime\/naruto"/);
  assert.match(response.body, /<meta name="twitter:url" content="https:\/\/www\.animoro\.in\/anime\/naruto"/);
  assert.match(response.body, /"mainEntityOfPage":\{"@id":"https:\/\/www\.animoro\.in\/anime\/naruto"\}/);
  assert.match(response.body, /<meta name="robots" content="index, follow"/);
  assert.match(response.body, /id="animeDetailData" type="application\/json"/);
  assert.match(response.body, /<meta name="twitter:title" content="Naruto \| Animoro"/);
  assert.match(response.body, /<meta name="twitter:description" content="Ninja story"/);
  assert.match(response.body, /<meta name="twitter:image" content="https:\/\/www\.animoro\.in\/animoro-logo-social\.png"/);
  assert.match(response.body, /<h1 id="animePageTitle">Naruto<\/h1>/);
  assert.match(response.body, /Ninja story/);
  assert.match(response.body, /id="animeDetail">/);
});

test('valid Firestore anime profiles render with their stored slug and no synthetic URL', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        anime: [{
          title: 'Published Profile',
          slug: 'published-profile',
          visibility: 'published',
          synopsis: 'Editor-managed profile.',
        }],
      }),
    }),
    loadTemplate: async type => templates[type],
    fetchImpl: async () => {
      assert.fail('A Firestore profile without a Tenrai ID must not call Tenrai.');
    },
    logger: { error() { assert.fail('A published Firestore anime profile must render.'); } },
  });
  const response = createResponse();

  await handler(request('anime', { slug: 'published-profile' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /Published Profile/);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/anime\/published-profile"/);
  assert.match(response.body, /Editor-managed profile\./);
});

test('legacy MAL detail URLs permanently redirect to the clean Firestore slug', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        anime: [{
          title: 'Manually Edited Naruto',
          slug: 'naruto--20',
          visibility: 'published',
          malId: 20,
          synopsis: 'Manual synopsis must be preserved.',
          coverImage: 'https://images.example.test/manual-naruto.jpg',
        }],
      }),
    }),
    loadTemplate: async type => templates[type],
    fetchImpl: async url => ({
      status: 200,
      ok: true,
      async json() {
        if (String(url).includes('graphql.anilist.co') || String(url).includes('api.jikan')) {
          return { data: { mal_id: 20, title: 'Naruto', synopsis: 'Provider synopsis', type: 'TV' } };
        }
        return { data: { mal_id: 20, title: 'Naruto', synopsis: 'Provider synopsis', type: 'TV' } };
      },
    }),
    logger: { error() { assert.fail('Manual and provider detail data must merge.'); } },
  });
  const response = createResponse();
  await handler(request('anime', { slug: 'naruto--20' }), response);

  assert.equal(response.statusCode, 301);
  assert.equal(response.headers.location, '/anime/naruto');
  assert.equal(response.body, '');

  const canonical = createResponse();
  await handler(request('anime', { slug: 'naruto' }), canonical);
  assert.equal(canonical.statusCode, 200);
  assert.equal(canonical.headers.location, undefined);
});

test('clean slugs resolve manually configured details and reject duplicate slug mappings', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        anime: [{
          title: 'Manually Edited Naruto',
          slug: 'naruto--20',
          visibility: 'published',
          malId: 20,
          synopsis: 'Manual synopsis must be preserved.',
          coverImage: 'https://images.example.test/manual-naruto.jpg',
        }],
      }),
    }),
    loadTemplate: async type => templates[type],
    fetchImpl: async () => assert.fail('The stored published detail should be used directly.'),
    logger: { error() { assert.fail('A published anime profile must render.'); } },
  });
  const response = createResponse();

  await handler(request('anime', { slug: 'naruto' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<title>Manually Edited Naruto \| Animoro<\/title>/);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/anime\/naruto"/);
  assert.match(response.body, /Manual synopsis must be preserved/);
  assert.ok(response.body.includes('https://images.example.test/manual-naruto.jpg'));

  const duplicateHandler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        anime: [
          { title: 'First', slug: 'same-anime', visibility: 'published' },
          { title: 'Second', slug: 'same-anime', visibility: 'published' },
        ],
      }),
    }),
    loadTemplate: async type => templates[type],
    fetchImpl: async () => assert.fail('An ambiguous slug must not fall through to providers.'),
  });
  const duplicate = createResponse();
  await duplicateHandler(request('anime', { slug: 'same-anime' }), duplicate);
  assert.equal(duplicate.statusCode, 404);
});

test('provider detail fallback resolves the exact clean slug and preserves both provider IDs', async () => {
  const media = {
    id: 100,
    idMal: 20,
    title: { english: 'Naruto', romaji: 'Naruto', native: 'ナルト' },
    description: 'Ninja story',
    coverImage: { large: 'https://images.example.test/naruto.jpg' },
    genres: ['Action'],
    averageScore: 80,
    status: 'FINISHED',
    episodes: 220,
    format: 'TV',
  };
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: createFirestore() }),
    loadTemplate: async type => templates[type],
    fetchImpl: async (_url, options) => {
      const queryText = JSON.parse(options.body).query;
      const data = queryText.includes('AnimeDetail')
        ? { Media: media }
        : {
          Page: {
            pageInfo: { total: 1, currentPage: 1, lastPage: 1, hasNextPage: false },
            media: [media],
          },
        };
      return { status: 200, ok: true, async json() { return { data }; } };
    },
    logger: { error() { assert.fail('A matching provider anime must render.'); } },
  });
  const response = createResponse();

  await handler(request('anime', { slug: 'naruto' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/anime\/naruto"/);
  const data = JSON.parse(response.body.match(/id="animeDetailData" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.malId, 20);
  assert.equal(data.anilistId, 100);
});

test('provider slug collisions return 404 instead of selecting an arbitrary anime', async () => {
  const media = {
    id: 100,
    idMal: 20,
    title: { english: 'Same Title', romaji: 'Same Title' },
    coverImage: { large: 'https://images.example.test/same-title.jpg' },
    status: 'FINISHED',
    format: 'TV',
  };
  let providerCalls = 0;
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: createFirestore() }),
    loadTemplate: async type => templates[type],
    fetchImpl: async (_url, options) => {
      providerCalls += 1;
      assert.equal(JSON.parse(options.body).query.includes('SearchAnime'), true);
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            data: {
              Page: {
                pageInfo: { total: 2, currentPage: 1, lastPage: 1, hasNextPage: false },
                media: [media, { ...media, id: 101, idMal: 21 }],
              },
            },
          };
        },
      };
    },
  });
  const response = createResponse();

  await handler(request('anime', { slug: 'same-title' }), response);

  assert.equal(response.statusCode, 404);
  assert.equal(providerCalls, 1);
});

test('sitemap excludes unpublished, noindex, duplicate, and non-canonical anime records', async () => {
  const { buildSitemap } = await import('./sitemap.js');
  const xml = buildSitemap([], [], [
    { slug: 'public-title', visibility: 'published' },
    { slug: 'hidden-title', visibility: 'published', seo: { robots: 'noindex, follow' } },
    { slug: 'hidden-title', visibility: 'published' },
    { slug: 'draft-title', visibility: 'draft' },
    { visibility: 'published', title: 'Missing Slug' },
    {
      slug: 'wrong-canonical',
      visibility: 'published',
      canonicalUrl: 'https://www.animoro.in/anime/another-title',
    },
  ]);
  const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);

  assert.ok(locations.includes('https://www.animoro.in/anime/public-title'));
  assert.ok(!locations.some(location => /hidden-title|draft-title|missing-slug|wrong-canonical/.test(location)));
  assert.equal(new Set(locations).size, locations.length);
});

test('published anime with noindex metadata is explicitly non-indexable', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        anime: [{
          title: 'Noindex Anime',
          slug: 'noindex-anime',
          visibility: 'published',
          seo: { robots: 'noindex, nofollow' },
        }],
      }),
    }),
    loadTemplate: async type => templates[type],
  });
  const response = createResponse();

  await handler(request('anime', { slug: 'noindex-anime' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<meta name="robots" content="noindex, nofollow"/);
});

test('invalid anime and upcoming detail records return HTTP 404', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: createFirestore() }),
    loadTemplate: async type => templates[type],
    fetchImpl: async () => ({ status: 404, ok: false }),
    logger: { error() { assert.fail('A missing record is a 404, not a service error.'); } },
  });

  const invalidAnime = createResponse();
  await handler(request('anime', { slug: 'not-an-anime--42' }), invalidAnime);
  assert.equal(invalidAnime.statusCode, 404);
  assert.match(invalidAnime.body, /noindex, nofollow/);

  const invalidUpcoming = createResponse();
  await handler(request('upcoming', { slug: 'not-published' }), invalidUpcoming);
  assert.equal(invalidUpcoming.statusCode, 404);
});

test('upcoming detail is rendered only for published records with an www canonical', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        upcomingAnime: [{
          title: 'Future Series',
          slug: 'future-series',
          status: 'published',
          shortDescription: 'Release details',
        }],
      }),
    }),
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('A published upcoming record must render.'); } },
  });
  const response = createResponse();

  await handler(request('upcoming', { slug: 'future-series' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<title>Future Series — Release Information \| Animoro<\/title>/);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/upcoming-anime\/future-series"/);
  assert.match(response.body, /<meta name="twitter:title" content="Future Series — Release Information \| Animoro"/);
  assert.match(response.body, /<meta name="twitter:description" content="Release details"/);
  assert.match(response.body, /<h1 class="section-title">Future Series<\/h1>/);
});

test('Tenrai outages are not reported as missing anime records', async () => {
  const errors = [];
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: createFirestore() }),
    loadTemplate: async type => templates[type],
    fetchImpl: async () => ({ status: 503, ok: false }),
    logger: { error(...args) { errors.push(args); } },
  });
  const response = createResponse();

  await handler(request('anime', { slug: 'naruto--20' }), response);

  assert.equal(response.statusCode, 503);
  assert.match(response.body, /temporarily unavailable/i);
  assert.equal(errors.length, 1);
});

test('category metadata and H1 are rendered before client JavaScript runs', async () => {
  const queries = [];
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        posts: [{
          id: 'review',
          title: 'Review',
          slug: 'review',
          status: 'published',
          categories: ['Reviews'],
          publishedAt: '2026-11-15T12:00:00.000Z',
        }, {
          id: 'private-review',
          title: 'Private Review',
          slug: 'private-review',
          status: 'published',
          private: true,
          categories: ['Reviews'],
        }, {
          id: 'hidden-review',
          title: 'Hidden Review',
          slug: 'hidden-review',
          status: 'published',
          isPublic: false,
          categories: ['Reviews'],
        }],
      }, query => queries.push(query)),
    }),
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('A published category must render.'); } },
  });
  const response = createResponse();

  await handler(request('category', { category: 'Reviews' }), response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(queries, [{
    name: 'posts',
    filters: [{ field: 'status', operator: '==', value: 'published' }],
    orderByCalls: 0,
  }]);
  assert.match(response.body, /<title>Reviews — Animoro<\/title>/);
  assert.match(response.body, /<h1 id="categoryTitle">Reviews<\/h1>/);
  assert.match(response.body, /name="robots" content="index, follow"/);
  assert.equal((response.body.match(/name="robots"/g) || []).length, 1);
  assert.equal((response.body.match(/rel="canonical"/g) || []).length, 1);
  assert.doesNotMatch(response.body, /old loading state/);
  assert.match(response.body, /category\.html\?category=Reviews/);
  assert.match(response.body, /Critical analyses/);
  assert.match(response.body, /href="\/blog\/review"/);
  assert.doesNotMatch(response.body, /Private Review|Hidden Review/);
  const breadcrumb = response.body.match(/<script id="categoryBreadcrumbJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  assert.deepEqual(JSON.parse(breadcrumb).itemListElement.map(item => item.name), ['Home', 'Articles', 'Reviews']);
  assert.match(response.body, /<meta name="twitter:title" content="Reviews — Animoro"/);
});

test('manhwa details are server-rendered with a matching canonical and one detail schema', async () => {
  const manhwa = {
    id: 0,
    provider: 'mangadex',
    providerId: '14b81959-13ed-46eb-a277-da66f672acb5',
    title: 'Myeolmang Ihu ui Segye',
    alternativeTitles: ['The World After the Fall'],
    originalTitle: '멸망 이후의 세계',
    contentType: 'Manhwa',
    countryName: 'South Korea',
    originalLanguage: 'ko',
    originalLanguageName: 'Korean',
    synopsis: 'The World After the Fall.',
    genres: ['Action'],
    tags: ['Fantasy'],
    authors: ['Author Name'],
    artists: ['Artist Name'],
    status: 'Ongoing',
    releaseYear: 2022,
    rating: null,
    coverImage: 'https://images.example.test/cover.webp',
    siteUrl: '',
    recommendations: [],
  };
  const canonicalSlug = 'myeolmang-ihu-ui-segye-md-14b81959-13ed-46eb-a277-da66f672acb5';
  const handler = createSeoPageHandler({
    getManhwaDetails: async slug => {
      assert.equal(slug, canonicalSlug);
      return {
        item: manhwa,
        recommendations: [{
          id: 140407,
          title: 'The Greatest Estate Developer',
          contentType: 'Manhwa',
          countryName: 'South Korea',
          originalLanguageName: 'Korean',
          coverImage: '',
          synopsis: '',
          genres: [],
          status: 'Completed',
        }],
      };
    },
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('A valid manhwa detail must render.'); } },
  });
  const response = createResponse();

  await handler(request('manhwa', { slug: canonicalSlug }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<title>Myeolmang Ihu ui Segye — Manhwa Details \| Animoro<\/title>/);
  assert.match(response.body, new RegExp(`<link rel="canonical" href="https://www\\.animoro\\.in/manhwa/${canonicalSlug}"`));
  assert.match(response.body, /<meta name="robots" content="index, follow"/);
  assert.equal((response.body.match(/name="robots"/g) || []).length, 1);
  assert.equal((response.body.match(/rel="canonical"/g) || []).length, 1);
  assert.match(response.body, /<h1 class="manhwa-detail-title" id="manhwaDetailTitle">Myeolmang Ihu ui Segye<\/h1>/);
  assert.match(response.body, /The World After the Fall\./);
  assert.match(response.body, /data-manhwa-my-list/);
  assert.match(response.body, /<section id="manhwaDetailPage"[^>]*>/);
  assert.doesNotMatch(response.body, /<section id="manhwaDetailPage"[^>]*hidden/);
  assert.match(response.body, /href="\/manhwa\/the-greatest-estate-developer"/);

  const schemas = [...response.body.matchAll(/<script id="manhwaJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(schemas.length, 1);
  const schema = JSON.parse(schemas[0][1]);
  assert.equal(schema['@graph'][0].url, `https://www.animoro.in/manhwa/${canonicalSlug}`);
  const data = JSON.parse(response.body.match(/<script id="manhwaDetailData" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(data.slug, canonicalSlug);
  assert.doesNotMatch(response.body, /"@type":"CollectionPage"/);
});

test('manhwa alternative-title URLs permanently redirect to the resolved canonical slug', async () => {
  const handler = createSeoPageHandler({
    getManhwaDetails: async () => ({
      item: {
        id: 0,
        provider: 'mangadex',
        providerId: '14b81959-13ed-46eb-a277-da66f672acb5',
        title: 'Myeolmang Ihu ui Segye',
        contentType: 'Manhwa',
      },
      recommendations: [],
    }),
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('A verified title alias must redirect.'); } },
  });
  const response = createResponse();

  await handler(request('manhwa', { slug: 'the-world-after-the-fall' }), response);

  assert.equal(response.statusCode, 301);
  assert.equal(response.headers.location,
    '/manhwa/myeolmang-ihu-ui-segye-md-14b81959-13ed-46eb-a277-da66f672acb5');
});

test('missing manhwa records return 404 while metadata-provider failures remain 503', async () => {
  const handler = createSeoPageHandler({
    getManhwaDetails: async () => {
      const error = new Error('No matching title.');
      error.status = 404;
      error.notFound = true;
      throw error;
    },
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('A confirmed missing comic is a 404.'); } },
  });
  const response = createResponse();

  await handler(request('manhwa', { slug: 'missing-comic' }), response);

  assert.equal(response.statusCode, 404);
  assert.match(response.body, /noindex, nofollow/);

  const providerFailure = createSeoPageHandler({
    getManhwaDetails: async () => {
      throw new Error('Provider unavailable.');
    },
    loadTemplate: async type => templates[type],
    logger: { error() {} },
  });
  const unavailable = createResponse();
  await providerFailure(request('manhwa', { slug: 'manga-md-14b81959-13ed-46eb-a277-da66f672acb5' }), unavailable);
  assert.equal(unavailable.statusCode, 503);
  assert.match(unavailable.body, /noindex, nofollow/);
});

test('category pages render crawlable article links, pagination and a page-specific canonical', async () => {
  const posts = Array.from({ length: 10 }, (_, index) => ({
    id: `review-${index}`,
    title: `Review ${index}`,
    slug: `review-${index}`,
    status: 'published',
    categories: ['Reviews'],
    publishedAt: new Date(Date.UTC(2026, 10, 15 - index)).toISOString(),
  }));
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: createFirestore({ posts }) }),
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('Published category articles must render.'); } },
  });
  const response = createResponse();

  await handler(request('category', { category: 'Reviews', page: '2' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/category\.html\?category=Reviews&amp;page=2"/);
  assert.match(response.body, /href="\/blog\/review-9"/);
  assert.match(response.body, /rel="prev"/);
  assert.doesNotMatch(response.body, /rel="next"/);
  assert.match(response.body, /<script id="categoryBreadcrumbJsonLd" type="application\/ld\+json">/);
});

test('invalid category page numbers return HTTP 400', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: createFirestore() }),
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('Invalid page numbers are client errors.'); } },
  });
  const response = createResponse();

  await handler(request('category', { category: 'Reviews', page: '0' }), response);

  assert.equal(response.statusCode, 400);
});

test('empty categories return noindex HTTP 404', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: createFirestore() }),
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('An empty category is a 404, not a service error.'); } },
  });
  const response = createResponse();

  await handler(request('category', { category: 'No Stories' }), response);

  assert.equal(response.statusCode, 404);
  assert.match(response.body, /noindex, nofollow/);
});

test('author pages render published articles, unique SEO metadata, and Person structured data', async () => {
  const author = {
    id: 'author-amit',
    name: 'Amit',
    slug: 'amit',
    role: 'Anime Writer',
    bio: 'Amit writes anime guides and recommendations.',
    profileImage: 'https://images.example.test/amit.webp',
    socialUrl: 'https://social.example.test/amit',
  };
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        authors: [author],
        posts: [
          { id: 'amit-article', title: 'Amit Article', slug: 'amit-article', status: 'published', authorId: author.id, authorSlug: author.slug },
          { id: 'amit-draft', title: 'Draft', slug: 'amit-draft', status: 'draft', authorId: author.id, authorSlug: author.slug },
          { id: 'amit-private', title: 'Private Article', slug: 'amit-private', status: 'published', private: true, authorId: author.id, authorSlug: author.slug },
          { id: 'amit-hidden', title: 'Hidden Article', slug: 'amit-hidden', status: 'published', visibility: 'private', authorId: author.id, authorSlug: author.slug },
        ],
      }),
    }),
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('A valid author page must render.'); } },
  });
  const response = createResponse();

  await handler(request('author', { slug: 'amit' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<title>Amit \| Anime Writer &amp; Articles \| Animoro<\/title>/);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/author\/amit"/);
  assert.match(response.body, /<h1>Amit<\/h1>/);
  assert.match(response.body, /Amit writes anime guides and recommendations\./);
  assert.match(response.body, /1 published article/);
  assert.match(response.body, /href="\/blog\/amit-article"/);
  assert.doesNotMatch(response.body, /amit-draft|amit-private|amit-hidden/);
  const person = JSON.parse(response.body.match(/<script id="authorPersonJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(person['@type'], 'Person');
  assert.equal(person.name, 'Amit');
  assert.equal(person.url, 'https://www.animoro.in/author/amit');
  assert.equal(person.image, author.profileImage);
  assert.match(response.body, /profile/);
});

test('author profiles capitalize the visible name while preserving stored name in SEO and schema', async () => {
  const handler = createSeoPageHandler({
    getServices: () => ({
      firestore: createFirestore({
        authors: [{ id: 'author-sayed', name: 'sayed shoaib', slug: 'sayed-shoaib' }],
        posts: [{
          id: 'sayed-article',
          title: 'Sayed Article',
          slug: 'sayed-article',
          status: 'published',
          authorId: 'author-sayed',
          authorSlug: 'sayed-shoaib',
        }],
      }),
    }),
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('A valid author page must render.'); } },
  });
  const response = createResponse();

  await handler(request('author', { slug: 'sayed-shoaib' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<title>sayed shoaib \| Anime Writer &amp; Articles \| Animoro<\/title>/);
  assert.match(response.body, /<h1>Sayed Shoaib<\/h1>/);
  const person = JSON.parse(response.body.match(/<script id="authorPersonJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(person.name, 'sayed shoaib');
});

test('invalid author slugs return 404 without querying author records', async () => {
  const handler = createSeoPageHandler({
    getServices() {
      assert.fail('Invalid author slugs should be rejected before database access.');
    },
    loadTemplate: async type => templates[type],
    logger: { error() { assert.fail('Invalid author slugs are not server errors.'); } },
  });
  const response = createResponse();

  await handler(request('author', { slug: '../amit' }), response);

  assert.equal(response.statusCode, 404);
});

test('genre pages are server-rendered with title, canonical, H1, intro and schema', () => {
  const template = '<html><head><title>x</title><meta name="description" content="x" /><link rel="canonical" href="https://www.animoro.in/genres" /></head><body><h1 id="genreTitle"></h1><span id="genreCrumb"></span><div id="genreIntro"></div><div id="genreGuide"></div><div id="genreRelated"></div></body></html>';
  const html = renderGenrePage(template, getGenre('horror'));
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/genre\/horror"/);
  assert.match(html, /<h1 id="genreTitle">[^<]*Horror[^<]*<\/h1>/);
  assert.match(html, /id="genreJsonLd"/);
  assert.match(html, /<div id="genreIntro"><p>/);
});

test('anime collection pages render unique canonical SEO, verified-ranking context and server-rendered cards', async () => {
  const indexabilityUpdates = [];
  const collectionService = fakeCollectionService(collectionItems(), update => indexabilityUpdates.push(update));
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: {} }),
    animeCollectionService: collectionService,
    loadTemplate: async type => type === 'collection' ? collectionTemplate : templates[type],
    logger: { error() { assert.fail('A valid anime collection must render.'); } },
  });
  const response = createResponse();

  await handler(request('collection', { slug: 'best-anime-of-all-time' }), response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<title>Best Anime of All Time \| Animoro<\/title>/);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/best-anime-of-all-time\/"/);
  assert.match(response.body, /<meta name="robots" content="index, follow"/);
  assert.equal((response.body.match(/<h1\b/g) || []).length, 1);
  assert.match(response.body, /Anime 1/);
  assert.match(response.body, /href="\/anime\/anime-1"/);
  assert.match(response.body, /data-anime-collection="best-anime-of-all-time"/);
  assert.doesNotMatch(response.body, /animeListJsonLd|animeFaqJsonLd/);
  const schema = JSON.parse(response.body.match(/<script id="animeCollectionJsonLd" type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(schema['@graph'][0]['@type'], 'CollectionPage');
  assert.equal(schema['@graph'][1]['@type'], 'BreadcrumbList');
  assert.equal(schema['@graph'][2]['itemListElement'].length, 12);
  assert.equal(indexabilityUpdates[0].state.indexable, true);
});

test('anime collection query variants and underfilled collections are noindex with a stable base canonical', async () => {
  const collectionService = fakeCollectionService(collectionItems());
  const handler = createSeoPageHandler({
    getServices: () => ({ firestore: {} }),
    animeCollectionService: collectionService,
    loadTemplate: async type => type === 'collection' ? collectionTemplate : templates[type],
    logger: { error() { assert.fail('Collection filters are not server errors.'); } },
  });
  const response = createResponse();

  await handler({
    method: 'GET',
    query: { type: 'collection', slug: 'best-anime-of-all-time', genre: 'action' },
    url: '/best-anime-of-all-time/?genre=action',
  }, response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<meta name="robots" content="noindex, follow"/);
  assert.match(response.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/best-anime-of-all-time\/"/);
  assert.match(response.body, /Filter by genre/);
});

test('collection directory links all ten collections and invalid collection slugs return 404', async () => {
  const handler = createSeoPageHandler({
    loadTemplate: async type => type === 'collection' ? collectionTemplate : templates[type],
    logger: { error() { assert.fail('Directory and invalid collection routes do not require providers.'); } },
  });
  const directory = createResponse();
  await handler(request('collection', { slug: 'collections' }), directory);

  assert.equal(directory.statusCode, 200);
  assert.match(directory.body, /<title>Anime Collections \| Animoro<\/title>/);
  assert.match(directory.body, /href="https:\/\/www\.animoro\.in\/collections\/"/);
  for (const collection of ANIME_COLLECTIONS) {
    assert.match(directory.body, new RegExp(`href="${collection.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  }

  const missing = createResponse();
  await handler(request('collection', { slug: 'not-a-collection' }), missing);
  assert.equal(missing.statusCode, 404);
});
