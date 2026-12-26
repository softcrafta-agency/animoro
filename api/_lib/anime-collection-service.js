import { normalizeAudioAvailability } from '../../js/anime-collections.js';

export const ANIME_COLLECTION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const MAX_VERIFIED_AUDIO_RECORDS = 100;
const AUDIO_COLLECTION = 'anime_audio_availability';
const CACHE_COLLECTION = 'anime_collection_cache';

function validStoredAnimeId(value) {
  return /^(?:mal|anilist):[1-9]\d*$/.test(String(value || ''));
}

function cacheDocumentId(animeId) {
  return String(animeId).replace(':', '-');
}

function itemIdentity(anime) {
  if (Number.isInteger(Number(anime?.malId)) && Number(anime.malId) > 0) return `mal:${Number(anime.malId)}`;
  if (Number.isInteger(Number(anime?.anilistId)) && Number(anime.anilistId) > 0) return `anilist:${Number(anime.anilistId)}`;
  return '';
}

function isFresh(cache, now) {
  const timestamp = Date.parse(cache?.fetchedAt || '');
  return Array.isArray(cache?.items) &&
    cache.items.length > 0 &&
    Number.isFinite(timestamp) &&
    now - timestamp < ANIME_COLLECTION_CACHE_TTL_MS;
}

function log(logger, method, message, error, collectionId) {
  const output = typeof logger?.[method] === 'function' ? logger[method].bind(logger) : console[method].bind(console);
  output(message, { collectionId, error: error?.message || String(error) });
}

export function createFirestoreAudioAvailabilityProvider({ logger = console } = {}) {
  return {
    async listVerified(firestore) {
      if (!firestore) return [];
      const snapshot = await firestore.collection(AUDIO_COLLECTION)
        .where('hindiDubStatus', '==', 'VERIFIED')
        .limit(MAX_VERIFIED_AUDIO_RECORDS)
        .get();
      return snapshot.docs
        .map(document => normalizeAudioAvailability(document.data()))
        .filter(record => validStoredAnimeId(record.animeId) && record.hindiDubStatus === 'VERIFIED');
    },
  };
}

export function createAnimeCollectionService({
  animeService,
  audioAvailabilityProvider = createFirestoreAudioAvailabilityProvider(),
  logger = console,
  now = () => Date.now(),
  concurrency = 4,
} = {}) {
  if (!animeService || typeof animeService.search !== 'function' || typeof animeService.details !== 'function') {
    throw new TypeError('An anime provider service with search and details methods is required.');
  }

  async function readCache(firestore, collectionId) {
    if (!firestore) return null;
    try {
      const snapshot = await firestore.collection(CACHE_COLLECTION).doc(collectionId).get();
      return snapshot.exists ? snapshot.data() : null;
    } catch (error) {
      log(logger, 'warn', 'Could not read the anime collection cache.', error, collectionId);
      return null;
    }
  }

  async function writeCache(firestore, collectionId, value, merge = false) {
    if (!firestore) return;
    try {
      await firestore.collection(CACHE_COLLECTION).doc(collectionId).set(value, { merge });
    } catch (error) {
      log(logger, 'error', 'Could not persist the anime collection cache.', error, collectionId);
    }
  }

  async function mapWithConcurrency(items, mapper) {
    const results = new Array(items.length);
    let index = 0;
    const workers = Array.from({ length: Math.min(items.length, concurrency) }, async () => {
      while (index < items.length) {
        const current = index++;
        results[current] = await mapper(items[current]);
      }
    });
    await Promise.all(workers);
    return results;
  }

  async function loadProviderItems(collection, firestore, cached) {
    if (isFresh(cached, now())) {
      return { items: cached.items, source: cached.source || 'cache', fetchedAt: cached.fetchedAt, stale: false };
    }

    try {
      const result = await animeService.search({
        ...collection.sourceQuery,
        page: 1,
        limit: 25,
      });
      if (!Array.isArray(result?.items) || !result.items.length) {
        throw Object.assign(new Error('The anime provider returned no usable collection entries.'), {
          status: 502,
          type: 'NoUsableData',
        });
      }
      const stale = Boolean(result.stale);
      const fetchedAt = stale ? cached?.fetchedAt || '' : new Date(now()).toISOString();
      if (!stale) {
        await writeCache(firestore, collection.id, {
          collectionId: collection.id,
          items: result.items,
          source: result.source || 'anime-provider',
          fetchedAt,
          lastSuccessfulFetchAt: fetchedAt,
          indexable: false,
          eligibleCount: 0,
        });
      }
      return { items: result.items, source: result.source || 'anime-provider', fetchedAt, stale };
    } catch (error) {
      if (Array.isArray(cached?.items) && cached.items.length) {
        log(logger, 'warn', 'Anime provider refresh failed; serving the last successful collection cache.', error, collection.id);
        return {
          items: cached.items,
          source: cached.source || 'stale-cache',
          fetchedAt: cached.fetchedAt || '',
          stale: true,
        };
      }
      throw error;
    }
  }

  async function loadHindiItems(collection, firestore, cached) {
    try {
      const verifiedRecords = await audioAvailabilityProvider.listVerified(firestore);
      if (!verifiedRecords.length) {
        const fetchedAt = new Date(now()).toISOString();
        await writeCache(firestore, collection.id, {
          collectionId: collection.id,
          items: [],
          source: 'verified-audio-records',
          fetchedAt,
          lastSuccessfulFetchAt: fetchedAt,
          indexable: false,
          eligibleCount: 0,
        });
        return { items: [], audioAvailability: new Map(), source: 'verified-audio-records', fetchedAt, stale: false };
      }

      const cachedItems = new Map((Array.isArray(cached?.items) ? cached.items : [])
        .flatMap(item => {
          const identities = [itemIdentity(item), `anilist:${Number(item?.anilistId)}`]
            .filter(identity => identity && identity !== 'anilist:0');
          return identities.map(identity => [identity, item]);
        }));
      const records = verifiedRecords.filter(record => record.hindiDubStatus === 'VERIFIED');
      let usedStaleMetadata = false;
      const loaded = await mapWithConcurrency(records, async record => {
        const identity = record.animeId;
        const cachedItem = cachedItems.get(identity);
        const itemTimestamp = Date.parse(cachedItem?.metadataFetchedAt || cached?.fetchedAt || '');
        if (cachedItem && Number.isFinite(itemTimestamp) && now() - itemTimestamp < ANIME_COLLECTION_CACHE_TTL_MS) {
          return { ...cachedItem, audioAvailability: record, hindiDubStatus: 'VERIFIED' };
        }
        const [, id] = identity.split(':');
        const malId = identity.startsWith('mal:') ? Number(id) : null;
        const anilistId = identity.startsWith('anilist:') ? Number(id) : null;
        try {
          const result = await animeService.details(anilistId, malId);
          if (!result?.item) throw new Error('The anime provider returned no detail for a verified audio record.');
          if (result.stale) {
            usedStaleMetadata = true;
            if (cachedItem) return { ...cachedItem, audioAvailability: record, hindiDubStatus: 'VERIFIED' };
          }
          return {
            ...result.item,
            audioAvailability: record,
            hindiDubStatus: 'VERIFIED',
            metadataFetchedAt: result.stale ? '' : new Date(now()).toISOString(),
          };
        } catch (error) {
          if (cachedItem) {
            log(logger, 'warn', 'Could not refresh metadata for a verified Hindi-audio title; serving cached metadata.', error, collection.id);
            return { ...cachedItem, audioAvailability: record, hindiDubStatus: 'VERIFIED' };
          }
          log(logger, 'warn', 'Could not load metadata for a verified Hindi-audio title.', error, collection.id);
          return null;
        }
      });
      const items = loaded.filter(Boolean);
      if (!items.length) {
        throw Object.assign(new Error('Could not load catalogue metadata for verified Hindi-audio records.'), {
          status: 503,
          type: 'VerifiedAnimeMetadataUnavailable',
        });
      }
      const audioAvailability = new Map(items.flatMap(item => [
        [itemIdentity(item), item.audioAvailability],
        ...(Number(item.anilistId) > 0 ? [[`anilist:${Number(item.anilistId)}`, item.audioAvailability]] : []),
      ]));
      const fetchedAt = usedStaleMetadata ? cached?.fetchedAt || '' : new Date(now()).toISOString();
      if (!usedStaleMetadata) {
        await writeCache(firestore, collection.id, {
          collectionId: collection.id,
          items,
          source: 'verified-audio-records',
          fetchedAt,
          lastSuccessfulFetchAt: fetchedAt,
          indexable: false,
          eligibleCount: 0,
        });
      }
      return { items, audioAvailability, source: 'verified-audio-records', fetchedAt, stale: usedStaleMetadata };
    } catch (error) {
      if (Array.isArray(cached?.items) && cached.items.length) {
        log(logger, 'warn', 'Hindi-audio evidence refresh failed; serving the last successful verified collection cache.', error, collection.id);
        const items = cached.items.filter(item =>
          normalizeAudioAvailability(item.audioAvailability, itemIdentity(item)).hindiDubStatus === 'VERIFIED'
        );
        const audioAvailability = new Map(items.map(item => [itemIdentity(item), item.audioAvailability]));
        return {
          items,
          audioAvailability,
          source: cached.source || 'stale-verified-audio-cache',
          fetchedAt: cached.fetchedAt || '',
          stale: true,
        };
      }
      throw error;
    }
  }

  return {
    async load(collection, firestore) {
      const cached = await readCache(firestore, collection.id);
      const result = collection.strategy === 'hindi-verified'
        ? await loadHindiItems(collection, firestore, cached)
        : await loadProviderItems(collection, firestore, cached);
      return { ...result, cache: cached };
    },

    async updateIndexability(collection, firestore, { indexable, eligibleCount, fetchedAt } = {}) {
      await writeCache(firestore, collection.id, {
        collectionId: collection.id,
        indexable: Boolean(indexable),
        eligibleCount: Math.max(0, Number(eligibleCount) || 0),
        eligibilityCheckedAt: new Date(now()).toISOString(),
        fetchedAt: fetchedAt || null,
      }, true);
    },
  };
}
