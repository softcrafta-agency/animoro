import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  collectLiveDiscovery,
  createLiveDiscoveryHandler,
  parseLiveRss,
} from './live-discovery.js';

const FIXED_DATE = new Date('2026-04-14T12:00:00.000Z');

function createResponse() {
  return {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
    },
  };
}

function createFirestore(initialValue = null) {
  const state = { value: initialValue, writes: 0 };
  const firestore = {
    collection(name) {
      assert.equal(name, 'live_discovery_cache');
      return {
        doc(id) {
          assert.equal(id, 'latest');
          return {
            async get() {
              return { exists: state.value !== null, data: () => state.value };
            },
            async set(value) {
              state.value = value;
              state.writes += 1;
            },
          };
        },
      };
    },
  };
  return { firestore, state };
}

function readBody(response) {
  return JSON.parse(response.body);
}

test('RSS parser handles entities, dates, Atom links, and rejects unsafe URLs', () => {
  const items = parseLiveRss(`
    <rss><channel>
      <item><title>Anime &amp; More</title><link>https://example.com/news?utm_source=rss</link>
        <description><![CDATA[<p>New &amp; official</p>]]></description>
        <pubDate>Tue, 14 Apr 2026 10:00:00 GMT</pubDate>
      </item>
      <entry><title>Unsafe</title><link href="javascript:alert(1)" /></entry>
      <item><title>Invalid date</title><link>https://example.com/invalid</link><pubDate>bad</pubDate></item>
    </channel></rss>
  `);

  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Anime & More');
  assert.equal(items[0].url, 'https://example.com/news');
  assert.equal(items[0].summary, 'New & official');
  assert.equal(items[0].publishedAt, '2026-04-14T10:00:00.000Z');
  assert.equal(items[1].publishedAt, null);
});

test('provider sync deduplicates source URLs and labels all announcements pending verification', async () => {
  const sources = [
    { id: 'source-a', name: 'Source A', url: 'https://a.example/feed' },
    { id: 'source-b', name: 'Source B', url: 'https://b.example/feed' },
  ];
  const feeds = [
    '<rss><item><title>Actual announcement</title><link>https://example.com/story</link></item></rss>',
    '<rss><item><title>Duplicate</title><link>https://example.com/story</link></item></rss>',
  ];
  const result = await collectLiveDiscovery({
    sources,
    now: () => FIXED_DATE,
    fetchImpl: async () => ({ ok: true, text: async () => feeds.shift() }),
  });

  assert.equal(result.successfulProviderCount, 2);
  assert.equal(result.snapshot.events.length, 0);
  assert.equal(result.snapshot.announcements.length, 1);
  assert.equal(result.snapshot.announcements[0].headline, 'Actual announcement');
  assert.equal(result.snapshot.announcements[0].verificationStatus, 'pending');
  assert.deepEqual(result.snapshot.providerStatus.map(provider => provider.status), ['ok', 'ok']);
});

test('provider failures are surfaced and do not produce successful provider counts', async () => {
  const result = await collectLiveDiscovery({
    sources: [{ id: 'offline', name: 'Offline', url: 'https://offline.example/feed' }],
    fetchImpl: async () => { throw new Error('network unavailable'); },
  });

  assert.equal(result.successfulProviderCount, 0);
  assert.equal(result.snapshot.announcements.length, 0);
  assert.equal(result.snapshot.providerStatus[0].status, 'error');
  assert.match(result.snapshot.providerStatus[0].lastError, /network unavailable/);
});

test('authorized cron sync persists a validated provider snapshot', async t => {
  const previousSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-secret';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  });

  const { firestore, state } = createFirestore();
  const handler = createLiveDiscoveryHandler({
    getServices: () => ({ firestore }),
    collect: async () => ({
      successfulProviderCount: 1,
      snapshot: {
        version: 1,
        synchronizedAt: FIXED_DATE.toISOString(),
        events: [],
        announcements: [{
          id: 'live-source-story',
          headline: 'Real sourced announcement',
          summary: 'Source summary',
          sourceUrl: 'https://example.com/story',
          sourceName: 'Source',
          providerId: 'source',
          publishedAt: null,
          discoveredAt: FIXED_DATE.toISOString(),
          verificationStatus: 'pending',
        }],
        providerStatus: [{
          id: 'source',
          name: 'Source',
          status: 'ok',
          lastSyncAt: FIXED_DATE.toISOString(),
          lastError: null,
          itemCount: 0,
        }],
      },
    }),
    logger: { error() {} },
  });
  const response = createResponse();

  await handler({
    method: 'GET',
    query: { sync: '1' },
    headers: { authorization: 'Bearer test-secret' },
  }, response);

  assert.equal(response.statusCode, 200);
  assert.equal(readBody(response).ok, true);
  assert.equal(state.writes, 1);
  assert.equal(state.value.synchronizedAt, FIXED_DATE.toISOString());

  const publicResponse = createResponse();
  await handler({ method: 'GET', query: {}, headers: {} }, publicResponse);
  assert.equal(publicResponse.statusCode, 200);
  assert.equal(readBody(publicResponse).announcements[0].headline, 'Real sourced announcement');
});

test('unauthorized cron requests do not initialize storage or fetch providers', async t => {
  const previousSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-secret';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  });

  let initialized = false;
  const handler = createLiveDiscoveryHandler({
    getServices: () => { initialized = true; return {}; },
    logger: { error() {} },
  });
  const response = createResponse();

  await handler({ method: 'GET', query: { sync: '1' }, headers: {} }, response);

  assert.equal(response.statusCode, 401);
  assert.equal(initialized, false);
});

test('all provider failures preserve the previous cache', async t => {
  const previousSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-secret';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previousSecret;
  });

  const { firestore, state } = createFirestore({ version: 1 });
  const handler = createLiveDiscoveryHandler({
    getServices: () => ({ firestore }),
    collect: async () => ({
      successfulProviderCount: 0,
      snapshot: { providerStatus: [{ id: 'offline', status: 'error' }] },
    }),
    logger: { error() {} },
  });
  const response = createResponse();

  await handler({
    method: 'GET',
    query: { sync: '1' },
    headers: { authorization: 'Bearer test-secret' },
  }, response);

  assert.equal(response.statusCode, 502);
  assert.equal(state.writes, 0);
  assert.deepEqual(state.value, { version: 1 });
});

test('public feed returns cached JSON and fails explicitly when no cache exists', async () => {
  const cachedSnapshot = {
    version: 1,
    synchronizedAt: FIXED_DATE.toISOString(),
    events: [],
    announcements: [],
    providerStatus: [],
  };
  const { firestore } = createFirestore(cachedSnapshot);
  const handler = createLiveDiscoveryHandler({
    getServices: () => ({ firestore }),
    logger: { error() {} },
  });
  const response = createResponse();

  await handler({ method: 'GET', query: {}, headers: {} }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(readBody(response), cachedSnapshot);
  assert.match(response.headers['Cache-Control'], /max-age=60/);

  const emptyHandler = createLiveDiscoveryHandler({
    getServices: () => ({ firestore: createFirestore().firestore }),
    logger: { error() {} },
  });
  const emptyResponse = createResponse();
  await emptyHandler({ method: 'GET', query: {}, headers: {} }, emptyResponse);
  assert.equal(emptyResponse.statusCode, 503);
  assert.match(readBody(emptyResponse).error, /not been synchronized/);
});

test('discovery endpoint allows GET only', async () => {
  const handler = createLiveDiscoveryHandler({ logger: { error() {} } });
  const response = createResponse();

  await handler({ method: 'POST', query: {}, headers: {} }, response);

  assert.equal(response.statusCode, 405);
  assert.equal(response.headers.Allow, 'GET');
});

test('Vercel schedules discovery sync and serves the existing JSON URL', async () => {
  const vercel = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));

  assert.ok(vercel.crons.some(cron =>
    cron.path === '/api/analytics?service=live-discovery&sync=1' && cron.schedule === '*/30 * * * *'
  ));
  assert.ok(vercel.rewrites.some(route =>
    route.source === '/live-discovery.json' &&
    route.destination === '/api/analytics?service=live-discovery'
  ));
});
