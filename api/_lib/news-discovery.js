import { createHash } from 'node:crypto';

export function normalizeNewsTitle(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/&(?:amp|#38);/g, ' & ')
    .replace(/( & )/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\band\b/g, 'and')
    .trim()
    .replace(/\s+/g, ' ');
}

export function canonicalNewsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    const tracking = new Set([
      'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
      'fbclid', 'gclid', 'mc_cid', 'mc_eid',
    ]);
    [...url.searchParams.keys()].forEach(key => {
      if (tracking.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key);
    });
    url.hostname = url.hostname.toLowerCase();
    url.hash = '';
    return url.toString();
  } catch {
    return '';
  }
}

export function newsFingerprint({ title, animeId = '', publisher = '', publishedAt = '' }) {
  const sourceKey = [normalizeNewsTitle(title), String(animeId || '').trim(), String(publisher || '').trim().toLowerCase(), String(publishedAt || '').slice(0, 10)]
    .join('|');
  return createHash('sha256').update(sourceKey).digest('hex');
}

export function deduplicateNewsStories(stories) {
  const seenUrls = new Set();
  const seenTitles = new Set();
  const seenFingerprints = new Set();
  return (Array.isArray(stories) ? stories : []).filter(story => {
    const url = canonicalNewsUrl(story?.url);
    const title = normalizeNewsTitle(story?.title);
    const fingerprint = newsFingerprint(story || {});
    const duplicate = (url && seenUrls.has(url)) ||
      (title && seenTitles.has(title)) ||
      seenFingerprints.has(fingerprint);
    if (!duplicate) {
      if (url) seenUrls.add(url);
      if (title) seenTitles.add(title);
      seenFingerprints.add(fingerprint);
    }
    return !duplicate;
  });
}

function decodeXml(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gi, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)));
}

function tagText(block, names) {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i'));
    if (match) return decodeXml(match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  }
  return '';
}

function tagAttribute(block, tag, attribute) {
  const match = block.match(new RegExp(`<${tag}\\b[^>]*\\b${attribute}=["']([^"']+)["'][^>]*>`, 'i'));
  return match ? decodeXml(match[1]) : '';
}

export function parseRssXml(xml, source = {}) {
  const text = String(xml || '');
  const blocks = [...text.matchAll(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)>/gi)].map(match => match[0]);
  return blocks.map(block => {
    const title = tagText(block, ['title']);
    const url = tagText(block, ['link']) || tagAttribute(block, 'link', 'href');
    const publishedAt = tagText(block, ['pubDate', 'published', 'updated', 'dc:date']);
    const summary = tagText(block, ['description', 'summary', 'content']);
    const image = tagAttribute(block, 'media:thumbnail', 'url') ||
      tagAttribute(block, 'media:content', 'url') ||
      tagAttribute(block, 'enclosure', 'url');
    const categories = [...block.matchAll(/<(?:category|dc:subject)\b[^>]*>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))<\/(?:category|dc:subject)>/gi)]
      .map(match => decodeXml((match[1] || match[2] || '').replace(/<[^>]+>/g, '').trim()))
      .filter(Boolean);
    return {
      title,
      url: canonicalNewsUrl(url),
      publishedAt,
      summary,
      coverImage: canonicalNewsUrl(image),
      categories: [...new Set(categories)].slice(0, 20),
      publisher: source.publisher || source.name || '',
      sourceId: source.id || '',
      sourceType: 'rss',
    };
  }).filter(story => story.title && story.url);
}

async function withRetry(task, { retries = 2, delayMs = 250 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise(resolve => setTimeout(resolve, delayMs * (2 ** attempt)));
    }
  }
  throw lastError;
}

export async function fetchRssSources(sources, { fetchImpl = fetch, timeoutMs = 10_000 } = {}) {
  const stories = [];
  const errors = [];
  for (const source of (Array.isArray(sources) ? sources : []).filter(item => item.enabled !== false)) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await withRetry(async () => {
        const upstream = await fetchImpl(source.url, { signal: controller.signal, headers: { Accept: 'application/rss+xml, application/xml, text/xml' } });
        if (!upstream.ok) throw new Error(`RSS source returned HTTP ${upstream.status}`);
        return upstream;
      });
      stories.push(...parseRssXml(await response.text(), source));
    } catch (error) {
      errors.push({ sourceId: source.id || source.url, sourceUrl: source.url, error: error?.message || String(error) });
    } finally {
      clearTimeout(timeout);
    }
  }
  return { stories: deduplicateNewsStories(stories), errors };
}

export async function fetchJikanNews({ fetchImpl = fetch, timeoutMs = 10_000, limit = 5 } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const topResponse = await withRetry(() => fetchImpl('https://api.jikan.moe/v4/top/anime?limit=' + Math.max(1, Math.min(limit, 10)), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    }));
    if (!topResponse.ok) throw new Error(`Jikan top anime returned HTTP ${topResponse.status}`);
    const topPayload = await topResponse.json();
    const stories = [];
    for (const anime of (topPayload.data || []).slice(0, limit)) {
      const newsController = new AbortController();
      const newsTimeout = setTimeout(() => newsController.abort(), timeoutMs);
      try {
        const response = await withRetry(() => fetchImpl(`https://api.jikan.moe/v4/anime/${anime.mal_id}/news`, {
          headers: { Accept: 'application/json' },
          signal: newsController.signal,
        }));
        if (!response.ok) continue;
        const payload = await response.json();
        for (const item of payload.data || []) {
          stories.push({
            title: item.title || '',
            url: canonicalNewsUrl(item.url),
            publishedAt: item.date || item.published || '',
            summary: item.excerpt || '',
            publisher: item.author_name || 'MyAnimeList',
            sourceId: `jikan:${anime.mal_id}`,
            sourceType: 'jikan',
            animeId: String(anime.mal_id),
          });
        }
      } catch {
        // One Jikan anime failure must not stop other discovery sources.
      } finally {
        clearTimeout(newsTimeout);
      }
    }
    return { stories: deduplicateNewsStories(stories), errors: [] };
  } finally {
    clearTimeout(timeout);
  }
}

export async function enrichStoriesWithAniList(stories, { fetchImpl = fetch, timeoutMs = 10_000 } = {}) {
  const uniqueTitles = [...new Set((stories || []).map(story => String(story.title || '').split(/\s*[–—:-]\s*/)[0].trim()).filter(Boolean))].slice(0, 20);
  const enriched = [];
  for (const title of uniqueTitles) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await withRetry(() => fetchImpl('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          query: 'query ($search: String) { Media(search: $search, type: ANIME) { id idMal title { romaji english native } genres seasonYear format } }',
          variables: { search: title },
        }),
      }));
      if (!response.ok) continue;
      const payload = await response.json();
      if (payload.data?.Media) {
        enriched.push({ query: title, media: payload.data.Media });
      }
    } catch {
      // AniList metadata enrichment is optional.
    } finally {
      clearTimeout(timeout);
    }
  }
  const mediaByQuery = new Map(enriched.map(item => [normalizeNewsTitle(item.query), item.media]));
  return (stories || []).map(story => {
    const query = normalizeNewsTitle(String(story.title || '').split(/\s*[–—:-]\s*/)[0]);
    const media = mediaByQuery.get(query);
    return media ? { ...story, anilist: media, animeId: story.animeId || String(media.idMal || media.id || '') } : story;
  });
}
