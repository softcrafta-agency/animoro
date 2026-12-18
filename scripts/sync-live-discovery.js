import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const OUTPUT_PATH = fileURLToPath(new URL('../public/live-discovery.json', import.meta.url));

export const LIVE_DISCOVERY_SOURCES = [
  { id: 'animenewsnetwork', name: 'Anime News Network', url: 'https://www.animenewsnetwork.com/all/rss.xml', kind: 'rss' },
  { id: 'google-news-anime', name: 'Google News — anime', url: 'https://news.google.com/rss/search?q=anime%20when%3A7d&hl=en-US&gl=US&ceid=US%3Aen', kind: 'rss' },
];

function decodeXml(value = '') {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, '')
    .trim();
}

function tagValue(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? decodeXml(match[1]) : '';
}

export function parseRss(text) {
  return [...text.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)].map((match) => {
    const item = match[1];
    const published = tagValue(item, 'pubDate');
    return {
      title: tagValue(item, 'title'),
      url: tagValue(item, 'link'),
      summary: tagValue(item, 'description'),
      publishedAt: published ? new Date(published).toISOString() : null,
    };
  }).filter(item => item.title && item.url);
}

export function stableDiscoveryId(providerId, url, title) {
  const input = `${providerId}:${url || title}`;
  let hash = 0;
  for (let index = 0; index < input.length; index += 1) {
    hash = ((hash << 5) - hash + input.charCodeAt(index)) | 0;
  }
  return `live-${providerId}-${(hash >>> 0).toString(36)}`;
}

export function normalizeAnnouncement(item, source, discoveredAt) {
  return {
    id: stableDiscoveryId(source.id, item.url, item.title),
    headline: item.title,
    summary: item.summary?.slice(0, 500) || '',
    sourceUrl: item.url,
    sourceName: source.name,
    providerId: source.id,
    publishedAt: item.publishedAt,
    discoveredAt,
    verificationStatus: 'pending',
  };
}

export function deduplicateAnnouncements(items) {
  const byId = new Map();
  for (const item of items) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return [...byId.values()];
}

async function fetchSource(source) {
  const response = await fetch(source.url, { headers: { Accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${source.name} returned HTTP ${response.status}`);
  const text = await response.text();
  if (!/<(?:rss|feed)\b/i.test(text)) throw new Error(`${source.name} returned invalid RSS data`);
  return parseRss(text);
}

export async function syncLiveDiscovery({ outputPath = OUTPUT_PATH, sources = LIVE_DISCOVERY_SOURCES, now = new Date() } = {}) {
  const discoveredAt = now.toISOString();
  const providerStatus = [];
  const announcements = [];

  for (const source of sources) {
    try {
      const items = await fetchSource(source);
      announcements.push(...items.map(item => normalizeAnnouncement(item, source, discoveredAt)));
      providerStatus.push({ id: source.id, name: source.name, status: 'ok', lastSyncAt: discoveredAt, lastError: null, itemCount: items.length });
    } catch (error) {
      providerStatus.push({ id: source.id, name: source.name, status: 'error', lastSyncAt: discoveredAt, lastError: error.message, itemCount: 0 });
    }
  }

  const next = {
    version: 1,
    synchronizedAt: discoveredAt,
    events: [],
    announcements: deduplicateAnnouncements(announcements)
      .sort((left, right) => (Date.parse(right.publishedAt || 0) || 0) - (Date.parse(left.publishedAt || 0) || 0))
      .slice(0, 100),
    providerStatus,
  };

  await writeFile(outputPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const result = await syncLiveDiscovery();
    console.log(`Live discovery synchronized: ${result.announcements.length} announcements.`);
  } catch (error) {
    console.error('Live discovery sync failed.', error);
    process.exitCode = 1;
  }
}
