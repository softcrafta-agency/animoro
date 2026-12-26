import assert from 'node:assert/strict';
import test from 'node:test';
import { getAnimeCollection } from '../../js/anime-collections.js';
import {
  ANIME_COLLECTION_CACHE_TTL_MS,
  createAnimeCollectionService,
  createFirestoreAudioAvailabilityProvider,
} from './anime-collection-service.js';

function fakeFirestore(initial = {}) {
  const records = new Map(Object.entries(initial));
  const writes = [];
  const firestore = {
    collection(name) {
      return {
        doc(id) {
          return {
            async get() {
              const value = records.get(`${name}/${id}`);
              return { exists: Boolean(value), data: () => value };
            },
            async set(value, options = {}) {
              writes.push({ name, id, value, options });
              const key = `${name}/${id}`;
              records.set(key, options.merge ? { ...records.get(key), ...value } : value);
            },
          };
        },
        where(field, operator, expected) {
          assert.equal(field, 'hindiDubStatus');
          assert.equal(operator, '==');
          assert.equal(expected, 'VERIFIED');
          return {
            limit(count) {
              assert.equal(count, 100);
              return {
                async get() {
                  const docs = [...records.entries()]
                    .filter(([key]) => key.startsWith(`${name}/`))
                    .map(([key, value]) => ({ id: key.slice(name.length + 1), data: () => value }))
                    .filter(document => document.data().hindiDubStatus === expected);
                  return { docs };
                },
              };
            },
          };
        },
      };
    },
    records,
    writes,
  };
  return firestore;
}

const title = (id, overrides = {}) => ({
  malId: id,
  title: `Title ${id}`,
  rating: 8,
  scoredBy: 2000,
  popularity: 100,
  source: 'jikan',
  ...overrides,
});

test('collection cache stores successful provider results and reuses them within the cache window', async () => {
  let now = Date.parse('2026-10-01T00:00:00.000Z');
  let calls = 0;
  const firestore = fakeFirestore();
  const service = createAnimeCollectionService({
    animeService: {
      async search() { calls += 1; return { items: [title(1)], source: 'anilist' }; },
      async details() { throw new Error('Not expected'); },
    },
    now: () => now,
  });
  const collection = getAnimeCollection('best-anime-of-all-time');

  const first = await service.load(collection, firestore);
  const second = await service.load(collection, firestore);

  assert.equal(first.items.length, 1);
  assert.equal(first.stale, false);
  assert.equal(second.source, 'anilist');
  assert.equal(calls, 1);
  assert.equal(firestore.records.get(`anime_collection_cache/${collection.id}`).items.length, 1);
  now += ANIME_COLLECTION_CACHE_TTL_MS + 1;
});

test('provider failure serves stale non-empty results without replacing the last success with an empty response', async () => {
  const collection = getAnimeCollection('most-popular-anime');
  const stale = {
    collectionId: collection.id,
    items: [title(9)],
    source: 'anilist',
    fetchedAt: '2020-01-01T00:00:00.000Z',
    indexable: true,
    eligibleCount: 18,
  };
  const firestore = fakeFirestore({ [`anime_collection_cache/${collection.id}`]: stale });
  const errors = [];
  const service = createAnimeCollectionService({
    animeService: {
      async search() { throw new Error('provider down'); },
      async details() { throw new Error('Not expected'); },
    },
    logger: { warn: (_message, context) => errors.push(context), error: () => {} },
  });

  const result = await service.load(collection, firestore);

  assert.equal(result.stale, true);
  assert.equal(result.items[0].malId, 9);
  assert.equal(firestore.records.get(`anime_collection_cache/${collection.id}`), stale);
  assert.equal(errors.length, 1);
});

test('an authoritative empty Hindi verification set clears stale collection entries', async () => {
  const collection = getAnimeCollection('best-anime-in-hindi');
  const firestore = fakeFirestore({
    [`anime_collection_cache/${collection.id}`]: {
      collectionId: collection.id,
      items: [title(42, {
        audioAvailability: {
          animeId: 'mal:42',
          hindiDubStatus: 'VERIFIED',
          audioLanguages: ['Hindi'],
          verificationSource: 'old source',
          lastVerifiedAt: '2026-10-01T12:00:00.000Z',
        },
      })],
      fetchedAt: '2026-10-01T12:00:00.000Z',
    },
  });
  const service = createAnimeCollectionService({
    animeService: {
      async search() { throw new Error('Not expected'); },
      async details() { throw new Error('Not expected'); },
    },
  });

  const result = await service.load(collection, firestore);

  assert.deepEqual(result.items, []);
  assert.deepEqual(firestore.records.get(`anime_collection_cache/${collection.id}`).items, []);
});

test('audio provider only returns explicit verified Hindi audio with source and timestamp', async () => {
  const firestore = fakeFirestore({
    'anime_audio_availability/mal-1': {
      animeId: 'mal:1',
      hindiDubStatus: 'VERIFIED',
      audioLanguages: ['Japanese', 'Hindi'],
      verificationSource: 'licensed catalogue',
      lastVerifiedAt: '2026-10-01T12:00:00.000Z',
    },
    'anime_audio_availability/mal-2': {
      animeId: 'mal:2',
      hindiDubStatus: 'VERIFIED',
      audioLanguages: ['Japanese'],
      verificationSource: 'catalogue',
      lastVerifiedAt: '2026-10-01T12:00:00.000Z',
    },
  });
  const provider = createFirestoreAudioAvailabilityProvider();
  const records = await provider.listVerified(firestore);

  assert.deepEqual(records.map(record => record.animeId), ['mal:1']);
  assert.deepEqual(await provider.listVerified(null), []);
});

test('Hindi collection keeps provider metadata for verified records and leaves missing evidence unknown', async () => {
  const collection = getAnimeCollection('best-anime-in-hindi');
  const firestore = fakeFirestore({
    'anime_audio_availability/mal-42': {
      animeId: 'mal:42',
      hindiDubStatus: 'VERIFIED',
      audioLanguages: ['Hindi'],
      verificationSource: 'licensed provider',
      lastVerifiedAt: '2026-10-01T12:00:00.000Z',
    },
  });
  const service = createAnimeCollectionService({
    animeService: {
      async search() { throw new Error('Hindi collections must use explicit verification records.'); },
      async details(_anilistId, malId) { return { item: title(malId) }; },
    },
  });

  const result = await service.load(collection, firestore);

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].hindiDubStatus, 'VERIFIED');
  assert.equal(result.audioAvailability.get('mal:42').audioLanguages[0], 'Hindi');
});
