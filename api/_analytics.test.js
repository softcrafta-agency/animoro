import assert from 'node:assert/strict';
import test from 'node:test';
import { Timestamp } from 'firebase-admin/firestore';
import {
  createAnalyticsHandler,
  readPreaggregatedRanking,
  RANKING_READ_CEILING,
} from './analytics.js';

function makeResponse() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = JSON.parse(body);
      return this;
    },
  };
}

function makeRequest(query = {}, method = 'GET') {
  return { method, query, headers: {} };
}

function makePerformanceFirestore(events, posts) {
  const queryTrace = [];

  class Query {
    constructor(name, filters = [], pageSize = Infinity, cursorId = '') {
      this.name = name;
      this.filters = filters;
      this.pageSize = pageSize;
      this.cursorId = cursorId;
    }

    where(field, operator, value) {
      queryTrace.push({ name: this.name, field, operator, value });
      return new Query(this.name, [...this.filters, { field, operator, value }], this.pageSize, this.cursorId);
    }

    orderBy() {
      return this;
    }

    limit(pageSize) {
      return new Query(this.name, this.filters, pageSize, this.cursorId);
    }

    startAfter(document) {
      return new Query(this.name, this.filters, this.pageSize, document.id);
    }

    async get() {
      let docs = (this.name === 'analytics_events' ? events : posts).map((data, index) => ({
        id: data.id || String(index),
        data: () => data,
      }));
      docs = docs.filter(document => this.filters.every(({ field, operator, value }) => {
        const actual = document.data()[field];
        const actualValue = actual?.toMillis?.() ?? actual;
        const expectedValue = value?.toMillis?.() ?? value;
        if (operator === '==') return actualValue === expectedValue;
        if (operator === '>=') return actualValue >= expectedValue;
        if (operator === '<') return actualValue < expectedValue;
        return false;
      }));
      if (this.name === 'analytics_events') {
        docs.sort((left, right) => left.data().timestamp.toMillis() - right.data().timestamp.toMillis());
      }
      if (this.cursorId) {
        docs = docs.slice(docs.findIndex(document => document.id === this.cursorId) + 1);
      }
      return { docs: docs.slice(0, this.pageSize) };
    }
  }

  return {
    queryTrace,
    collection(name) {
      return {
        where(field, operator, value) {
          queryTrace.push({ name, field, operator, value });
          return new Query(name, [{ field, operator, value }]);
        },
      };
    },
  };
}

function makePageView(id, timestamp, visitorId, articleId = '') {
  return {
    id,
    eventType: 'page_view',
    timestamp: Timestamp.fromDate(new Date(timestamp)),
    visitorId,
    ...(articleId ? { articleId, articleTitle: 'Article A', articleSlug: 'article-a' } : {}),
  };
}

test('analytics dashboard API requires verified admin authorization', async () => {
  const handler = createAnalyticsHandler({
    authorize: async () => ({ authorized: false, status: 403, message: 'Admin access required.' }),
    logger: { error() {} },
  });
  const response = makeResponse();

  await handler(makeRequest({ mode: 'summary', startDate: '2025-02-03', endDate: '2025-02-03' }), response);

  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.body, { error: 'Admin access required.' });
});

test('performance endpoint compares complete India days using consented page-view events', async () => {
  const firestore = makePerformanceFirestore([
    makePageView('outside-before', '2025-02-01T18:29:59.999Z', 'ignored'),
    makePageView('previous-article', '2025-02-01T18:30:00.000Z', 'visitor-one', 'article-a'),
    makePageView('previous-home', '2025-02-02T18:29:59.999Z', 'visitor-one'),
    makePageView('selected-article-one', '2025-02-02T18:30:00.000Z', 'visitor-one', 'article-a'),
    makePageView('selected-home', '2025-02-03T17:00:00.000Z', 'visitor-one'),
    makePageView('selected-article-two', '2025-02-03T18:29:59.999Z', 'visitor-two', 'article-a'),
    {
      eventType: 'interaction',
      timestamp: Timestamp.fromDate(new Date('2025-02-03T17:30:00.000Z')),
      visitorId: 'interaction-visitor',
    },
    makePageView('outside-after', '2025-02-03T18:30:00.000Z', 'ignored'),
  ], [
    { id: 'article-a', status: 'published', title: 'Article A', slug: 'article-a', category: 'News' },
    { id: 'article-b', status: 'published', title: 'Article B', slug: 'article-b', category: 'Reviews' },
    { id: 'article-draft', status: 'draft', title: 'Draft article', slug: 'draft-article' },
  ]);
  const handler = createAnalyticsHandler({
    authorize: async () => ({ authorized: true, services: { firestore } }),
    clock: () => new Date('2025-02-04T00:00:00.000Z'),
    logger: { error() {} },
  });
  const response = makeResponse();

  await handler(makeRequest({ mode: 'performance', date: '2025-02-03' }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.timeZone, 'Asia/Kolkata');
  assert.deepEqual(response.body.chart, [
    { date: '2025-02-02', pageViews: 2 },
    { date: '2025-02-03', pageViews: 3 },
  ]);
  assert.deepEqual(response.body.summary, {
    pageViews: 3,
    uniqueVisitors: 2,
    articleViews: 2,
    publishedArticles: 2,
    previousDayPageViews: 2,
    change: 1,
    changePercent: 50,
    trend: 'up',
  });
  assert.equal(response.body.topArticles[0].id, 'article-a');
  assert.equal(response.body.topArticles[0].pageViews, 2);
  assert.equal(response.body.summary.publishedArticles, 2);
  assert.equal(response.body.lowestArticles[0].id, 'article-b');
  assert.equal(response.body.lowestArticles[0].yesterdayViews, 0);
  assert.equal(firestore.queryTrace.some(query => query.name === 'analytics_events' && query.field === 'eventType'), false);
  assert.deepEqual(
    firestore.queryTrace.filter(query => query.name === 'analytics_events').map(query => [
      query.field,
      query.operator,
      query.value.toDate().toISOString(),
    ]),
    [
      ['timestamp', '>=', '2025-02-01T18:30:00.000Z'],
      ['timestamp', '<', '2025-02-03T18:30:00.000Z'],
    ],
  );
});

test('default performance date and boundaries follow Asia/Kolkata, including midnight UTC', async () => {
  const firestore = makePerformanceFirestore([], []);
  const handler = createAnalyticsHandler({
    authorize: async () => ({ authorized: true, services: { firestore } }),
    clock: () => new Date('2026-11-05T20:00:00.000Z'),
    logger: { error() {} },
  });
  const response = makeResponse();

  await handler(makeRequest({ mode: 'performance' }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.date, '2026-11-05');
  assert.equal(response.body.previousDate, '2026-11-04');
  assert.deepEqual(response.body.chart, [
    { date: '2026-11-04', pageViews: 0 },
    { date: '2026-11-05', pageViews: 0 },
  ]);
  assert.deepEqual(
    firestore.queryTrace.filter(query => query.name === 'analytics_events').map(query => query.value.toDate().toISOString()),
    ['2026-11-03T18:30:00.000Z', '2026-11-05T18:30:00.000Z'],
  );
  assert.deepEqual(response.body.topArticles, []);
  assert.deepEqual(response.body.lowestArticles, []);
  assert.equal(response.body.summary.pageViews, 0);
  assert.equal(response.body.summary.uniqueVisitors, 0);
});

test('performance endpoint paginates large event sets without truncating counts', async () => {
  const events = Array.from({ length: 501 }, (_, index) =>
    makePageView(
      `event-${index}`,
      new Date(Date.parse('2025-02-02T18:30:00.000Z') + index * 1000).toISOString(),
      'same-visitor',
    )
  );
  const firestore = makePerformanceFirestore(events, []);
  const handler = createAnalyticsHandler({
    authorize: async () => ({ authorized: true, services: { firestore } }),
    clock: () => new Date('2025-02-04T00:00:00.000Z'),
    logger: { error() {} },
  });
  const response = makeResponse();

  await handler(makeRequest({ mode: 'performance', date: '2025-02-03' }), response);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.summary.pageViews, 501);
  assert.equal(response.body.summary.uniqueVisitors, 1);
});

test('performance endpoint reports missing composite indexes without hiding or fabricating analytics', async () => {
  const firestore = makePerformanceFirestore([], []);
  const errors = [];
  firestore.collection = () => ({
    where() {
      throw Object.assign(new Error('Missing Firestore composite index.'), { code: 'failed-precondition' });
    },
  });
  const handler = createAnalyticsHandler({
    authorize: async () => ({ authorized: true, services: { firestore } }),
    clock: () => new Date('2025-02-04T00:00:00.000Z'),
    logger: { error(message, error) { errors.push({ message, error }); } },
  });
  const response = makeResponse();

  await handler(makeRequest({ mode: 'performance', date: '2025-02-03' }), response);

  assert.equal(response.statusCode, 503);
  assert.equal(response.body.code, 'FIRESTORE_INDEX_REQUIRED');
  assert.match(response.body.error, /required composite index/);
  assert.equal(response.body.summary, undefined);
  assert.equal(errors[0].message, 'Analytics performance query failed.');
  assert.equal(errors[0].error.code, 'failed-precondition');
});

test('performance endpoint rejects invalid and incomplete reporting dates', async () => {
  const handler = createAnalyticsHandler({
    authorize: async () => ({ authorized: true, services: { firestore: {} } }),
    clock: () => new Date('2025-02-04T00:00:00.000Z'),
    logger: { error() {} },
  });

  for (const date of ['2025-02-30', '2025-02-04']) {
    const response = makeResponse();
    await handler(makeRequest({ mode: 'performance', date }), response);
    assert.equal(response.statusCode, 400);
  }
});

test('unauthenticated analytics requests return 401 before querying analytics data', async () => {
  const handler = createAnalyticsHandler({ logger: { error() {} } });
  const response = makeResponse();

  await handler(makeRequest({
    mode: 'summary',
    startDate: '2025-02-03',
    endDate: '2025-02-03',
  }), response);

  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, { error: 'Authentication required.' });
});

test('ranking API reads bounded all-time preaggregates and preserves retained-history disclosure', async () => {
  const firestore = {
    collection(name) {
      assert.equal(name, 'anime_ranking_totals');
      return {
        orderBy(field, direction) {
          assert.equal(field, 'views');
          assert.equal(direction, 'desc');
          return this;
        },
        limit(limit) {
          assert.equal(limit, 50);
          return this;
        },
        async get() {
          return {
            docs: [
              { data: () => ({ animeId: 'mal:21', slug: 'one-piece--21', views: 12 }) },
              { data: () => ({ animeId: 'mal:20', slug: 'naruto--20', views: 8 }) },
            ],
          };
        },
      };
    },
  };
  const handler = createAnalyticsHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2026-12-21T08:50:35.588Z'),
    logger: { error() {} },
  });
  const response = makeResponse();
  await handler(makeRequest({ mode: 'rankings', period: 'all', limit: '10' }), response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.items.map(item => item.slug), ['one-piece--21', 'naruto--20']);
  assert.match(response.body.source, /post-ranking-aggregation period/);
  assert.equal(response.body.lastUpdatedAt, null);
  assert.equal(response.headers['Cache-Control'], 'public, max-age=15, s-maxage=30');
});

test('weekly ranking API reads only preaggregated UTC day buckets', async () => {
  const queriedBuckets = [];
  const firestore = {
    collectionGroup(name) {
      assert.equal(name, 'anime');
      return {
        where(field, operator, value) {
          assert.equal(field, 'bucket');
          assert.equal(operator, '==');
          queriedBuckets.push(value);
          return this;
        },
        orderBy(field, direction) {
          assert.equal(field, 'views');
          assert.equal(direction, 'desc');
          return this;
        },
        limit(limit) {
          assert.equal(limit, 50);
          return this;
        },
        async get() {
          return {
            docs: [
              { data: () => ({ animeId: 'mal:21', slug: 'one-piece--21', views: 2 }) },
            ],
          };
        },
      };
    },
  };
  const handler = createAnalyticsHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2026-12-21T08:50:35.588Z'),
    logger: { error() {} },
  });
  const response = makeResponse();
  await handler(makeRequest({ mode: 'rankings', period: 'week', limit: '10' }), response);
  assert.equal(response.statusCode, 200, JSON.stringify(response.body));
  assert.deepEqual(queriedBuckets, [
    '2026-12-21',
  ]);
  assert.equal(response.body.items[0].views, 2);
});

function rankingDocument(index, views = 1) {
  return {
    id: `rank-${index}`,
    ref: { path: `anime_ranking_totals/rank-${index}` },
    data: () => ({
      animeId: `mal:${index}`,
      slug: `anime-${index}`,
      views,
    }),
  };
}

function allTimeFirestore({ pages = [], repeatCursor = false } = {}) {
  let pageIndex = 0;
  let previousCursor = '';
  return {
    collection(name) {
      assert.equal(name, 'anime_ranking_totals');
      return {
        orderBy() {
          return this;
        },
        limit(size) {
          assert.equal(size, 50);
          return this;
        },
        startAfter(document) {
          const identity = document?.ref?.path || document?.id || '';
          if (repeatCursor && identity === previousCursor) return this;
          previousCursor = identity;
          pageIndex += 1;
          return this;
        },
        async get() {
          const page = pages[pageIndex] || [];
          return { docs: page };
        },
      };
    },
  };
}

test('ranking pagination handles exact page multiples, empty final pages, and duplicate cursors', async () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  const exactPages = Array.from({ length: 50 }, (_, index) => rankingDocument(index + 1));
  const exactFirestore = allTimeFirestore({ pages: [exactPages, []] });
  const exact = await readPreaggregatedRanking(exactFirestore, 'all', now, { maxReads: 100 });
  assert.equal(exact.complete, true);
  assert.equal(exact.readCount, 50);
  assert.equal(exact.items.length, 50);

  const repeated = allTimeFirestore({
    pages: [exactPages, exactPages],
    repeatCursor: true,
  });
  const duplicate = await readPreaggregatedRanking(repeated, 'all', now, { maxReads: 100 });
  assert.equal(duplicate.complete, false);
  assert.equal(duplicate.partial, undefined);
  assert.equal(duplicate.readCount, 100);
});

test('ranking pagination aggregates across pages and stops at the configured read ceiling', async () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  const firstPage = Array.from({ length: 50 }, (_, index) => rankingDocument(index + 1, 2));
  const secondPage = Array.from({ length: 20 }, (_, index) => rankingDocument(index + 51, 1));
  const pagedFirestore = allTimeFirestore({ pages: [firstPage, secondPage, []] });
  const paged = await readPreaggregatedRanking(pagedFirestore, 'all', now, { maxReads: 100 });
  assert.equal(paged.complete, true);
  assert.equal(paged.readCount, 70);
  assert.equal(paged.items.length, 70);
  assert.equal(paged.items[0].views, 2);

  const ceilingFirestore = allTimeFirestore({
    pages: [firstPage, Array.from({ length: 50 }, (_, index) => rankingDocument(index + 51, 1))],
  });
  const ceiling = await readPreaggregatedRanking(ceilingFirestore, 'all', now, { maxReads: 100 });
  assert.equal(ceiling.complete, false);
  assert.equal(ceiling.readCount, 100);
  assert.equal(ceiling.readCeiling, 100);
});

test('ranking read ceiling is shared, strictly bounded, and uses the remaining allowance', async () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  let requestedLimits = [];
  let reads = 0;
  const firestore = {
    collection(name) {
      assert.equal(name, 'anime_ranking_totals');
      return {
        orderBy() { return this; },
        limit(size) {
          requestedLimits.push(size);
          return this;
        },
        startAfter() { return this; },
        async get() {
          const remaining = 1000 - reads;
          const requested = requestedLimits[requestedLimits.length - 1];
          const size = Math.min(requested, remaining);
          const page = Array.from({ length: size }, (_, index) =>
            rankingDocument(reads + index + 1, 1)
          );
          reads += page.length;
          return { docs: page };
        },
      };
    },
  };

  const ranking = await readPreaggregatedRanking(firestore, 'all', now, {
    maxReads: 1000,
  });
  assert.equal(ranking.readCount, 1000);
  assert.equal(ranking.readCount <= ranking.readCeiling, true);
  assert.equal(ranking.complete, false);
  assert.equal(requestedLimits.at(-1), 50);
  assert.equal(requestedLimits.every(limit => limit <= 50), true);
  assert.equal(requestedLimits.length, 20);
});

test('final ranking query requests only remaining read allowance', async () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  let requestedLimits = [];
  let reads = 0;
  const firestore = {
    collection(name) {
      assert.equal(name, 'anime_ranking_totals');
      return {
        orderBy() { return this; },
        limit(size) {
          requestedLimits.push(size);
          return this;
        },
        startAfter() { return this; },
        async get() {
          const remaining = 67 - reads;
          const requested = requestedLimits[requestedLimits.length - 1];
          const size = Math.min(requested, remaining);
          const page = Array.from({ length: size }, (_, index) =>
            rankingDocument(reads + index + 1, 1)
          );
          reads += page.length;
          return { docs: page };
        },
      };
    },
  };

  const ranking = await readPreaggregatedRanking(firestore, 'all', now, {
    maxReads: 67,
  });
  assert.deepEqual(requestedLimits, [50, 17]);
  assert.equal(ranking.readCount, 67);
  assert.equal(ranking.readCount <= 67, true);
  assert.equal(ranking.complete, false);
});

test('ranking API exposes incomplete status and preserves available results', async () => {
  const handler = createAnalyticsHandler({
    getServices: () => ({
      firestore: allTimeFirestore({
        pages: [
          Array.from({ length: 50 }, (_, index) => rankingDocument(index + 1, 1)),
          Array.from({ length: 50 }, (_, index) => rankingDocument(index + 51, 1)),
        ],
      }),
    }),
    clock: () => new Date('2026-12-21T12:00:00.000Z'),
    logger: { error() {} },
  });
  const previousCeiling = process.env.ANIME_RANKING_MAX_READS;
  process.env.ANIME_RANKING_MAX_READS = '100';
  try {
    const response = makeResponse();
    await handler(makeRequest({ mode: 'rankings', period: 'all' }), response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.complete, false);
    assert.equal(response.body.partial, true);
    assert.equal(response.body.readCount, 100);
    assert.equal(response.body.readCeiling, 100);
    assert.equal(response.body.items.length, 100);
  } finally {
    if (previousCeiling === undefined) delete process.env.ANIME_RANKING_MAX_READS;
    else process.env.ANIME_RANKING_MAX_READS = previousCeiling;
  }
});

test('all four ranking periods return valid period windows and all-time aggregate results', async () => {
  const now = new Date('2026-12-21T12:00:00.000Z');
  for (const period of ['today', 'week', 'month', 'all']) {
    const firestore = period === 'all'
      ? allTimeFirestore({ pages: [[rankingDocument(1, 3)]] })
      : {
          collectionGroup() {
            return {
              where() { return this; },
              orderBy() { return this; },
              limit() { return this; },
              async get() {
                return { docs: [rankingDocument(1, 3)] };
              },
            };
          },
        };
    const ranking = await readPreaggregatedRanking(firestore, period, now, { maxReads: 100 });
    assert.equal(ranking.complete, true);
    assert.equal(ranking.items[0].animeId, 'mal:1');
    assert.ok(ranking.items[0].views >= 3);
  }
});

test('Preview ranking falls back to the existing production ranking API when Firebase Admin is unavailable', async () => {
  const previousEnvironment = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = 'preview';
  try {
    let requestedUrl;
    const handler = createAnalyticsHandler({
      getServices: () => {
        throw new Error('Firebase Admin is not configured.');
      },
      clock: () => new Date('2026-12-21T12:00:00.000Z'),
      fetchImpl: async url => {
        requestedUrl = url.toString();
        return {
          ok: true,
          async json() {
            return {
              period: 'week',
              items: [{ animeId: 'mal:20', slug: 'naruto--20', views: 3 }],
              complete: true,
              partial: false,
            };
          },
        };
      },
      logger: { error() {}, warn() {} },
    });
    const response = makeResponse();
    await handler(makeRequest({ mode: 'rankings', period: 'week' }), response);

    assert.equal(requestedUrl, 'https://www.animoro.in/api/ranking?period=week');
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.previewFallback, true);
    assert.equal(response.body.complete, true);
    assert.equal(response.body.partial, false);
    assert.equal(response.body.items[0].slug, 'naruto--20');
  } finally {
    if (previousEnvironment === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousEnvironment;
  }
});

test('Preview ranking fallback preserves partial status', async () => {
  const previousEnvironment = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = 'preview';
  try {
    const handler = createAnalyticsHandler({
      getServices: () => {
        throw new Error('Firebase Admin is not configured.');
      },
      fetchImpl: async () => ({
        ok: true,
        async json() {
          return {
            period: 'week',
            items: [{ animeId: 'mal:20', slug: 'naruto--20', views: 3 }],
            complete: false,
            partial: true,
          };
        },
      }),
      logger: { error() {}, warn() {} },
    });
    const response = makeResponse();
    await handler(makeRequest({ mode: 'rankings', period: 'week' }), response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.body.complete, false);
    assert.equal(response.body.partial, true);
  } finally {
    if (previousEnvironment === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousEnvironment;
  }
});

test('ranking API rejects unsupported periods', async () => {
  const handler = createAnalyticsHandler({
    getServices: () => ({ firestore: {} }),
    clock: () => new Date('2026-12-21T08:50:35.588Z'),
    logger: { error() {} },
  });
  const response = makeResponse();
  await handler(makeRequest({ mode: 'rankings', period: 'year' }), response);
  assert.equal(response.statusCode, 400);
});

test('analytics dashboard API rejects invalid dates, unsupported modes, and methods', async () => {
  const handler = createAnalyticsHandler({
    authorize: async () => ({
      authorized: true,
      services: { firestore: {} },
    }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    logger: { error() {} },
  });

  const invalidDate = makeResponse();
  await handler(makeRequest({ startDate: '2025-01-01', endDate: '2025-04-01' }), invalidDate);
  assert.equal(invalidDate.statusCode, 400);

  const unsupportedMode = makeResponse();
  await handler(makeRequest({ mode: 'unknown', startDate: '2025-02-03', endDate: '2025-02-03' }), unsupportedMode);
  assert.equal(unsupportedMode.statusCode, 400);

  const wrongMethod = makeResponse();
  await handler(makeRequest({}, 'POST'), wrongMethod);
  assert.equal(wrongMethod.statusCode, 405);
  assert.equal(wrongMethod.headers.Allow, 'GET');
});
