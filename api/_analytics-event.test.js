import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';
import { createAnalyticsEventHandler } from './analytics-event.js';

const visitorId = '0123456789abcdef0123456789abcdef';
const sessionId = 'abcdef0123456789abcdef0123456789';
const eventId = '11111111111111111111111111111111';
const requestHeaders = {
  'user-agent': 'Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36',
  'x-vercel-forwarded-for': '203.0.113.10',
};
const rateLimitSecret = 'test-only-analytics-rate-limit-secret';

function makeFirestore(seed = {}) {
  const records = new Map(Object.entries(seed));
  const references = new Map();
  const writes = [];

  function makeRef(collectionName, id, parent = '') {
    const path = `${parent}${collectionName}/${id}`;
    if (references.has(path)) return references.get(path);
    const ref = {
      id,
      path,
      collection(name) {
        return {
          doc(childId) {
            return makeRef(name, childId, `${path}/`);
          },
        };
      },
      async get() {
        const data = records.get(path);
        return { exists: data !== undefined, data: () => data };
      },
    };
    references.set(path, ref);
    return ref;
  }

  const firestore = {
    collection(name) {
      return {
        doc(id) {
          return makeRef(name, id);
        },
        where() {
          return this;
        },
        limit() {
          return this;
        },
        async get() {
          return { docs: [] };
        },
      };
    },
    async runTransaction(callback) {
      return callback({
        async get(ref) {
          const data = records.get(ref.path);
          return { exists: data !== undefined, data: () => data };
        },
        create(ref, data) {
          writes.push({ type: 'create', path: ref.path, data });
          records.set(ref.path, data);
        },
        set(ref, data, options) {
          writes.push({ type: 'set', path: ref.path, data });
          records.set(ref.path, options?.merge ? { ...(records.get(ref.path) || {}), ...data } : data);
        },
        update(ref, data) {
          writes.push({ type: 'update', path: ref.path, data });
          records.set(ref.path, { ...(records.get(ref.path) || {}), ...data });
        },
      });
    },
  };
  return { firestore, records, writes };
}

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

function makeRequest(body, headers = requestHeaders) {
  const visitor = typeof body.visitorId === 'string' ? body.visitorId : visitorId;
  const session = typeof body.sessionId === 'string' ? body.sessionId : sessionId;
  const payload = Buffer.from(JSON.stringify({
    v: visitor,
    s: session,
    e: Date.now() + 30 * 60 * 1000,
  })).toString('base64url');
  const signature = createHmac('sha256', rateLimitSecret).update(payload).digest('base64url');
  return {
    method: 'POST',
    headers: { cookie: `animoro_analytics_consent_proof=${payload}.${signature}`, ...headers },
    body,
  };
}

test('page-view ingestion writes server-side pseudonymous records and daily aggregates', async () => {
  const { firestore, writes } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    rateLimitSecret,
    logger: { error() {} },
  });
  const response = makeResponse();

  await handler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime',
    pageTitle: 'Anime List',
  }), response);

  assert.equal(response.statusCode, 202);
  assert.deepEqual(response.body, { accepted: true, reason: 'recorded' });
  assert.equal(writes.some(write => write.path === `analytics_events/${eventId}`), true);
  assert.equal(writes.some(write => write.path === `analytics_visitors/${visitorId}`), true);
  assert.equal(writes.some(write => write.path === `analytics_sessions/${sessionId}`), true);
  assert.equal(writes.some(write => write.path === `analytics_daily_summaries/2025-02-03`), true);
  assert.equal(writes.some(write => write.path.includes('/visitors/')), true);
  const event = writes.find(write => write.path === `analytics_events/${eventId}`).data;
  assert.equal(event.pagePath, '/anime');
  assert.equal(event.operatingSystem, 'Other');
  assert.equal('ipAddress' in event, false);
});

test('page-view ingestion rejects invalid paths and suppresses bots before writes', async () => {
  const { firestore, writes } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    rateLimitSecret,
    logger: { error() {} },
  });
  const body = { eventType: 'page_view', eventId, visitorId, sessionId, pagePath: '/admin.html' };
  const invalidPathResponse = makeResponse();
  await handler(makeRequest(body), invalidPathResponse);
  assert.equal(invalidPathResponse.statusCode, 400);
  assert.equal(writes.length, 0);

  const botResponse = makeResponse();
  await handler(makeRequest({ ...body, pagePath: '/anime' }, { 'user-agent': 'Googlebot/2.1' }), botResponse);
  assert.equal(botResponse.statusCode, 202);
  assert.equal(botResponse.body.accepted, false);
  assert.equal(writes.some(write => write.path.startsWith('analytics_events/')), false);
  assert.equal(writes.some(write => write.path.startsWith('analytics_quarantine/')), true);
});

test('page-view ingestion rejects draft articles and throttles rapid session events', async () => {
  const { firestore, writes } = makeFirestore({
    [`analytics_sessions/${sessionId}`]: { lastEventAtMillis: Date.parse('2025-02-03T12:00:00.000Z') - 100 },
  });
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    rateLimitSecret,
    logger: { error() {} },
  });
  const draftResponse = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/blog/unpublished-story',
    pageTitle: 'Unpublished Story',
    articleSlug: 'unpublished-story',
  }), draftResponse);
  assert.equal(draftResponse.body.reason, 'article_not_public');

  const throttledResponse = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime',
    pageTitle: 'Anime List',
  }), throttledResponse);
  assert.equal(throttledResponse.body.reason, 'throttled');
  assert.equal(writes.some(write => write.path.startsWith('analytics_events/')), false);
});

test('repeated requests are capped per network address even when session IDs change', async () => {
  const { firestore, records } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    rateLimitSecret,
    maxRequestsPerWindow: 2,
    logger: { error() {} },
  });
  const requestFor = (id, session) => makeRequest({
    eventType: 'page_view',
    eventId: id,
    visitorId,
    sessionId: session,
    pagePath: '/anime',
    pageTitle: 'Anime List',
  });
  const first = makeResponse();
  const second = makeResponse();
  const third = makeResponse();

  await handler(requestFor(eventId, sessionId), first);
  await handler(requestFor('22222222222222222222222222222222', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'), second);
  await handler(requestFor('33333333333333333333333333333333', 'cccccccccccccccccccccccccccccccc'), third);

  assert.equal(first.body.accepted, true);
  assert.equal(second.body.accepted, true);
  assert.equal(third.statusCode, 429);
  assert.equal([...records.keys()].filter(path => path.startsWith('analytics_rate_limits/')).length, 1);
});

test('duplicate page-view IDs do not create a second analytics event', async () => {
  const { firestore, writes } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    rateLimitSecret,
    logger: { error() {} },
  });
  const body = {
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime',
    pageTitle: 'Anime List',
  };
  const first = makeResponse();
  const duplicate = makeResponse();
  await handler(makeRequest(body), first);
  await handler(makeRequest(body), duplicate);

  assert.equal(first.body.reason, 'recorded');
  assert.equal(duplicate.body.reason, 'duplicate');
  assert.equal(writes.filter(write => write.path === `analytics_events/${eventId}`).length, 1);
});

test('malformed payloads and missing rate-limit configuration fail closed', async () => {
  const { firestore, writes } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    rateLimitSecret,
    logger: { error() {} },
  });
  const malformed = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime',
    pageTitle: 'Anime List',
    injectedField: true,
  }), malformed);
  assert.equal(malformed.statusCode, 400);
  assert.equal(writes.length, 0);

  const malformedJson = makeResponse();
  await handler(makeRequest('{not-json'), malformedJson);
  assert.equal(malformedJson.statusCode, 400);

  const missingIp = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime',
    pageTitle: 'Anime List',
  }, { 'user-agent': requestHeaders['user-agent'] }), missingIp);
  assert.equal(missingIp.statusCode, 503);

  const missingSecretHandler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    rateLimitSecret: '',
    logger: { error() {} },
  });
  const missingSecret = makeResponse();
  await missingSecretHandler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime',
    pageTitle: 'Anime List',
  }), missingSecret);
  assert.equal(missingSecret.statusCode, 503);
});

test('consent grants and revokes produce server-verifiable cookies', async () => {
  const { firestore } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    rateLimitSecret,
    logger: { error() {} },
  });
  const grant = makeResponse();
  await handler(makeRequest({
    eventType: 'consent_grant',
    visitorId,
    sessionId,
  }), grant);
  assert.equal(grant.statusCode, 202);
  assert.equal(grant.body.accepted, true);
  assert.match(grant.headers['Set-Cookie'], /^animoro_analytics_consent_proof=/);
  assert.match(grant.headers['Set-Cookie'], /HttpOnly/);

  const revoke = makeResponse();
  await handler(makeRequest({
    eventType: 'consent_revoke',
    visitorId,
    sessionId,
  }), revoke);
  assert.equal(revoke.statusCode, 202);
  assert.match(revoke.headers['Set-Cookie'], /Max-Age=0/);
});

test('production consent grant requires same-origin browser headers', async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const { firestore } = makeFirestore();
    const handler = createAnalyticsEventHandler({
      getServices: () => ({ firestore }),
      clock: () => new Date('2025-02-03T12:00:00.000Z'),
      rateLimitSecret,
      logger: { error() {} },
    });
    const blocked = makeResponse();
    await handler(makeRequest({
      eventType: 'consent_grant',
      visitorId,
      sessionId,
    }, { 'user-agent': requestHeaders['user-agent'] }), blocked);
    assert.equal(blocked.statusCode, 403);

    const allowed = makeResponse();
    await handler(makeRequest({
      eventType: 'consent_grant',
      visitorId,
      sessionId,
    }, { origin: 'https://www.animoro.in', 'user-agent': requestHeaders['user-agent'] }), allowed);
    assert.equal(allowed.statusCode, 202);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test('page views reject missing consent and client-provided anime identity', async () => {
  const { firestore, writes } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    rateLimitSecret,
    logger: { error() {} },
  });
  const noConsent = makeResponse();
  await handler({
    method: 'POST',
    headers: requestHeaders,
    body: {
      eventType: 'page_view',
      eventId,
      visitorId,
      sessionId,
      pagePath: '/anime/one-piece--21',
      pageTitle: 'One Piece',
    },
  }, noConsent);
  assert.equal(noConsent.statusCode, 403);
  assert.equal(writes.length, 0);

  const spoofed = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime/one-piece--21',
    pageTitle: 'One Piece',
    animeId: 'mal:999',
    animeSlug: 'fabricated',
    animeTitle: 'Fabricated',
  }), spoofed);
  assert.equal(spoofed.statusCode, 400);
  assert.equal(writes.length, 0);
});

test('MAL identities require a matching trusted catalogue record', async () => {
  const { firestore, writes } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    rateLimitSecret,
    logger: { error() {} },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        data: { mal_id: 20, title: 'Naruto', title_english: 'Naruto' },
      }),
    }),
  });
  const mismatchedId = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime/one-piece--21',
    pageTitle: 'One Piece',
  }), mismatchedId);
  assert.equal(mismatchedId.body.reason, 'anime_not_public_or_ambiguous');
  assert.equal(writes.filter(write => write.path.startsWith('analytics_events/')).length, 0);

  const mismatchedSlug = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId: '22222222222222222222222222222222',
    visitorId,
    sessionId,
    pagePath: '/anime/naruto--20',
    pageTitle: 'Naruto',
  }, requestHeaders), mismatchedSlug);
  assert.equal(mismatchedSlug.body.reason, 'recorded');
  assert.equal(writes.filter(write => write.path.startsWith('analytics_events/')).length, 1);
});

test('canonical anime replay and session rotation do not create duplicate rankings', async () => {
  const { firestore, writes } = makeFirestore();
  const handler = createAnalyticsEventHandler({
    getServices: () => ({ firestore }),
    clock: () => new Date('2025-02-03T12:00:00.000Z'),
    rateLimitSecret,
    logger: { error() {} },
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        data: { mal_id: 21, title: 'One Piece', title_english: 'One Piece' },
      }),
    }),
  });
  const first = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId,
    visitorId,
    sessionId,
    pagePath: '/anime/one-piece--21',
    pageTitle: 'One Piece',
  }), first);
  assert.equal(first.body.reason, 'recorded');

  const rotated = makeResponse();
  await handler(makeRequest({
    eventType: 'page_view',
    eventId: '22222222222222222222222222222222',
    visitorId,
    sessionId: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    pagePath: '/anime/one-piece--21',
    pageTitle: 'One Piece',
  }), rotated);
  assert.equal(rotated.body.reason, 'canonical_replay');
  assert.equal(writes.filter(write => write.path.startsWith('analytics_events/')).length, 1);
});
