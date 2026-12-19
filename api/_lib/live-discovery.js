import { createHash } from 'node:crypto';
import { getAdminServices } from './firebase-admin.js';

export const LIVE_DISCOVERY_SOURCES = [
  {
    id: 'animenewsnetwork',
    name: 'Anime News Network',
    url: 'https://www.animenewsnetwork.com/all/rss.xml',
  },
  {
    id: 'google-news-anime',
    name: 'Google News — anime',
    url: 'https://news.google.com/rss/search?q=anime%20when%3A7d&hl=en-US&gl=US&ceid=US%3Aen',
  },
];

const CACHE_COLLECTION = 'live_discovery_cache';
const CACHE_DOCUMENT = 'latest';
const MAX_ANNOUNCEMENTS = 100;

function decodeXml(value = '') {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tagValue(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}\\s*>`, 'i'));
  return match ? decodeXml(match[1]) : '';
}

function tagAttribute(xml, tag, attribute) {
  const match = xml.match(new RegExp(`<${tag}\\b[^>]*\\b${attribute}=["']([^"']+)["'][^>]*>`, 'i'));
  return match ? decodeXml(match[1]) : '';
}

export function canonicalLiveUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith('utm_') || ['fbclid', 'gclid'].includes(key.toLowerCase())) {
        url.searchParams.delete(key);
      }
    }
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

export function parseLiveRss(text) {
  const blocks = String(text || '').matchAll(/<item\b[\s\S]*?<\/item\s*>|<entry\b[\s\S]*?<\/entry\s*>/gi);
  return [...blocks].map(([block]) => {
    const title = tagValue(block, 'title').slice(0, 300);
    const url = canonicalLiveUrl(tagValue(block, 'link') || tagAttribute(block, 'link', 'href'));
    const rawPublishedAt = tagValue(block, 'pubDate') ||
      tagValue(block, 'published') ||
      tagValue(block, 'updated');
    const publishedTime = Date.parse(rawPublishedAt);
    return {
      title,
      url,
      summary: tagValue(block, 'description') || tagValue(block, 'summary'),
      publishedAt: Number.isFinite(publishedTime) ? new Date(publishedTime).toISOString() : null,
    };
  }).filter(item => item.title && item.url);
}

function stableDiscoveryId(providerId, url) {
  const digest = createHash('sha256').update(`${providerId}:${url}`).digest('hex').slice(0, 20);
  return `live-${providerId}-${digest}`;
}

function normalizeAnnouncement(item, source, discoveredAt) {
  return {
    id: stableDiscoveryId(source.id, item.url),
    headline: item.title,
    summary: item.summary.slice(0, 500),
    sourceUrl: item.url,
    sourceName: source.name,
    providerId: source.id,
    publishedAt: item.publishedAt,
    discoveredAt,
    verificationStatus: 'pending',
  };
}

export async function collectLiveDiscovery({
  sources = LIVE_DISCOVERY_SOURCES,
  fetchImpl = fetch,
  now = () => new Date(),
} = {}) {
  const synchronizedAt = now().toISOString();
  const providerStatus = [];
  const announcements = [];
  const seenUrls = new Set();

  for (const source of sources) {
    try {
      const response = await fetchImpl(source.url, {
        headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error(`${source.name} returned HTTP ${response.status}`);
      const xml = await response.text();
      if (!/<(?:rss|rdf:RDF|feed)\b/i.test(xml)) {
        throw new Error(`${source.name} returned invalid RSS data`);
      }
      const items = parseLiveRss(xml);
      for (const item of items) {
        if (seenUrls.has(item.url)) continue;
        seenUrls.add(item.url);
        announcements.push(normalizeAnnouncement(item, source, synchronizedAt));
      }
      providerStatus.push({
        id: source.id,
        name: source.name,
        status: 'ok',
        lastSyncAt: synchronizedAt,
        lastError: null,
        itemCount: items.length,
      });
    } catch (error) {
      const message = error?.message || String(error);
      providerStatus.push({
        id: source.id,
        name: source.name,
        status: 'error',
        lastSyncAt: synchronizedAt,
        lastError: message.slice(0, 300),
        itemCount: 0,
      });
    }
  }

  announcements.sort((left, right) =>
    (Date.parse(right.publishedAt || '') || 0) - (Date.parse(left.publishedAt || '') || 0)
  );
  return {
    snapshot: {
      version: 1,
      synchronizedAt,
      events: [],
      announcements: announcements.slice(0, MAX_ANNOUNCEMENTS),
      providerStatus,
    },
    successfulProviderCount: providerStatus.filter(provider => provider.status === 'ok').length,
  };
}

function isIsoDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function serializeSnapshot(value) {
  if (!value || value.version !== 1 || !isIsoDate(value.synchronizedAt) ||
      !Array.isArray(value.events) || value.events.length !== 0 ||
      !Array.isArray(value.announcements) || !Array.isArray(value.providerStatus)) {
    return null;
  }

  const announcements = value.announcements.map(item => {
    const sourceUrl = canonicalLiveUrl(item?.sourceUrl);
    if (!item || typeof item.id !== 'string' || typeof item.headline !== 'string' ||
        !item.headline || !sourceUrl || typeof item.sourceName !== 'string' ||
        typeof item.providerId !== 'string' || typeof item.summary !== 'string' ||
        !isIsoDate(item.discoveredAt) ||
        (item.publishedAt !== null && !isIsoDate(item.publishedAt))) {
      return null;
    }
    return {
      id: item.id.slice(0, 100),
      headline: item.headline.slice(0, 300),
      summary: item.summary.slice(0, 500),
      sourceUrl,
      sourceName: item.sourceName.slice(0, 100),
      providerId: item.providerId.slice(0, 100),
      publishedAt: item.publishedAt,
      discoveredAt: item.discoveredAt,
      verificationStatus: 'pending',
    };
  });
  if (announcements.some(item => item === null)) return null;

  const providerStatus = value.providerStatus.map(provider => {
    if (!provider || typeof provider.id !== 'string' || typeof provider.name !== 'string' ||
        !['ok', 'error'].includes(provider.status) || !isIsoDate(provider.lastSyncAt) ||
        !Number.isInteger(provider.itemCount) || provider.itemCount < 0 ||
        (provider.lastError !== null && typeof provider.lastError !== 'string')) {
      return null;
    }
    return {
      id: provider.id.slice(0, 100),
      name: provider.name.slice(0, 100),
      status: provider.status,
      lastSyncAt: provider.lastSyncAt,
      lastError: provider.lastError?.slice(0, 300) ?? null,
      itemCount: provider.itemCount,
    };
  });
  if (providerStatus.some(provider => provider === null)) return null;

  return {
    version: 1,
    synchronizedAt: value.synchronizedAt,
    events: [],
    announcements: announcements.slice(0, MAX_ANNOUNCEMENTS),
    providerStatus,
  };
}

function sendJson(response, statusCode, payload, cacheControl = 'no-store') {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', cacheControl);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.statusCode = statusCode;
  return response.end(JSON.stringify(payload));
}

export function createLiveDiscoveryHandler({
  getServices = getAdminServices,
  collect = collectLiveDiscovery,
  logger = console,
} = {}) {
  return async function liveDiscoveryHandler(request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendJson(response, 405, { error: 'Method Not Allowed' });
    }

    const isSyncRequest = request.query?.sync === '1';
    const cronSecret = process.env.CRON_SECRET;
    if (isSyncRequest && (!cronSecret ||
        request.headers?.authorization !== `Bearer ${cronSecret}`)) {
      return sendJson(response, 401, { error: 'Cron authorization required.' });
    }

    let firestore;
    try {
      firestore = getServices().firestore;
    } catch (error) {
      logger.error('Live discovery Firestore initialization failed.', {
        message: error?.message || String(error),
      });
      return sendJson(response, 503, { error: 'Live discovery storage is unavailable.' });
    }

    const cacheDocument = firestore.collection(CACHE_COLLECTION).doc(CACHE_DOCUMENT);
    if (isSyncRequest) {
      try {
        const { snapshot, successfulProviderCount } = await collect();
        if (successfulProviderCount === 0) {
          logger.error('Live discovery sync failed for every provider.', {
            providerStatus: snapshot.providerStatus,
          });
          return sendJson(response, 502, {
            error: 'No live discovery providers could be reached; the previous cache was preserved.',
            providerStatus: snapshot.providerStatus,
          });
        }
        await cacheDocument.set(snapshot);
        return sendJson(response, 200, {
          ok: true,
          synchronizedAt: snapshot.synchronizedAt,
          announcementCount: snapshot.announcements.length,
          providerStatus: snapshot.providerStatus,
        });
      } catch (error) {
        logger.error('Live discovery sync could not be persisted.', {
          message: error?.message || String(error),
        });
        return sendJson(response, 503, { error: 'Live discovery sync could not be completed.' });
      }
    }

    try {
      const cached = await cacheDocument.get();
      if (!cached.exists) {
        return sendJson(response, 503, { error: 'Live discovery has not been synchronized yet.' });
      }
      const snapshot = serializeSnapshot(cached.data());
      if (!snapshot) {
        logger.error('Live discovery cache failed validation.');
        return sendJson(response, 503, { error: 'Live discovery cache is invalid.' });
      }
      return sendJson(response, 200, snapshot, 'public, max-age=60, stale-while-revalidate=300');
    } catch (error) {
      logger.error('Live discovery cache read failed.', {
        message: error?.message || String(error),
      });
      return sendJson(response, 503, { error: 'Live discovery data is unavailable.' });
    }
  };
}
