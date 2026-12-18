const JIKAN = 'https://api.jikan.moe/v4';
const KITSU = 'https://kitsu.io/api/edge';
const YOUTUBE = 'https://www.googleapis.com/youtube/v3';
const memoryCache = new Map();

function sendJson(response, status, payload, cacheControl = 'no-store') {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', cacheControl);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(payload));
}

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function fetchJson(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstream = await fetch(url, { headers: { Accept: 'application/json' }, signal: controller.signal });
    if (!upstream.ok) {
      const error = new Error(`Upstream returned ${upstream.status}`);
      error.status = upstream.status;
      throw error;
    }
    const payload = await upstream.json();
    if (!payload || typeof payload !== 'object') throw new Error('Invalid upstream JSON');
    return payload;
  } finally { clearTimeout(timeout); }
}

async function requestWithRetry(url, attempts = 3) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try { return await fetchJson(url); } catch (error) {
      lastError = error;
      if ([400, 401, 403, 404].includes(Number(error?.status))) throw error;
      if (attempt < attempts - 1) await sleep(250 * (2 ** attempt));
    }
  }
  throw lastError;
}

function cacheGet(key, maxAgeMs) {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.updatedAt <= maxAgeMs) return entry.value;
  return entry;
}

function cacheSet(key, value) {
  memoryCache.set(key, { value, updatedAt: Date.now() });
  return value;
}

function poster(item) {
  return item?.images?.webp?.large_image_url || item?.images?.jpg?.large_image_url ||
    item?.images?.webp?.image_url || item?.images?.jpg?.image_url || '';
}

function normalizeJikan(item) {
  return {
    id: item.mal_id, malId: item.mal_id,
    title: item.title_english || item.title || item.title_japanese || 'Untitled',
    japaneseTitle: item.title_japanese || '', description: item.synopsis || '',
    poster: poster(item), status: item.status || '', episodes: item.episodes,
    broadcast: item.broadcast || null, url: item.url || '', source: 'jikan',
  };
}

function normalizeKitsu(item) {
  const attributes = item?.attributes || {};
  return {
    id: item.id, title: attributes.canonicalTitle || attributes.titles?.en || attributes.titles?.en_jp || 'Untitled',
    japaneseTitle: attributes.titles?.ja_jp || '', description: attributes.synopsis || '',
    poster: attributes.posterImage?.large || attributes.posterImage?.original || '',
    status: attributes.status || '', episodes: attributes.episodeCount,
    broadcast: attributes.airingSchedule ? { day: attributes.airingSchedule } : null,
    url: `https://kitsu.io/anime/${item.id}`, source: 'kitsu',
  };
}

function scheduleEntry(item) {
  const broadcast = item.broadcast || {};
  return { ...item, weekday: broadcast.day || null, japanTime: broadcast.time || null, timezone: broadcast.timezone || 'Asia/Tokyo' };
}

async function jikan(resource) {
  const urls = {
    schedule: `${JIKAN}/schedules?sfw=true&limit=25`,
    now: `${JIKAN}/seasons/now?sfw=true&limit=25`,
    upcoming: `${JIKAN}/seasons/upcoming?sfw=true&limit=25`,
  };
  const payload = await requestWithRetry(urls[resource]);
  return (payload.data || []).map(normalizeJikan).map(scheduleEntry);
}

async function kitsu(resource) {
  if (resource === 'schedule') return [];
  const payload = await requestWithRetry(`${KITSU}/anime?page[limit]=25&sort=-averageRating`);
  return (payload.data || []).map(normalizeKitsu);
}

async function withProviders(resource) {
  for (const provider of [jikan, kitsu]) {
    try {
      const value = await provider(resource);
      if (Array.isArray(value)) return { items: value, provider: provider === jikan ? 'jikan' : 'kitsu', stale: false };
    } catch {}
  }
  return null;
}

async function youtubeVideos() {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return [];
  const query = encodeURIComponent('anime official trailer');
  const payload = await requestWithRetry(`${YOUTUBE}/search?part=snippet&type=video&maxResults=12&q=${query}&key=${encodeURIComponent(key)}`);
  return (payload.items || []).map(item => ({
    videoId: item.id?.videoId, title: item.snippet?.title || '',
    channelTitle: item.snippet?.channelTitle || '',
    thumbnail: item.snippet?.thumbnails?.high?.url || item.snippet?.thumbnails?.default?.url || '',
    publishedAt: item.snippet?.publishedAt || null,
  })).filter(item => item.videoId);
}

export async function handleLiveData(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return sendJson(response, 405, { error: 'Method Not Allowed' });
  }
  const resource = String(request.query?.liveResource || request.query?.resource || 'schedule');
  if (!['schedule', 'now', 'upcoming', 'videos'].includes(resource)) return sendJson(response, 400, { error: 'Unsupported live data resource.' });
  const cacheKey = `live:${resource}`;
  const cached = cacheGet(cacheKey, 15 * 60 * 1000);
  if (cached) return sendJson(response, 200, { ...cached, cached: true }, 'public, s-maxage=300, stale-while-revalidate=900');
  try {
    let result = resource === 'videos'
      ? { items: await youtubeVideos(), provider: 'youtube', stale: false }
      : await withProviders(resource);
    if (!result) {
      const stale = memoryCache.get(cacheKey);
      if (stale) return sendJson(response, 200, { ...stale.value, cached: true, stale: true }, 'public, s-maxage=60');
      return sendJson(response, 502, { error: 'All anime providers are unavailable.', items: [], stale: false });
    }
    const payload = { ...result, updatedAt: new Date().toISOString() };
    cacheSet(cacheKey, payload);
    return sendJson(response, 200, payload, 'public, s-maxage=300, stale-while-revalidate=900');
  } catch {
    const stale = memoryCache.get(cacheKey);
    if (stale) return sendJson(response, 200, { ...stale.value, cached: true, stale: true }, 'public, s-maxage=60');
    return sendJson(response, 502, { error: 'Live data is temporarily unavailable.', items: [] });
  }
}
