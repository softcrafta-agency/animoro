import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveEventPageHandler } from './live-event-page.js';

const template = `<html><head><title>Animoro LIVE</title>
<meta name="description" content="Live events">
<meta property="og:title" content="Animoro LIVE">
<meta property="og:description" content="Live events">
<meta property="og:url" content="https://www.animoro.in/live">
<meta property="og:image" content="/default.png">
<meta name="twitter:title" content="Animoro LIVE">
<meta name="twitter:description" content="Live events">
<link rel="canonical" href="https://www.animoro.in/live">
</head><body><h1 id="livePageTitle">Animoro LIVE</h1><p id="livePageIntro">Loading events</p></body></html>`;

function response() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    send(body) { this.body = body; return this; },
    end() { this.body = ''; return this; },
  };
}

function publishedEvent(overrides = {}) {
  return {
    id: 'event-id',
    title: 'Official Event',
    slug: 'official-event',
    description: 'Official event details.',
    publicationStatus: 'published',
    visibility: 'public',
    verificationStatus: 'verified',
    ...overrides,
  };
}

function services(records = []) {
  return {
    firestore: {
      collection(name) {
        assert.equal(name, 'live_public_events');
        return {
          where(field, operator, value) {
            assert.equal(field, 'slug');
            assert.equal(operator, '==');
            return {
              limit(count) {
                assert.equal(count, 2);
                return {
                  async get() {
                    return {
                      docs: records.filter(record => record.slug === value).map(record => ({
                        id: record.id,
                        data: () => {
                          const { id, ...data } = record;
                          return data;
                        },
                      })),
                    };
                  },
                };
              },
            };
          },
        };
      },
    },
  };
}

function handler({
  records = [],
  historical = [],
  getServices = () => services(records),
  logger = { error() {} },
} = {}) {
  return createLiveEventPageHandler({
    getServices,
    loadTemplate: async () => template,
    loadNotFoundTemplate: async () => '<html><meta name="robots" content="noindex"><h1>Not found</h1></html>',
    loadHistoricalEvents: async () => historical,
    logger,
  });
}

test('published event detail returns indexable HTML with server-rendered metadata', async () => {
  const responseValue = response();
  await handler({ records: [publishedEvent({
    title: 'Event <script>alert(1)</script>',
    description: 'A & B',
    bannerUrl: 'https://cdn.example.org/banner.png',
  })] })({ method: 'GET', query: { slug: 'official-event' } }, responseValue);

  assert.equal(responseValue.statusCode, 200);
  assert.equal(responseValue.headers['X-Robots-Tag'], undefined);
  assert.match(responseValue.body, /<title>Event &lt;script&gt;alert\(1\)&lt;\/script&gt; — Animoro LIVE<\/title>/);
  assert.match(responseValue.body, /<h1 id="livePageTitle">Event &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/h1>/);
  assert.match(responseValue.body, /<meta name="description" content="A &amp; B">/);
  assert.match(responseValue.body, /<link rel="canonical" href="https:\/\/www\.animoro\.in\/live\/official-event">/);
  assert.match(responseValue.body, /<meta property="og:image" content="https:\/\/cdn\.example\.org\/banner\.png">/);
});

test('published historical seed events remain available when absent from Firestore', async () => {
  const responseValue = response();
  await handler({ historical: [publishedEvent()] })(
    { method: 'GET', query: { slug: 'official-event' } },
    responseValue,
  );

  assert.equal(responseValue.statusCode, 200);
  assert.match(responseValue.body, /Official Event/);
});

test('unknown, draft, and malformed event slugs return genuine noindex 404 responses', async () => {
  for (const [slug, records] of [
    ['unknown-event', []],
    ['official-event', [publishedEvent({ publicationStatus: 'draft' })]],
    ['bad/slug', []],
  ]) {
    const responseValue = response();
    await handler({ records })({ method: 'GET', query: { slug } }, responseValue);
    assert.equal(responseValue.statusCode, 404);
    assert.equal(responseValue.headers['X-Robots-Tag'], 'noindex, follow');
    assert.match(responseValue.body, /Not found/);
  }
});

test('Firestore failures do not masquerade as missing events', async () => {
  const logs = [];
  const responseValue = response();
  await handler({
    getServices: () => { throw new Error('Firestore unavailable'); },
    logger: { error(...args) { logs.push(args); } },
  })({ method: 'GET', query: { slug: 'unknown-event' } }, responseValue);

  assert.equal(responseValue.statusCode, 503);
  assert.equal(responseValue.headers['X-Robots-Tag'], 'noindex, follow');
  assert.match(responseValue.body, /temporarily unavailable/);
  assert.equal(logs.length, 1);
});

test('HEAD requests return the matching status and headers without a body', async () => {
  const responseValue = response();
  await handler()({ method: 'HEAD', query: { slug: 'unknown-event' } }, responseValue);

  assert.equal(responseValue.statusCode, 404);
  assert.equal(responseValue.body, '');
  assert.equal(responseValue.headers['X-Robots-Tag'], 'noindex, follow');
});
