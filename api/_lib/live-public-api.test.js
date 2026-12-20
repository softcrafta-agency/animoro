import assert from 'node:assert/strict';
import test from 'node:test';
import { createLivePublicApiHandler, filterLiveEvents } from './live-public-api.js';

const now = new Date('2027-01-04T20:00:00.000Z');

function event(id, startAt, extra = {}) {
  return {
    id,
    title: id,
    slug: id,
    startAt: new Date(startAt),
    status: 'upcoming',
    publicationStatus: 'published',
    visibility: 'public',
    ...extra,
  };
}

function firestore(records) {
  return {
    collection(name) {
      return {
        async get() {
          return {
            docs: (records[name] || []).map(record => ({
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
}

function response() {
  return {
    statusCode: null,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

const events = [
  event('ongoing', '2027-01-04T19:00:00.000Z', { endAt: new Date('2027-01-04T22:00:00.000Z') }),
  event('past-no-end', '2027-01-04T18:00:00.000Z'),
  event('today', '2027-01-05T12:00:00.000Z'),
  event('tomorrow', '2027-01-06T04:30:00.000Z'),
  event('next-week', '2027-01-11T04:30:00.000Z'),
  event('cancelled', '2027-01-06T04:30:00.000Z', { status: 'cancelled' }),
  event('unverified', '2027-01-06T04:30:00.000Z', { verificationStatus: 'unverified' }),
  event('draft', '2027-01-05T12:00:00.000Z', { publicationStatus: 'draft' }),
  event('private', '2027-01-05T12:00:00.000Z', { visibility: 'private' }),
];

test('public event filters use Asia/Kolkata calendar days and only published public data', () => {
  assert.deepEqual(filterLiveEvents(events, 'ongoing', now).map(item => item.id), ['ongoing']);
  assert.deepEqual(filterLiveEvents(events, 'today', now).map(item => item.id), ['ongoing', 'today']);
  assert.deepEqual(filterLiveEvents(events, 'tomorrow', now).map(item => item.id), ['tomorrow']);
  assert.deepEqual(filterLiveEvents(events, 'this-week', now).map(item => item.id), ['ongoing', 'today', 'tomorrow']);
  assert.deepEqual(filterLiveEvents(events, 'upcoming', now).map(item => item.id), ['today', 'tomorrow', 'next-week']);
  assert.equal(filterLiveEvents(events, 'all', now).find(item => item.id === 'past-no-end').status, 'completed');
  assert.equal(filterLiveEvents(events, 'this-week', now).some(item => item.id === 'past-no-end'), false);
});

test('public API strips unpublished records and filters upcoming events', async () => {
  const handler = createLivePublicApiHandler({
    getServices: () => ({ firestore: firestore({ live_public_events: events }) }),
    now: () => now,
  });
  const res = response();
  await handler({ method: 'GET', query: { filter: 'tomorrow' } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.events.map(item => item.slug), ['tomorrow']);
  assert.equal('approvalStatus' in res.body.events[0], false);
  assert.equal(res.body.events.some(item => item.verificationStatus === 'unverified'), false);
});

test('event detail only resolves published slugs and returns related projections', async () => {
  const handler = createLivePublicApiHandler({
    getServices: () => ({
      firestore: firestore({
        live_public_events: events,
        live_public_announcements: [{
          id: 'notice',
          headline: 'Official update',
          eventSlug: 'today',
          sourceUrl: 'https://official.example.org/news',
          publicationStatus: 'published',
          visibility: 'public',
          internalApproval: 'private',
        }],
      }),
    }),
    now: () => now,
  });
  const detail = response();
  await handler({ method: 'GET', query: { slug: 'today' } }, detail);
  assert.equal(detail.statusCode, 200);
  assert.equal(detail.body.event.slug, 'today');
  assert.equal(detail.body.announcements[0].headline, 'Official update');
  assert.equal('internalApproval' in detail.body.announcements[0], false);

  const draft = response();
  await handler({ method: 'GET', query: { slug: 'draft' } }, draft);
  assert.equal(draft.statusCode, 404);
});

test('public API rejects unsupported methods and filter values', async () => {
  const handler = createLivePublicApiHandler({ getServices: () => ({ firestore: firestore({}) }) });
  const methodResponse = response();
  await handler({ method: 'POST' }, methodResponse);
  assert.equal(methodResponse.statusCode, 405);

  const invalidFilter = response();
  await handler({ method: 'GET', query: { filter: 'week' } }, invalidFilter);
  assert.equal(invalidFilter.statusCode, 400);
});
