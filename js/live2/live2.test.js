import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAdminLiveRepository,
  createLiveRepository,
  jstWallTimeToInstant,
  formatJstWallTimeForIst,
  validateEvent,
  validateOfficialSource,
  validateProgramme,
  createPublicLiveController,
  deriveLiveLoadState,
} from './index.js';

test('event and programme schemas reject incomplete records', () => {
  assert.equal(validateEvent({ title: '', slug: '' }).valid, false);
  assert.equal(validateEvent({ title: 'Event', slug: 'event', status: 'scheduled' }).valid, true);
  assert.equal(validateProgramme({ title: 'Programme' }).valid, false);
  assert.equal(validateProgramme({ title: 'Programme', eventSlug: 'event', stageSlug: 'stage' }).valid, true);
});

test('official source schema requires an HTTP(S) URL', () => {
  assert.equal(validateOfficialSource({ name: 'Official', url: 'ftp://example.com' }).valid, false);
  assert.equal(validateOfficialSource({ name: 'Official', url: 'https://example.com', kind: 'event' }).valid, true);
});

test('JST wall time converts to UTC instant and formats for IST', () => {
  const instant = jstWallTimeToInstant('2026-12-19T09:00');
  assert.equal(instant?.toISOString(), '2026-12-19T00:00:00.000Z');
  assert.match(formatJstWallTimeForIst('2026-12-19T09:00'), /05:30/);
});

test('public Live load states distinguish loading, empty, ready, and errors', () => {
  assert.equal(deriveLiveLoadState({ loading: true, events: [] }), 'loading');
  assert.equal(deriveLiveLoadState({ events: [] }), 'empty');
  assert.equal(deriveLiveLoadState({ events: [{ id: 'event-1' }] }), 'ready');
  assert.equal(deriveLiveLoadState({ events: [], error: new Error('offline') }), 'error');
});

test('public Live controller propagates repository failures instead of returning empty data', async () => {
  const error = Object.assign(new Error('Live data is temporarily unavailable.'), { code: 'network-error' });
  const controller = createPublicLiveController({
    listEvents: async () => { throw error; },
    listProgrammes: async () => [],
    listAnnouncements: async () => [],
    listStreams: async () => [],
  });
  await assert.rejects(controller.loadHome(), error => error.code === 'network-error');
});

test('public repository merges canonical and legacy collection fallbacks', async () => {
  const calls = [];
  const repository = createLiveRepository({
    async listCollection(name) {
      calls.push(name);
      if (name === 'live_events') return [{ id: '1', title: 'Canonical' }];
      if (name === 'liveEvents') return [{ id: '1', title: 'Legacy duplicate' }, { id: '2', title: 'Legacy' }];
      return [];
    },
  });
  const events = await repository.listEvents();
  assert.deepEqual(events.map(item => item.title), ['Canonical', 'Legacy']);
  assert.deepEqual(calls, ['live_events', 'liveEvents']);
});

test('repository exposes official-source records through their collection', async () => {
  const repository = createLiveRepository({
    async listCollection(name) {
      return name === 'live_official_sources'
        ? [{ id: 'source-1', name: 'Official source', url: 'https://example.com', kind: 'event', verified: true }]
        : [];
    },
  });
  const sources = await repository.listOfficialSources();
  assert.deepEqual(sources.map(source => source.id), ['source-1']);
});

test('admin repository denies operations for non-admins', async () => {
  const repository = createAdminLiveRepository({
    listCollection: async () => [],
    create: async () => {},
    update: async () => {},
    remove: async () => {},
  }, { isAdmin: () => false });
  await assert.rejects(repository.list('live_events'), /authorization required/);
  await assert.rejects(repository.create('live_events', { title: 'Event', slug: 'event' }), /authorization required/);
});

test('admin repository validates records for admins', async () => {
  let created;
  const repository = createAdminLiveRepository({
    listCollection: async () => [],
    create: async (collectionName, record) => { created = { collectionName, record }; },
    update: async () => {},
    remove: async () => {},
  }, { isAdmin: () => true });
  await assert.rejects(repository.create('live_events', { title: '', slug: '' }), /Invalid live_events/);
  await repository.create('live_events', { title: 'Event', slug: 'event' });
  assert.equal(created.collectionName, 'live_events');
});
