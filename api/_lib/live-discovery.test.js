import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deduplicateLiveRecords,
  deriveLiveEventStatus,
  extractOfficialWebsiteRecords,
  isVerifiedOfficialSource,
  normalizeDiscoveredRecord,
  parseLiveDate,
  runLiveDiscovery,
  validateDiscoveredRecord,
} from './live-discovery.js';

function fakeFirestore(seed = {}) {
  const data = new Map(Object.entries(seed).map(([name, records]) => [
    name,
    new Map(Object.entries(records).map(([id, record]) => [id, { ...record }])),
  ]));
  const collectionData = name => {
    if (!data.has(name)) data.set(name, new Map());
    return data.get(name);
  };
  const ref = (name, id) => ({
    id,
    async get() {
      const record = collectionData(name).get(id);
      return { exists: Boolean(record), id, data: () => record ? { ...record } : undefined };
    },
    async set(record, options = {}) {
      const previous = collectionData(name).get(id) || {};
      collectionData(name).set(id, options.merge ? { ...previous, ...record } : { ...record });
    },
  });
  const snapshot = records => {
    const docs = [...records.entries()].map(([id, record]) => ({
      id,
      data: () => ({ ...record }),
    }));
    return { docs, empty: docs.length === 0 };
  };
  return {
    collection(name) {
      return {
        doc: id => ref(name, id),
        async get() {
          return snapshot(collectionData(name));
        },
        where(field, operator, value) {
          const query = {
            limit() { return query; },
            async get() {
              const matches = [...collectionData(name).entries()].filter(([, record]) =>
                operator === '==' && record[field] === value);
              return snapshot(new Map(matches));
            },
          };
          return query;
        },
      };
    },
    batch() {
      const operations = [];
      return {
        set(document, record, options) { operations.push(() => document.set(record, options)); },
        async commit() { await Promise.all(operations.map(operation => operation())); },
      };
    },
    async runTransaction(callback) {
      return callback({
        get: document => document.get(),
        set: (document, record, options) => document.set(record, options),
      });
    },
    records(name) {
      return [...collectionData(name).entries()].map(([id, record]) => ({ id, ...record }));
    },
  };
}

function testSource(overrides = {}) {
  return {
    id: 'test-source',
    name: 'Official Test',
    url: 'https://events.example.org/api/events',
    officialWebsite: 'https://events.example.org/',
    officialHosts: ['events.example.org'],
    itemPathPrefixes: ['/news/'],
    verified: true,
    verificationStatus: 'verified',
    method: 'api',
    timezone: 'Asia/Tokyo',
    defaultCategory: 'convention',
    enabled: true,
    ...overrides,
  };
}

function jsonResponse(payload, headers = { 'content-type': 'application/json' }) {
  return new Response(JSON.stringify(payload), { status: 200, headers });
}

test('source verification rejects unverified and lookalike domains', () => {
  assert.equal(isVerifiedOfficialSource(testSource()), true);
  assert.equal(isVerifiedOfficialSource(testSource({ verified: false })), false);
  assert.equal(isVerifiedOfficialSource(testSource({ url: 'https://events.example.org.attacker.test/api' })), false);
  assert.equal(validateDiscoveredRecord({
    recordType: 'announcement',
    title: 'Official update',
    url: 'https://news.attacker.test/item',
  }, testSource()).valid, false);
  assert.equal(validateDiscoveredRecord({
    recordType: 'announcement',
    title: 'Credential URL',
    url: 'https://user:pass@events.example.org/news/item',
  }, testSource()).valid, false);
});

test('official website extraction reads verified structured events and official article links', () => {
  const source = testSource({
    method: 'website',
    url: 'https://events.example.org/news/',
    itemPathPrefixes: ['/news/'],
    includeTitlePattern: 'anime|アニメ',
  });
  const html = `
    <script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Event","name":"Anime Convention",
       "url":"https://events.example.org/events/convention",
       "startDate":"2027-03-27T09:00:00+09:00","endDate":"2027-03-27T17:00:00+09:00"}
    </script>
    <h2>Anime Official News</h2>
    <a href="/news/anime-update">Read more</a>
    <h2>Manga magazine announcement</h2>
    <a href="/news/manga-update">Read more</a>
    <a href="/news/official-announcement"><strong>Official Anime event announcement</strong></a>
    <a href="https://attacker.test/news/fake">Fake external story</a>`;
  const records = extractOfficialWebsiteRecords(html, source);
  assert.equal(records.length, 3);
  assert.equal(records[0].recordType, 'event');
  assert.equal(records[0].title, 'Anime Convention');
  assert.equal(records[1].recordType, 'announcement');
  assert.equal(records[1].title, 'Anime Official News');
  assert.equal(records.some(item => item.url.endsWith('/news/manga-update')), false);
  assert.equal(records[2].title, 'Official Anime event announcement');
  assert.equal(records[2].url, 'https://events.example.org/news/official-announcement');
});

test('date normalization requires an explicit timezone and handles Japan-to-UTC conversion', () => {
  assert.equal(parseLiveDate('2027-03-27T09:00:00', 'Asia/Tokyo')?.toISOString(), '2027-03-27T00:00:00.000Z');
  assert.equal(parseLiveDate('2027-03-27T09:00:00+09:00', '')?.toISOString(), '2027-03-27T00:00:00.000Z');
  assert.equal(parseLiveDate('2027-03-27T09:00:00', ''), null);
  assert.equal(parseLiveDate('2027-02-30T09:00:00', 'Asia/Tokyo'), null);
  assert.equal(parseLiveDate('2027-02-30T09:00:00+09:00', ''), null);
  assert.equal(deriveLiveEventStatus({ startAt: new Date('2027-01-02T00:00:00Z') }, new Date('2027-01-01T00:00:00Z')), 'upcoming');
});

test('event status transitions cover upcoming, ongoing, completed, cancelled and rescheduled', () => {
  const now = new Date('2027-01-02T12:00:00Z');
  assert.equal(deriveLiveEventStatus({ startAt: new Date('2027-01-03T00:00:00Z') }, now), 'upcoming');
  assert.equal(deriveLiveEventStatus({
    startAt: new Date('2027-01-02T10:00:00Z'),
    endAt: new Date('2027-01-02T14:00:00Z'),
  }, now), 'ongoing');
  assert.equal(deriveLiveEventStatus({
    startAt: new Date('2027-01-02T10:00:00Z'),
    endAt: new Date('2027-01-02T11:00:00Z'),
  }, now), 'completed');
  assert.equal(deriveLiveEventStatus({ startAt: new Date('2027-01-03T00:00:00Z'), status: 'cancelled' }, now), 'cancelled');
  assert.equal(deriveLiveEventStatus({ startAt: new Date('2027-01-03T00:00:00Z'), status: 'rescheduled' }, now), 'rescheduled');
  assert.equal(deriveLiveEventStatus({ startAt: new Date('2027-01-02T10:00:00Z') }, now), 'completed');
});

test('event validation rejects missing and invalid dates rather than publishing placeholders', () => {
  const source = testSource();
  const missing = { recordType: 'event', title: 'Event', url: 'https://events.example.org/events/one', category: 'convention' };
  assert.equal(validateDiscoveredRecord(missing, source).valid, false);
  assert.equal(normalizeDiscoveredRecord({ ...missing, startAt: 'not-a-date' }, source).valid, false);
  const unsupported = normalizeDiscoveredRecord({
    ...missing,
    startAt: '2027-01-02T10:00:00+09:00',
    category: 'broadcast_schedule',
  }, source);
  assert.equal(unsupported.valid, false);
});

test('deduplication collapses canonical URL and matching event details', () => {
  const first = { type: 'event', record: { title: 'Anime Event', sourceUrl: 'https://events.example.org/item?utm_source=feed', startAt: new Date('2027-01-02T00:00:00Z') } };
  const sameUrl = { type: 'event', record: { title: 'Different title', sourceUrl: 'https://events.example.org/item', startAt: new Date('2027-01-02T00:00:00Z') } };
  const sameEvent = { type: 'event', record: { title: 'Anime Event', sourceUrl: 'https://events.example.org/alternate', startAt: new Date('2027-01-02T00:00:00Z') } };
  const [deduplicated] = deduplicateLiveRecords([
    first,
    { ...sameUrl, record: { ...sameUrl.record, sourcePublishedAt: new Date('2027-01-01T10:00:00Z') } },
    sameEvent,
  ]);
  assert.equal(deduplicated.record.title, 'Anime Event');
  assert.equal(deduplicated.record.sourcePublishedAt.toISOString(), '2027-01-01T10:00:00.000Z');
});

test('automatic publishing upserts verified records without approval and retains cancellations', async () => {
  const firestore = fakeFirestore();
  const source = testSource();
  let payload = [{
    title: 'Official Anime Convention',
    url: 'https://events.example.org/events/convention',
    startDate: '2027-03-27T09:00:00+09:00',
    endDate: '2027-03-27T17:00:00+09:00',
    category: 'convention',
  }];
  const fetchImpl = async () => jsonResponse({ data: payload });
  const now = () => new Date('2027-01-01T00:00:00Z');
  await runLiveDiscovery({
    firestore,
    fetchImpl,
    sources: [source],
    now,
    timestampFromDate: date => new Date(date),
    logger: { warn() {} },
  });
  let events = firestore.records('live_events');
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'upcoming');
  assert.equal(events[0].publicationStatus, 'published');
  assert.equal(events[0].verificationStatus, 'verified');
  assert.equal('approvalStatus' in events[0], false);
  assert.equal(firestore.records('live_public_events').length, 1);

  payload = [{
    ...payload[0],
    eventStatus: 'https://schema.org/EventCancelled',
  }];
  await runLiveDiscovery({
    firestore,
    fetchImpl,
    sources: [source],
    now,
    timestampFromDate: date => new Date(date),
    logger: { warn() {} },
  });
  events = firestore.records('live_events');
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'cancelled');
  assert.equal(firestore.records('live_public_events')[0].status, 'cancelled');
});

test('duplicate event records from a different official URL upsert the same Firestore event', async () => {
  const firestore = fakeFirestore();
  const source = testSource();
  const event = {
    title: 'Same Official Convention',
    url: 'https://events.example.org/events/one',
    startDate: '2027-03-27T09:00:00+09:00',
    endDate: '2027-03-27T17:00:00+09:00',
    category: 'convention',
  };
  const run = (activeSource, activeEvent) => runLiveDiscovery({
    firestore,
    sources: [activeSource],
    fetchImpl: async () => jsonResponse({ data: [activeEvent] }),
    now: () => new Date('2027-01-01T00:00:00Z'),
    timestampFromDate: date => new Date(date),
    logger: { warn() {} },
  });
  await run(source, event);
  const originalId = firestore.records('live_events')[0].id;
  await run(testSource({ id: 'alternate-source' }), { ...event, url: 'https://events.example.org/news/alternate' });
  const events = firestore.records('live_events');
  assert.equal(events.length, 1);
  assert.equal(events[0].id, originalId);
  assert.equal(events[0].sourceUrl, 'https://events.example.org/news/alternate');
  assert.equal(firestore.records('live_public_events').length, 1);
});

test('failed official sources are isolated and their errors appear in run results', async () => {
  const firestore = fakeFirestore();
  const good = testSource();
  const bad = testSource({
    id: 'bad-source',
    name: 'Unavailable',
    url: 'https://events.example.org/failed',
  });
  const result = await runLiveDiscovery({
    firestore,
    sources: [good, bad],
    fetchImpl: async url => {
      if (url.endsWith('/failed')) return new Response('unavailable', { status: 503 });
      return jsonResponse({ data: [] });
    },
    now: () => new Date('2027-01-01T00:00:00Z'),
    timestampFromDate: date => new Date(date),
    retries: 0,
    logger: { warn() {} },
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].sourceId, 'bad-source');
  assert.equal(firestore.records('live_source_state').find(item => item.id === 'test-source').status, 'success');
});

test('RSSHub items and a verified publisher JSON API only publish official-host records', async () => {
  const firestore = fakeFirestore();
  const apiSource = testSource({ id: 'publisher-api', method: 'api', defaultCategory: 'announcement' });
  const rssSource = testSource({
    id: 'publisher-rss',
    method: 'rss',
    url: 'https://rsshub.app/verified/publisher',
    feedHosts: ['rsshub.app'],
  });
  let apiCalls = 0;
  const fetchImpl = async url => {
    if (url.includes('rsshub.app')) {
      return new Response('<rss><channel><item><title>RSS official update</title><link>https://events.example.org/news/rss-item</link><description>Confirmed update</description><pubDate>Fri, 01 Jan 2027 10:00:00 GMT</pubDate></item></channel></rss>', {
        status: 200,
        headers: { 'content-type': 'application/rss+xml' },
      });
    }
    apiCalls += 1;
    if (apiCalls === 1) return new Response('temporary failure', { status: 503 });
    return jsonResponse([{
      title: { rendered: 'Publisher API announcement' },
      excerpt: { rendered: '<p>Official publisher update</p>' },
      link: 'https://events.example.org/news/api-item',
      date_gmt: '2027-01-01T10:00:00',
    }]);
  };
  const result = await runLiveDiscovery({
    firestore,
    sources: [apiSource, rssSource],
    fetchImpl,
    now: () => new Date('2027-01-01T00:00:00Z'),
    timestampFromDate: date => new Date(date),
    logger: { warn() {} },
  });
  const announcements = firestore.records('live_public_announcements');
  assert.equal(result.published, 2);
  assert.equal(apiCalls, 2);
  assert.equal(announcements.length, 2);
  assert.equal(announcements.find(item => item.headline === 'Publisher API announcement').sourcePublishedAt.toISOString(), '2027-01-01T10:00:00.000Z');
  assert.equal(announcements.some(item => item.sourceUrl.includes('attacker')), false);

  const unchanged = await runLiveDiscovery({
    firestore,
    fetchImpl,
    sources: [apiSource, rssSource],
    now: () => new Date('2027-01-01T00:01:00Z'),
    timestampFromDate: date => new Date(date),
    logger: { warn() {} },
  });
  assert.equal(unchanged.discovered, 0);
  assert.equal(unchanged.published, 0);
  assert.equal(firestore.records('live_public_announcements').length, 2);
});

test('concurrent discovery is skipped while another run owns the Firestore lease', async () => {
  const firestore = fakeFirestore();
  let release;
  let started;
  const requestStarted = new Promise(resolve => { started = resolve; });
  const fetchGate = new Promise(resolve => { release = resolve; });
  const source = testSource({ method: 'website' });
  const firstRun = runLiveDiscovery({
    firestore,
    sources: [source],
    fetchImpl: async () => {
      started();
      return fetchGate;
    },
    now: () => new Date('2027-01-01T00:00:00Z'),
    timestampFromDate: date => new Date(date),
    retries: 0,
    logger: { warn() {} },
  });
  await requestStarted;
  const secondRun = await runLiveDiscovery({
    firestore,
    sources: [source],
    fetchImpl: async () => jsonResponse(''),
    now: () => new Date('2027-01-01T00:00:01Z'),
    timestampFromDate: date => new Date(date),
    logger: { warn() {} },
  });
  assert.equal(secondRun.skipped, true);
  release(new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html' } }));
  const completed = await firstRun;
  assert.equal(completed.skipped, undefined);
});
