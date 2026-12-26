import { getAdminServices } from './_lib/firebase-admin.js';
import { buildSitemap } from './_lib/sitemap.js';
import { getTenraiRequestUrl, isValidTenraiPayload } from './_lib/tenrai.js';

const CACHE_CONTROL = 'no-store';
export const DISCOVERY_MIN_RESULTS = 12;

export const ELIGIBLE_DISCOVERY_REQUESTS = [
  ...['action', 'romance', 'isekai', 'fantasy', 'comedy', 'adventure', 'psychological', 'horror', 'sci-fi', 'slice-of-life'].map(slug => ({
    path: `/anime/genre/${slug}`,
    query: { resource: 'anime', genres: ({ action: '1', romance: '22', isekai: '62', fantasy: '10', comedy: '4', adventure: '2', psychological: '40', horror: '14', 'sci-fi': '24', 'slice-of-life': '36' })[slug], limit: 24 },
  })),
  ...['2027', '2026', '2025'].map(year => ({
    path: `/anime/year/${year}`,
    query: { resource: 'anime', year, limit: 24 },
  })),
  ...['winter', 'spring', 'summer', 'fall'].map(season => ({
    path: `/anime/season/${season}-2027`,
    query: { resource: 'season', season, year: '2027', limit: 24 },
  })),
  ...['tv', 'movie', 'ova', 'ona'].map(type => ({
    path: `/anime/type/${type}`,
    query: { resource: 'anime', type, limit: 24 },
  })),
  { path: '/anime/top-rated', query: { resource: 'top', limit: 24 } },
  { path: '/anime/most-popular', query: { resource: 'anime', limit: 24, order_by: 'popularity', sort: 'asc' } },
  { path: '/anime/hidden-gems', query: { resource: 'anime', limit: 24, min_score: '7', order_by: 'popularity', sort: 'desc' } },
];

export async function loadEligibleDiscoveryPaths(fetchImpl = fetch) {
  const eligible = await Promise.all(ELIGIBLE_DISCOVERY_REQUESTS.map(async ({ path, query }) => {
    try {
      const response = await fetchImpl(getTenraiRequestUrl(query), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) return null;
      const payload = await response.json();
      if (!isValidTenraiPayload(payload, query.resource) || !Array.isArray(payload.data)) return null;
      return payload.data.length >= DISCOVERY_MIN_RESULTS ? path : null;
    } catch {
      return null;
    }
  }));
  return eligible.filter(Boolean);
}

async function loadSitemap(firestore, { fetchImpl = fetch } = {}) {
  const [postsSnapshot, animeSnapshot, upcomingSnapshot, authorsSnapshot, liveEventsSnapshot, collectionCacheSnapshot] = await Promise.all([
    firestore.collection('posts').where('status', '==', 'published').get(),
    firestore.collection('anime').where('visibility', '==', 'published').get(),
    firestore.collection('upcomingAnime').where('status', '==', 'published').get(),
    firestore.collection('authors').get(),
    firestore.collection('live_public_events').where('publicationStatus', '==', 'published').get(),
    firestore.collection('anime_collection_cache').get(),
  ]);

  const posts = postsSnapshot.docs.map(document => document.data());
  const anime = animeSnapshot.docs.map(document => document.data());
  const upcoming = upcomingSnapshot.docs.map(document => document.data());
  const authors = authorsSnapshot.docs.map(document => ({ id: document.id, ...document.data() }));
  const liveEvents = liveEventsSnapshot.docs.map(document => document.data());
  const collectionEntries = collectionCacheSnapshot.docs.map(document => document.data());
  const discoveryPaths = await loadEligibleDiscoveryPaths(fetchImpl);
  return buildSitemap(posts, [], anime, upcoming, authors, discoveryPaths, liveEvents, collectionEntries);
}

export function createSitemapHandler({ getServices = getAdminServices, fetchImpl = fetch, logger = console } = {}) {
  return async function sitemapHandler(request, response) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      response.setHeader('Content-Type', 'text/plain; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      response.statusCode = 405;
      return response.end('Method Not Allowed');
    }

    try {
      const { firestore } = getServices();
      const xml = await loadSitemap(firestore, { fetchImpl });
      response.setHeader('Content-Type', 'application/xml; charset=utf-8');
      response.setHeader('Cache-Control', CACHE_CONTROL);
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.statusCode = 200;
      return response.end(request.method === 'HEAD' ? '' : xml);
    } catch (error) {
      logger.error('Failed to generate sitemap.xml from Firestore:', error);
      response.setHeader('Content-Type', 'text/plain; charset=utf-8');
      response.setHeader('Cache-Control', 'no-store');
      response.statusCode = 503;
      return response.end('Sitemap is temporarily unavailable.');
    }
  };
}

export default createSitemapHandler();
