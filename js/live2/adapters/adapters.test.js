import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFirebaseLiveAdapters,
  isPublishedLiveRecord,
  mergeLiveRecords,
  normalizeFirestoreError,
} from './firebase-live-adapters.js';

function snapshot(records) {
  return {
    docs: records.map(record => ({
      id: record.id,
      data: () => {
        const { id, ...data } = record;
        return data;
      },
    })),
  };
}

function mockFirestore(records = {}, overrides = {}) {
  return {
    collection: (_db, name) => ({ name }),
    query: ref => ({ name: ref.name, constrained: true }),
    where: (field, operator, value) => ({ field, operator, value }),
    getDocs: async ref => {
      if (overrides.getDocsError) throw overrides.getDocsError;
      return snapshot(records[ref.name] || []);
    },
    doc: (_db, collectionName, id) => ({ collectionName, id }),
    getDoc: async ref => {
      const record = (records[ref.collectionName] || []).find(item => item.id === ref.id);
      return record ? {
        exists: () => true,
        id: record.id,
        data: () => {
          const { id, ...data } = record;
          return data;
        },
      } : { exists: () => false, id: ref.id, data: () => undefined };
    },
    addDoc: async (ref, record) => {
      overrides.created = { collectionName: ref.name, record };
      return { id: 'created-1' };
    },
    updateDoc: async (ref, patch) => {
      overrides.updated = { collectionName: ref.collectionName, id: ref.id, patch };
    },
    deleteDoc: async ref => {
      overrides.deleted = { collectionName: ref.collectionName, id: ref.id };
    },
  };
}

test('adapters require injected db and Firestore dependencies', () => {
  assert.throws(() => createFirebaseLiveAdapters({ firestore: {} }), /db instance/);
  assert.throws(() => createFirebaseLiveAdapters({ db: {}, firestore: {} }), /dependency collection/);
});

test('public reads return published records only and merge canonical/legacy duplicates', async () => {
  const firestore = mockFirestore({
    live_public_events: [
      { id: '1', title: 'Canonical', slug: 'jump', publicationStatus: 'published', visibility: 'public' },
      { id: '2', title: 'Draft', slug: 'draft', publicationStatus: 'draft', visibility: 'public' },
      { id: '3', title: 'Unverified', slug: 'unverified', publicationStatus: 'published', visibility: 'public', verificationStatus: 'unverified' },
    ],
  });
  const { publicAdapter } = createFirebaseLiveAdapters({ db: {}, firestore, authorization: async () => false });
  const events = await publicAdapter.listCollection('live_events');
  assert.deepEqual(events.map(item => item.slug), ['jump']);
  assert.equal(events.some(item => item.slug === 'draft'), false);
  assert.equal(events.some(item => item.slug === 'unverified'), false);
  assert.deepEqual(await publicAdapter.listCollection('liveEvents'), []);
});

test('published predicate covers announcements and private/draft records', () => {
  assert.equal(isPublishedLiveRecord('live_announcements', { publicationStatus: 'published', visibility: 'public' }), true);
  assert.equal(isPublishedLiveRecord('live_announcements', { publicationStatus: 'draft', visibility: 'public' }), false);
  assert.equal(isPublishedLiveRecord('live_events', { publicationStatus: 'published', visibility: 'private' }), false);
  assert.equal(isPublishedLiveRecord('live_events', { publicationStatus: 'published', visibility: 'public', verificationStatus: 'unverified' }), false);
  assert.equal(isPublishedLiveRecord('live_event_streams', { publicationStatus: 'published', visibility: 'public', privateMetadata: {} }), false);
});

test('canonical records take precedence and duplicate titles/slugs are removed', () => {
  const merged = mergeLiveRecords(
    [{ id: '1', slug: 'same', title: 'Canonical' }],
    [{ id: '1', slug: 'same', title: 'Legacy duplicate' }, { id: '2', slug: 'other', title: 'Other' }],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].title, 'Canonical');
});

test('admin adapter denies operations and public/news collections remain isolated', async () => {
  const firestore = mockFirestore();
  const { adminAdapter } = createFirebaseLiveAdapters({ db: {}, firestore, authorization: async () => false });
  await assert.rejects(adminAdapter.listCollection('live_events'), /authorization required/);
  await assert.rejects(adminAdapter.create('news_articles', {}), /authorization required/);
  const authorized = createFirebaseLiveAdapters({ db: {}, firestore, authorization: async () => true }).adminAdapter;
  await assert.rejects(authorized.create('news_articles', {}), /News Automation|outside/);
});

test('admin create validates Live schemas before writes', async () => {
  const overrides = {};
  const firestore = mockFirestore({}, overrides);
  const { adminAdapter } = createFirebaseLiveAdapters({ db: {}, firestore, authorization: async () => true });
  await assert.rejects(adminAdapter.create('live_events', { title: '', slug: '' }), /Invalid live_events/);
  await adminAdapter.create('live_events', { title: 'Event', slug: 'event', status: 'scheduled' });
  assert.equal(overrides.created.collectionName, 'live_events');
});

test('admin official sources are supported and validate before writes', async () => {
  const overrides = {};
  const firestore = mockFirestore({}, overrides);
  const { adminAdapter } = createFirebaseLiveAdapters({ db: {}, firestore, authorization: async () => true });
  await assert.rejects(adminAdapter.create('live_official_sources', { name: '', url: 'ftp://example.com' }), /Invalid live_official_sources/);
  await adminAdapter.create('live_official_sources', {
    name: 'Official source',
    url: 'https://example.com',
    kind: 'event',
  });
  assert.equal(overrides.created.collectionName, 'live_official_sources');
});

test('admin update merges existing data and validates before update', async () => {
  const overrides = {};
  const firestore = mockFirestore({
    live_events: [{ id: 'event-1', title: 'Event', slug: 'event', status: 'scheduled' }],
  }, overrides);
  const { adminAdapter } = createFirebaseLiveAdapters({ db: {}, firestore, authorization: async () => true });
  await adminAdapter.update('live_events', 'event-1', { title: 'Updated' });
  assert.equal(overrides.updated.patch.title, 'Updated');
  await assert.rejects(adminAdapter.update('live_events', 'missing', { title: 'Missing' }), /not found/);
});

test('permission and network reads fail safely', async () => {
  const permission = normalizeFirestoreError({ code: 'permission-denied' });
  assert.equal(permission.code, 'permission-denied');
  const firestore = mockFirestore({}, { getDocsError: { code: 'permission-denied' } });
  const { publicAdapter } = createFirebaseLiveAdapters({ db: {}, firestore, authorization: async () => false });
  await assert.rejects(publicAdapter.listCollection('live_events'), error => error.code === 'permission-denied');
});

test('news and unsupported collection access is rejected', async () => {
  const firestore = mockFirestore();
  const { publicAdapter } = createFirebaseLiveAdapters({ db: {}, firestore, authorization: async () => false });
  await assert.rejects(publicAdapter.listCollection('news_articles'), /outside|Unsupported/);
  await assert.rejects(publicAdapter.listCollection('posts'), /Unsupported/);
});
