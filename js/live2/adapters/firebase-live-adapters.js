import { validateLiveCollectionRecord } from '../schema.js';

const CANONICAL_AND_LEGACY = {
  live_events: ['live_events', 'liveEvents'],
  live_videos: ['live_videos', 'liveVideos'],
  live_announcements: ['live_announcements', 'liveAnnouncements'],
  live_event_days: ['live_event_days', 'liveEventDays'],
  live_event_stages: ['live_event_stages', 'liveEventStages'],
  live_event_programmes: ['live_event_programmes', 'liveEventProgrammes'],
  live_event_streams: ['live_event_streams', 'liveEventStreams'],
  live_official_sources: ['live_official_sources'],
};

const PUBLIC_PROJECTION_COLLECTIONS = {
  live_events: 'live_public_events',
  live_event_days: 'live_public_event_days',
  live_event_stages: 'live_public_event_stages',
  live_event_programmes: 'live_public_event_programmes',
  live_announcements: 'live_public_announcements',
  live_event_streams: 'live_public_event_streams',
};

const NEWS_COLLECTIONS = new Set([
  'news_sources',
  'news_discovered',
  'news_articles',
  'news_reviews',
  'news_logs',
  'news_settings',
]);

export function normalizeFirestoreError(error) {
  const code = error?.code || error?.name || 'unknown';
  if (String(code).includes('permission-denied')) return { code: 'permission-denied', message: 'Live data access was denied.' };
  if (String(code).includes('not-found') || String(code).includes('unavailable')) return { code: 'network-error', message: 'Live data is temporarily unavailable.' };
  if (error instanceof Error) return { code: 'network-error', message: error.message };
  return { code: 'network-error', message: 'Live data is temporarily unavailable.' };
}

export function isPublishedLiveRecord(collectionName, data) {
  if (!data || typeof data !== 'object') return false;
  if (['sourceRefs', 'sourceMetadata', 'privateMetadata', 'internalApproval', 'approval', 'reviewNotes']
    .some(field => field in data)) return false;
  return data.publicationStatus === 'published' &&
    data.visibility === 'public' &&
    ['verified', 'admin_verified'].includes(data.verificationStatus || 'admin_verified') &&
    PUBLIC_PROJECTION_COLLECTIONS[collectionName] !== undefined;
}

function duplicateKey(record) {
  const slug = String(record.slug || record.eventSlug || '').trim().toLowerCase();
  if (slug) return `slug:${slug}`;
  const title = String(record.title || record.name || record.headline || '').trim().toLowerCase();
  if (title) return `title:${title}`;
  return `id:${record.id}`;
}

export function mergeLiveRecords(canonicalRecords, legacyRecords) {
  const merged = new Map();
  for (const record of [...canonicalRecords, ...legacyRecords]) {
    if (!record || !record.id) continue;
    const key = duplicateKey(record);
    if (!merged.has(key)) merged.set(key, record);
  }
  return [...merged.values()];
}

function assertLiveCollection(collectionName) {
  if (NEWS_COLLECTIONS.has(collectionName)) throw new Error('News Automation collections are outside the Live adapter boundary.');
  const supported = Object.keys(CANONICAL_AND_LEGACY).includes(collectionName) ||
    Object.values(CANONICAL_AND_LEGACY).some(names => names.includes(collectionName));
  if (!supported) throw new Error(`Unsupported Live collection: ${collectionName}`);
}

export function createFirebaseLiveAdapters({
  db,
  firestore,
  authorization,
  logger = console,
}) {
  if (!db) throw new TypeError('Firebase db instance is required.');
  if (!firestore) throw new TypeError('Firebase Firestore dependency bundle is required.');
  const required = ['collection', 'getDocs', 'doc', 'getDoc', 'addDoc', 'updateDoc', 'deleteDoc', 'query', 'where'];
  for (const name of required) {
    if (typeof firestore[name] !== 'function') throw new TypeError(`Firebase dependency ${name} is required.`);
  }

  async function listCollectionSafely(name, publicQuery = false) {
    try {
      const collectionRef = firestore.collection(db, name);
      const queryRef = publicQuery
        ? firestore.query(
          collectionRef,
          firestore.where('publicationStatus', '==', 'published'),
          firestore.where('visibility', '==', 'public'),
          firestore.where('verificationStatus', 'in', ['verified', 'admin_verified']),
        )
        : collectionRef;
      const snapshot = await firestore.getDocs(queryRef);
      return snapshot.docs.map(snapshotDoc => ({ id: snapshotDoc.id, ...snapshotDoc.data() }));
    } catch (error) {
      const normalized = normalizeFirestoreError(error);
      logger.warn(`Live collection read failed (${name}): ${normalized.message}`);
      const readError = new Error(normalized.message);
      readError.code = normalized.code;
      throw readError;
    }
  }

  const publicAdapter = {
    async listCollection(collectionName) {
      assertLiveCollection(collectionName);
      const projectionName = PUBLIC_PROJECTION_COLLECTIONS[collectionName];
      if (!projectionName) return [];
      const projection = await listCollectionSafely(projectionName, true);
      return projection.filter(record => isPublishedLiveRecord(collectionName, record));
    },
  };

  async function requireAuthorization(operation) {
    if (typeof authorization !== 'function') throw new Error('Admin authorization provider is required.');
    const authorized = await authorization();
    if (authorized !== true) throw new Error(`Admin authorization required for ${operation}.`);
  }

  async function getDocument(collectionName, id) {
    try {
      const snapshot = await firestore.getDoc(firestore.doc(db, collectionName, id));
      return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } : null;
    } catch (error) {
      const normalized = normalizeFirestoreError(error);
      throw new Error(normalized.message);
    }
  }

  const adminAdapter = {
    async listCollection(collectionName) {
      await requireAuthorization('list');
      assertLiveCollection(collectionName);
      const names = CANONICAL_AND_LEGACY[collectionName] || [collectionName];
      const records = await Promise.all(names.map(name => listCollectionSafely(name)));
      return mergeLiveRecords(records[0] || [], records[1] || []);
    },
    async create(collectionName, record) {
      await requireAuthorization('create');
      assertLiveCollection(collectionName);
      if (NEWS_COLLECTIONS.has(collectionName)) throw new Error('News collections cannot be accessed through Live adapters.');
      const validation = validateLiveCollectionRecord(collectionName, record);
      if (!validation.valid) throw new Error(`Invalid ${collectionName}: ${validation.errors.join(' ')}`);
      return firestore.addDoc(firestore.collection(db, collectionName), record);
    },
    async update(collectionName, id, patch) {
      await requireAuthorization('update');
      assertLiveCollection(collectionName);
      if (!id) throw new Error('Document id is required.');
      const existing = await getDocument(collectionName, id);
      if (!existing) throw new Error('Live document was not found.');
      const merged = { ...existing, ...patch };
      delete merged.id;
      const validation = validateLiveCollectionRecord(collectionName, merged);
      if (!validation.valid) throw new Error(`Invalid ${collectionName}: ${validation.errors.join(' ')}`);
      return firestore.updateDoc(firestore.doc(db, collectionName, id), patch);
    },
    async remove(collectionName, id) {
      await requireAuthorization('delete');
      assertLiveCollection(collectionName);
      if (!id) throw new Error('Document id is required.');
      const existing = await getDocument(collectionName, id);
      if (!existing) throw new Error('Live document was not found.');
      return firestore.deleteDoc(firestore.doc(db, collectionName, id));
    },
  };

  return { publicAdapter, adminAdapter };
}

export function createConvenienceFirebaseLiveAdapters({ db, firestore, authorization, logger } = {}) {
  return createFirebaseLiveAdapters({ db, firestore, authorization, logger });
}
