const JIKAN = 'https://api.jikan.moe/v4';
const KITSU = 'https://kitsu.io/api/edge';
const TENRAI = 'https://api.tenrai.org/v1';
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
    const accept = String(url).startsWith(KITSU)
      ? 'application/vnd.api+json'
      : 'application/json';
    const upstream = await fetch(url, { headers: { Accept: accept }, signal: controller.signal });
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
  const age = Date.now() - entry.updatedAt;
  if (age <= maxAgeMs) return { payload: entry.value, stale: false };
  if (age <= 24 * 60 * 60 * 1000) return { payload: { ...entry.value, stale: true, cached: true }, stale: true };
  return null;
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
  let broadcast = item.broadcast;
  if (typeof broadcast === 'string') {
    const dayMatch = broadcast.match(/(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/i);
    const timeMatch = broadcast.match(/(\d{1,2}:\d{2})/);
    broadcast = {
      day: dayMatch ? `${dayMatch[1][0].toUpperCase()}${dayMatch[1].slice(1).toLowerCase()}` : null,
      time: timeMatch ? timeMatch[1] : null,
      timezone: 'Asia/Tokyo',
      string: broadcast,
    };
  }
  return {
    id: item.mal_id, malId: item.mal_id,
    title: item.title_english || item.title || item.title_japanese || 'Untitled',
    japaneseTitle: item.title_japanese || '', description: item.synopsis || '',
    poster: poster(item), status: item.status || '', episodes: item.episodes,
    broadcast: broadcast || null, url: item.url || '', source: 'jikan',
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
  if (resource === 'schedule') throw new Error('Kitsu does not provide a reliable weekly schedule.');
  const status = resource === 'now' ? 'current' : resource === 'upcoming' ? 'upcoming' : '';
  const filter = status ? `&filter[status]=${status}` : '';
  const payload = await requestWithRetry(`${KITSU}/anime?page[limit]=20${filter}`);
  return (payload.data || []).map(normalizeKitsu);
}

async function tenrai(resource) {
  if (resource !== 'schedule') throw new Error('Tenrai fallback is only configured for schedules.');
  const weekdays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const responses = await Promise.all(weekdays.map(day =>
    requestWithRetry(`${TENRAI}/schedules?filter=${day}&limit=25&sfw=true`)
  ));
  const unique = new Map();
  responses.forEach(payload => (payload.data || []).forEach(item => {
    if (item?.mal_id) unique.set(item.mal_id, item);
  }));
  return [...unique.values()].map(normalizeJikan).map(scheduleEntry);
}

async function withProviders(resource) {
  const providers = resource === 'schedule' ? [jikan, tenrai, kitsu] : [jikan, kitsu];
  for (const provider of providers) {
    try {
      const value = await provider(resource);
      const providerName = provider === jikan ? 'jikan' : provider === tenrai ? 'tenrai' : 'kitsu';
      if (Array.isArray(value)) return { items: value, provider: providerName, stale: false };
    } catch (error) {
      const providerName = provider === jikan ? 'jikan' : provider === tenrai ? 'tenrai' : 'kitsu';
      console.error(`Live provider ${providerName} failed for ${resource}`, error?.message || error);
    }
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
  if (cached) return sendJson(response, 200, cached.payload, 'public, s-maxage=300, stale-while-revalidate=900');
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
