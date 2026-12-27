import { normalizeAnimeSlug } from './anime-url.js';
import { TENRAI_GENRES, TENRAI_GENRE_IDS } from './tenrai-genres.js';

const CACHE_PREFIX = 'animoro_tenrai_v1:';
const LIST_CACHE_MS = 15 * 60 * 1000;
const SCHEDULE_CACHE_MS = 15 * 60 * 1000;
const DETAIL_CACHE_MS = 6 * 60 * 60 * 1000;
const MAX_STALE_MS = 24 * 60 * 60 * 1000;
const REQUEST_GAP_MS = 510;
const VALID_TYPES = new Set(['tv', 'movie', 'ova', 'ona', 'special', 'music', 'cm', 'pv', 'tv_special']);
const VALID_SEASONS = new Set(['winter', 'spring', 'summer', 'fall']);

async function fetchUnifiedAnime(path) {
  const response = await fetch(`/api/jikan?provider=unified&${path}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    let body = null;
    try {
      body = await response.json();
    } catch {}
    const error = new Error(body?.error || `Anime provider request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Anime provider returned invalid JSON.');
  }
  if (!payload || !Array.isArray(payload.data) || (payload.pagination && typeof payload.pagination !== 'object')) {
    throw new Error('Anime provider returned an invalid anime data response.');
  }
  return payload;
}

function normalizeUnifiedAnime(item, kind = 'anime') {
  if (!item || typeof item !== 'object') return null;
  if (item.source === 'tenrai' || item.mal_id) return normalizeAnime(item, kind);
  const malId = Number(item.malId);
  const title = String(item.title || item.titleEnglish || item.titleRomaji || 'Untitled anime').trim();
  const anilistId = Number(item.anilistId);
  const slug = typeof item.slug === 'string' && item.slug
    ? normalizeAnimeSlug(item.slug)
    : normalizeAnimeSlug(title);
  const coverImage = String(item.coverImage || item.poster || item.image || '');
  return {
    ...item,
    id: Number.isInteger(malId) && malId > 0
      ? `mal-${malId}`
      : Number.isInteger(anilistId) && anilistId > 0
        ? `anilist-${anilistId}`
        : slug,
    malId: Number.isInteger(malId) && malId > 0 ? malId : null,
    anilistId: Number.isInteger(anilistId) && anilistId > 0 ? anilistId : null,
    slug,
    title,
    englishTitle: item.titleEnglish || item.englishTitle || '',
    japaneseTitle: item.titleNative || item.titleRomaji || item.japaneseTitle || '',
    alternativeTitles: Array.isArray(item.alternativeTitles) ? item.alternativeTitles : [],
    coverImage,
    poster: coverImage,
    bannerImage: item.bannerImage || '',
    genres: Array.isArray(item.genres) ? item.genres : [],
    themes: Array.isArray(item.themes) ? item.themes : [],
    rating: item.rating || item.score || '',
    ratingProvider: item.ratingProvider || (item.source === 'anilist' ? 'AniList' : item.source === 'jikan' ? 'MyAnimeList' : ''),
    ratingScale: item.ratingScale || (item.rating || item.score ? 10 : null),
    releaseYear: item.releaseYear || (item.year ? String(item.year) : ''),
    season: item.season || '',
    episodes: item.episodes ?? '',
    popularity: item.popularity || '',
  };
}

let requestChain = Promise.resolve();
let lastRequestAt = 0;
const inFlightRequests = new Map();

function safeStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getCached(path, allowStale = false) {
  try {
    const raw = safeStorage()?.getItem(`${CACHE_PREFIX}${path}`);
    const cached = raw ? JSON.parse(raw) : null;
    if (!cached || !cached.value || !Number.isFinite(cached.expiresAt)) return null;
    if (cached.expiresAt < Date.now() &&
        (!allowStale || !Number.isFinite(cached.staleUntil) || cached.staleUntil < Date.now())) return null;
    return cached.value;
  } catch {
    return null;
  }
}

function setCached(path, value, ttl) {
  try {
    safeStorage()?.setItem(`${CACHE_PREFIX}${path}`, JSON.stringify({
      value,
      expiresAt: Date.now() + ttl,
      staleUntil: Date.now() + ttl + MAX_STALE_MS,
    }));
  } catch {
    // Cache storage is optional; the API response remains usable without it.
  }
}

function enqueueRequest(task) {
  const run = requestChain.then(async () => {
    const wait = Math.max(0, lastRequestAt + REQUEST_GAP_MS - Date.now());
    if (wait) await new Promise(resolve => window.setTimeout(resolve, wait));
    lastRequestAt = Date.now();
    return task();
  });
  requestChain = run.catch(() => undefined);
  return run;
}

function buildRequestParams(options = {}) {
  const params = new URLSearchParams();
  Object.entries(options).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    if (Array.isArray(value)) {
      value.forEach(item => params.append(key, String(item)));
    } else {
      params.set(key, String(value));
    }
  });
  return params;
}

function buildRequestPath(resource, options = {}) {
  const params = buildRequestParams({ resource, ...options });
  return params.toString();
}

function validatePayload(payload, resource) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !Object.hasOwn(payload, 'data')) {
    throw new Error('Tenrai returned an invalid anime data response.');
  }
  if (resource === 'detail') {
    if (!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data) ||
        !Number.isInteger(Number(payload.data.mal_id)) || Number(payload.data.mal_id) < 1) {
      throw new Error('Tenrai returned an invalid anime detail response.');
    }
  } else if (!Array.isArray(payload.data)) {
    throw new Error('Tenrai returned an invalid anime list response.');
  }
  if (payload.pagination !== undefined &&
      (!payload.pagination || typeof payload.pagination !== 'object' || Array.isArray(payload.pagination))) {
    throw new Error('Tenrai returned invalid pagination metadata.');
  }
}

async function fetchTenrai(path, resource) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`/api/tenrai?${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    let body;
    try {
      body = await response.json();
    } catch {
      if (!response.ok) {
        const error = new Error(`Tenrai request failed (${response.status}); the response was not JSON.`);
        error.status = response.status;
        throw error;
      }
      throw new Error('Tenrai returned invalid JSON.');
    }
    if (!response.ok) {
      const message = body?.message || body?.error ||
        (response.status === 429
          ? 'Tenrai rate limit reached. Please retry after a short wait.'
          : `Tenrai request failed (${response.status}).`);
      const error = new Error(message);
      error.status = response.status;
      error.type = body?.type || 'UpstreamRequestError';
      error.retryAfter = response.headers?.get('retry-after') || '';
      throw error;
    }
    validatePayload(body, resource);
    return body;
  } catch (error) {
    if (error?.name === 'AbortError') {
      const timeoutError = new Error('Tenrai request timed out.');
      timeoutError.type = 'Timeout';
      throw timeoutError;
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function requestTenrai(path, ttl = LIST_CACHE_MS) {
  const cached = getCached(path);
  if (cached) return { ...cached, cached: true, stale: false };
  const pendingRequest = inFlightRequests.get(path);
  if (pendingRequest) return pendingRequest;

  const resource = new URLSearchParams(path).get('resource');
  const request = enqueueRequest(() => fetchTenrai(path, resource));
  inFlightRequests.set(path, request);
  try {
    const payload = await request;
    setCached(path, payload, ttl);
    return { ...payload, cached: false, stale: false };
  } catch (error) {
    const stale = getCached(path, true);
    if (stale) return { ...stale, cached: true, stale: true };
    throw error;
  } finally {
    inFlightRequests.delete(path);
  }
}

function namesFrom(items) {
  if (Array.isArray(items)) {
    return items.map(item => typeof item?.name === 'string' ? item.name.trim() : '').filter(Boolean);
  }
  if (typeof items === 'string') {
    return items.split(',').map(item => item.trim()).filter(Boolean);
  }
  return [];
}

function firstImage(images) {
  for (const format of [images?.webp, images?.jpg]) {
    const image = format?.large_image_url || format?.image_url || format?.small_image_url;
    if (typeof image === 'string' && image) return image;
  }
  return '';
}

function validDateParts(year, month, day) {
  if (!Number.isInteger(year) || year < 1900 || year > 2199) return false;
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (!Number.isInteger(day) || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function getRelease(item) {
  const from = item?.aired?.prop?.from || {};
  const raw = typeof item?.aired?.from === 'string' ? item.aired.from : '';
  const year = Number(from.year || item?.year || raw.slice(0, 4));
  const month = Number(from.month || raw.match(/^\d{4}-(\d{2})/)?.[1] || 0);
  const day = Number(from.day || raw.match(/^\d{4}-\d{2}-(\d{2})/)?.[1] || 0);
  if (validDateParts(year, month, day)) {
    return {
      date: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      precision: 'exact',
      source: 'Tenrai',
    };
  }
  if (Number.isInteger(year) && year >= 1900 && year < 2200 && month >= 1 && month <= 12) {
    return {
      date: `${new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)))} ${year}`,
      precision: 'month',
      source: 'Tenrai',
    };
  }
  if (Number.isInteger(year) && year >= 1900 && year < 2200) return { date: String(year), precision: 'year', source: 'Tenrai' };
  return { date: '', precision: 'unknown', source: 'Tenrai' };
}

function normalizeStatus(status) {
  const normalized = String(status || '').toLowerCase();
  if (normalized.includes('finished')) return 'completed';
  if (normalized.includes('airing')) return 'airing';
  if (normalized.includes('not yet')) return 'upcoming';
  return status || '';
}

export function normalizeAnime(item, kind = 'anime') {
  const malId = Number(item?.mal_id);
  const title = String(item?.title || item?.title_english || item?.title_japanese || 'Untitled anime').trim();
  const slugBase = normalizeAnimeSlug(item?.title_english || item?.title || title) || 'anime';
  const release = getRelease(item);
  const year = Number(item?.aired?.prop?.from?.year || item?.year || String(item?.aired?.from || '').slice(0, 4));
  const season = typeof item?.season === 'string'
    ? `${item.season.charAt(0).toUpperCase()}${item.season.slice(1)}`
    : '';
  const alternativeTitles = [...new Set((Array.isArray(item?.titles) ? item.titles : [])
    .map(entry => entry?.title)
    .filter(value => typeof value === 'string' && value && value !== title))];
  const genres = [...new Set([
    ...namesFrom(item?.genres),
    ...namesFrom(item?.explicit_genres),
    ...namesFrom(item?.themes),
    ...namesFrom(item?.demographics),
  ].flatMap(value => Array.isArray(value) ? value : [value]))];
  const score = Number(item?.score);
  const popularity = Number(item?.popularity);
  const releaseDateSource = item?.source === 'jikan' ? 'Jikan' : 'Tenrai';
  return {
    id: Number.isInteger(malId) && malId > 0 ? `tenrai-${malId}` : slugBase,
    malId: Number.isInteger(malId) && malId > 0 ? malId : null,
    slug: slugBase,
    source: 'tenrai',
    sourceLabel: 'Tenrai / MyAnimeList catalogue data',
    title,
    japaneseTitle: item?.title_japanese || '',
    alternativeTitles,
    coverImage: firstImage(item?.images),
    poster: firstImage(item?.images),
    bannerImage: '',
    synopsis: item?.synopsis || '',
    shortDescription: item?.synopsis || '',
    genres,
    themes: namesFrom(item?.themes),
    type: item?.type || '',
    status: normalizeStatus(item?.status),
    releaseStatus: kind === 'upcoming'
      ? release.precision === 'unknown' ? 'Release date not listed by Tenrai' : `${releaseDateSource} catalogue listing`
      : '',
    releaseDate: kind === 'upcoming' ? release.date : release.date,
    releaseDatePrecision: kind === 'upcoming' ? release.precision : '',
    releaseDateSource,
    releaseYear: Number.isInteger(year) && year >= 1900 && year < 2200 ? String(year) : '',
    season,
    rating: Number.isFinite(score) && score > 0 ? score : '',
    ratingProvider: Number.isFinite(score) && score > 0 ? 'MyAnimeList' : '',
    ratingScale: Number.isFinite(score) && score > 0 ? 10 : null,
    popularity: Number.isFinite(popularity) && popularity > 0 ? popularity : '',
    scoredBy: Number.isFinite(Number(item?.scored_by)) ? Number(item.scored_by) : 0,
    episodes: item?.episodes ?? '',
    studio: namesFrom(item?.studios).join(', '),
    producers: namesFrom(item?.producers).join(', '),
    sourceMaterial: item?.source || '',
    ageRating: item?.rating || '',
    trailerUrl: item?.trailer?.url || '',
    malUrl: item?.url || '',
    broadcast: item?.broadcast && typeof item.broadcast === 'object' ? item.broadcast : null,
    airing: item?.airing === true,
    nextEpisode: null,
    duration: typeof item?.duration === 'string' && !/unknown/i.test(item.duration) ? item.duration : '',
    airedLabel: typeof item?.aired?.string === 'string' && !/not available/i.test(item.aired.string) ? item.aired.string : '',
    englishTitle: item?.title_english || '',
    relations: (Array.isArray(item?.relations) ? item.relations : [])
      .map(relation => ({
        relation: String(relation?.relation || ''),
        entries: (Array.isArray(relation?.entry) ? relation.entry : [])
          .filter(entry => entry?.type === 'anime' && Number.isInteger(Number(entry?.mal_id)) && Number(entry.mal_id) > 0)
          .map(entry => ({ malId: Number(entry.mal_id), title: String(entry.name || '') })),
      }))
      .filter(relation => relation.relation && relation.entries.length),
    streaming: (Array.isArray(item?.streaming) ? item.streaming : [])
      .filter(entry => typeof entry?.url === 'string' && /^https:\/\//i.test(entry.url))
      .map(entry => ({ name: String(entry.name || 'Stream'), url: entry.url })),
  };
}

function mapGenreToTenrai(genre) {
  const value = String(genre || '').trim().toLowerCase().replace(/[_–—]/g, '-');
  if (!value) return '';
  if (/^\d+(?:,\d+){0,24}$/.test(value)) {
    const ids = value.split(',');
    if (ids.some(id => !TENRAI_GENRE_IDS.has(id))) {
      throw new TypeError(`Unsupported Tenrai anime genre ID: ${value}`);
    }
    return value;
  }
  if (!Object.hasOwn(TENRAI_GENRES, value)) {
    throw new TypeError(`Unsupported anime genre: ${genre}`);
  }
  return TENRAI_GENRES[value];
}

function requestGenre(options = {}) {
  const genres = Array.isArray(options.genres)
    ? options.genres
    : typeof options.genres === 'string' && options.genres.trim()
      ? options.genres.split(',').map(item => item.trim()).filter(Boolean)
      : [];

  if (genres.length > 0) {
    return genres.map(mapGenreToTenrai).join(',');
  }
  if (options.genre !== undefined && options.genre !== null && options.genre !== '') {
    return mapGenreToTenrai(options.genre);
  }
  return '';
}

function normalizeApiStatus(status) {
  const value = String(status || '').trim().toLowerCase();
  if (['completed', 'complete', 'finished', 'finished airing'].includes(value)) return 'complete';
  if (['airing', 'currently airing'].includes(value)) return 'airing';
  if (['upcoming', 'not yet aired', 'not yet airing'].includes(value)) return 'upcoming';
  return value;
}

function normalizeSort(options = {}) {
  const aliases = {
    popular: 'popularity',
    'most-popular': 'popularity',
    'top-rated': 'score',
    'top_rated': 'score',
    newest: 'start_date',
    'newest-first': 'start_date',
    'newest_first': 'start_date',
  };
  const requested = String(options.orderBy || 'popularity').trim().toLowerCase();
  const normalized = aliases[requested] || requested;
  const allowed = new Set(['popularity', 'score', 'title', 'start_date', 'members']);
  const orderBy = allowed.has(normalized) ? normalized : 'popularity';
  const requestedDirection = String(options.sort || '').trim().toLowerCase();
  const defaultDirection = orderBy === 'title' || orderBy === 'popularity' ? 'asc' : 'desc';
  return {
    order_by: orderBy,
    sort: ['asc', 'desc'].includes(requestedDirection) ? requestedDirection : defaultDirection,
  };
}

function mapItems(payload, kind = 'anime') {
  return payload.data
    .map(item => item?.source === 'anilist' || item?.source === 'jikan'
      ? normalizeUnifiedAnime(item, kind)
      : normalizeAnime(item, kind))
    .filter(item => item?.title);
}

export async function getRegionalTrending(options = {}) {
  const region = String(options.region || 'IN').trim().toUpperCase() === 'IN' ? 'IN' : 'GLOBAL';
  const page = options.page || 1;
  const limit = options.limit || 24;
  const path = `resource=regional-trending&region=${encodeURIComponent(region)}&page=${encodeURIComponent(page)}&limit=${encodeURIComponent(limit)}`;
  const cached = getCached(path);
  if (cached) return { ...cached, cached: true, stale: false };
  const pendingRequest = inFlightRequests.get(path);
  if (pendingRequest) return pendingRequest;

  const request = (async () => {
    try {
      const payload = await fetchUnifiedAnime(path);
      const items = deduplicateAnimeItems(mapItems(payload));
      if (!items.length) {
        throw Object.assign(new Error('The regional ranking provider returned no usable anime.'), {
          status: 502,
          type: 'NoUsableData',
        });
      }
      const result = {
        items,
        pagination: {
          current_page: page,
          last_visible_page: page,
          has_next_page: payload.data.length === limit,
        },
        source: payload.source || 'providers',
        region,
        estimatedRegionalRanking: Boolean(payload.estimatedRegionalRanking),
        methodology: Array.isArray(payload.methodology) ? payload.methodology : [],
        lastUpdatedAt: payload.lastUpdatedAt || '',
        analyticsSource: payload.analyticsSource || '',
        label: payload.label || (region === 'IN' ? 'Trending in India — estimated' : 'Global trending'),
      };
      setCached(path, result, LIST_CACHE_MS);
      return { ...result, cached: false, stale: Boolean(payload.stale) };
    } catch (error) {
      if (error?.status === 400) throw error;
      const stale = getCached(path, true);
      if (stale) return { ...stale, cached: true, stale: true };

      try {
        const fallback = await getAnimeDirectory({
          status: 'airing',
          orderBy: 'members',
          sort: 'desc',
          page,
          limit,
        });
        if (!fallback.items.length) {
          const fallbackPath = buildRequestPath('anime', {
            page,
            limit,
            status: 'airing',
            ...normalizeSort({ orderBy: 'members', sort: 'desc' }),
          });
          const tenrai = await requestTenrai(fallbackPath);
          fallback.items = deduplicateAnimeItems(mapItems(tenrai));
          fallback.pagination = tenrai.pagination || {};
          fallback.source = 'tenrai';
          fallback.stale = Boolean(tenrai.stale);
          fallback.cached = Boolean(tenrai.cached);
        }
        if (!fallback.items.length) throw new Error('Tenrai returned no usable anime.');
        return {
          ...fallback,
          region,
          estimatedRegionalRanking: false,
          methodology: [
            'Estimated popularity for India could not be calculated; this fallback is a global provider catalogue ordered by members.',
            'Provider fallback is not provider-native Indian regional data.',
          ],
          lastUpdatedAt: '',
          label: region === 'IN' ? 'Airings — provider fallback' : 'Global trending',
        };
      } catch (fallbackError) {
        const unavailable = new Error('Regional ranking and anime provider fallback are temporarily unavailable.');
        unavailable.type = 'ProvidersUnavailable';
        unavailable.cause = new AggregateError([error, fallbackError], unavailable.message);
        throw unavailable;
      }
    }
  })().finally(() => {
    inFlightRequests.delete(path);
  });
  inFlightRequests.set(path, request);
  return request;
}

function directoryPeriodOptions(options = {}) {
  const season = String(options.season || '').toLowerCase();
  const year = String(options.year || '');
  if (VALID_SEASONS.has(season) && /^(?:19|20|21)\d{2}$/.test(year)) return { season, season_year: year };
  if (/^(?:19|20|21)\d{2}$/.test(year)) return { year };
  if (VALID_SEASONS.has(season)) return { season };
  return {};
}

function directoryRefinements(options = {}) {
  const refinements = {};
  const minScore = Number(options.minScore);
  if (Number.isFinite(minScore) && minScore >= 1 && minScore <= 10) refinements.min_score = String(minScore);
  const letter = String(options.letter || '').trim().toLowerCase();
  if (/^[a-z]$/.test(letter)) refinements.letter = letter;
  return refinements;
}

let staticDirectoryPromise = null;

async function loadStaticDirectory() {
  if (!staticDirectoryPromise) {
    staticDirectoryPromise = fetch('/anime.json', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    }).then(async response => {
      if (!response.ok) throw new Error(`Static anime catalogue returned HTTP ${response.status}.`);
      const entries = await response.json();
      if (!Array.isArray(entries)) throw new Error('Static anime catalogue returned invalid JSON.');
      return entries;
    }).catch(error => {
      staticDirectoryPromise = null;
      throw error;
    });
  }
  return staticDirectoryPromise;
}

function normalizeStaticAnime(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const title = String(entry.animeTitle || entry.title || '').trim();
  if (!title) return null;
  const slug = normalizeAnimeSlug(String(entry.animeSlug || title));
  const releaseStatus = normalizeStatus(entry.releaseStatus || entry.status);
  return {
    id: slug,
    malId: null,
    slug,
    source: 'static',
    sourceLabel: 'Published Animoro catalogue',
    title,
    coverImage: entry.posterImageUrl || '/favicon.svg',
    poster: entry.posterImageUrl || '/favicon.svg',
    genres: Array.isArray(entry.genres) ? entry.genres : [],
    themes: [],
    type: String(entry.type || '').toLowerCase(),
    status: releaseStatus,
    releaseYear: entry.releaseYear ? String(entry.releaseYear) : '',
    season: String(entry.season || ''),
    rating: '',
    ratingProvider: '',
    ratingScale: null,
    popularity: '',
    episodes: entry.episodes ?? '',
    studio: entry.studio || '',
    synopsis: entry.shortDescription || entry.fullDescription || '',
    shortDescription: entry.shortDescription || '',
  };
}

async function getStaticDirectory(options = {}) {
  const entries = await loadStaticDirectory();
  let items = entries.map(normalizeStaticAnime).filter(Boolean);
  const query = String(options.query || '').trim().toLowerCase();
  if (query) items = items.filter(anime =>
    [anime.title, ...(anime.alternativeTitles || [])].some(title =>
      String(title || '').toLowerCase().includes(query)));
  const genre = String(options.genre || '').trim().toLowerCase();
  if (genre) items = items.filter(anime =>
    anime.genres.some(value => String(value || '').toLowerCase() === genre));
  const type = String(options.type || '').trim().toLowerCase();
  if (type) items = items.filter(anime => anime.type === type);
  const status = normalizeApiStatus(options.status);
  if (status) {
    const requestedStatus = status === 'complete' ? 'completed' : status;
    items = items.filter(anime => normalizeStatus(anime.status) === requestedStatus);
  }
  const year = String(options.year || '').trim();
  if (year) items = items.filter(anime => anime.releaseYear === year);
  const season = String(options.season || '').trim().toLowerCase();
  if (season) items = items.filter(anime => anime.season.toLowerCase() === season);
  const letter = String(options.letter || '').trim().toLowerCase();
  if (letter) items = items.filter(anime => anime.title.toLowerCase().startsWith(letter));
  const minScore = Number(options.minScore);
  if (Number.isFinite(minScore) && minScore > 0) items = items.filter(anime => Number(anime.rating || 0) >= minScore);

  const sort = normalizeSort(options);
  items.sort((left, right) => {
    if (sort.order_by === 'title') return left.title.localeCompare(right.title) * (sort.sort === 'desc' ? -1 : 1);
    if (sort.order_by === 'start_date') return String(right.releaseYear).localeCompare(String(left.releaseYear)) * (sort.sort === 'desc' ? 1 : -1);
    return left.title.localeCompare(right.title);
  });
  const page = Number(options.page || 1);
  const limit = Number(options.limit || 24);
  const start = (page - 1) * limit;
  return {
    items: deduplicateAnimeItems(items.slice(start, start + limit)),
    pagination: {
      current_page: page,
      last_visible_page: Math.max(1, Math.ceil(items.length / limit)),
      has_next_page: start + limit < items.length,
      items: { total: items.length, count: Math.min(limit, items.length - start) },
    },
    stale: true,
    source: 'published-static-catalogue',
  };
}

export async function getAnimeDirectory(options = {}) {
  if (String(options.orderBy || '').toLowerCase() === 'india') {
    return getRegionalTrending({
      region: 'IN',
      page: options.page || 1,
      limit: options.limit || 24,
    });
  }
  const params = buildRequestPath('anime', {
    page: options.page || 1,
    limit: options.limit || 24,
    q: String(options.query || '').trim(),
    type: options.type || '',
    status: normalizeApiStatus(options.status),
    genres: requestGenre(options),
    ...directoryPeriodOptions(options),
    ...directoryRefinements(options),
    ...normalizeSort(options),
  });
  try {
    const payload = await fetchUnifiedAnime(params);
    return {
      items: deduplicateAnimeItems(mapItems(payload)),
      pagination: payload.pagination || {},
      stale: Boolean(payload.stale),
      source: payload.source || 'providers',
    };
  } catch (error) {
    if (error?.status === 400) throw error;
    try {
      const payload = await requestTenrai(params);
      return {
        items: deduplicateAnimeItems(mapItems(payload)),
        pagination: payload.pagination || {},
        stale: Boolean(payload.stale),
        source: 'tenrai',
      };
    } catch {
      return getStaticDirectory(options);
    }
  }
}

function deduplicateAnimeItems(items) {
  const seen = new Set();
  const uniqueById = (Array.isArray(items) ? items : []).filter(item => {
    const key = item?.malId
      ? `mal:${item.malId}`
      : item?.anilistId
        ? `anilist:${item.anilistId}`
        : item?.slug
          ? `slug:${item.slug}`
          : '';
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const slugCounts = new Map();
  for (const item of uniqueById) {
    const slug = normalizeAnimeSlug(item?.slug || item?.title);
    slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
  }
  return uniqueById.filter(item =>
    slugCounts.get(normalizeAnimeSlug(item?.slug || item?.title)) === 1
  );
}

export async function getTopAnime(limit = 6) {
  const result = await getAnimeDirectory({
    page: 1,
    limit,
    orderBy: 'score',
    sort: 'desc',
  });
  return result;
}

function hasUpcomingFilters(options) {
  return Boolean(
    options.query || options.year || options.season || options.type ||
    options.genre || options.genres
  );
}

function upcomingQueryOptions(options = {}) {
  const season = String(options.season || '').toLowerCase();
  const year = String(options.year || '');
  const params = {
    page: options.page || 1,
    limit: options.limit || 24,
    q: options.query || '',
    status: 'upcoming',
    type: options.type || '',
    genres: requestGenre(options),
    ...normalizeSort(options),
  };
  if (VALID_SEASONS.has(season) && /^\d{4}$/.test(year)) {
    params.season = season;
    params.season_year = year;
  } else if (/^\d{4}$/.test(year)) {
    params.year = year;
  } else if (VALID_SEASONS.has(season)) {
    params.season = season;
  }
  return params;
}

async function searchUpcomingAnime(options = {}) {
  const path = buildRequestPath('anime', upcomingQueryOptions(options));
  try {
    const payload = await fetchUnifiedAnime(path);
    return {
      items: deduplicateAnimeItems(mapItems(payload, 'upcoming')),
      pagination: payload.pagination || {},
      stale: Boolean(payload.stale),
      source: payload.source || 'providers',
    };
  } catch (error) {
    if (error?.status === 400) throw error;
    const payload = await requestTenrai(path);
    return {
      items: deduplicateAnimeItems(mapItems(payload, 'upcoming')),
      pagination: payload.pagination || {},
      stale: Boolean(payload.stale),
      source: 'tenrai',
    };
  }
}

export async function getUpcomingAnime(options = {}) {
  if (hasUpcomingFilters(options)) return searchUpcomingAnime(options);

  const path = buildRequestPath('upcoming', {
    page: options.page || 1,
    limit: options.limit || 24,
    filter: options.type || '',
    genres: requestGenre(options),
  });
  try {
    const payload = await fetchUnifiedAnime(path);
    return {
      items: deduplicateAnimeItems(mapItems(payload, 'upcoming')),
      pagination: payload.pagination || {},
      stale: Boolean(payload.stale),
      source: payload.source || 'providers',
    };
  } catch (error) {
    if (error?.status === 400) throw error;
    const payload = await requestTenrai(path);
    const items = mapItems(payload, 'upcoming');
    if (items.length) {
      return {
        items: deduplicateAnimeItems(items),
        pagination: payload.pagination || {},
        stale: Boolean(payload.stale),
        source: 'seasons-upcoming',
      };
    }
    const fallbackPayload = await requestTenrai(buildRequestPath('anime', upcomingQueryOptions(options)));
    return {
      items: deduplicateAnimeItems(mapItems(fallbackPayload, 'upcoming')),
      pagination: fallbackPayload.pagination || {},
      stale: Boolean(fallbackPayload.stale),
      source: 'anime-status-upcoming',
      fallbackUsed: true,
    };
  }
}

export async function getCurrentSeasonAnime(options = {}) {
  const path = buildRequestPath('now', {
    page: options.page || 1,
    limit: options.limit || 24,
    filter: options.type || '',
    genres: requestGenre(options),
    ...normalizeSort(options),
  });
  try {
    const payload = await fetchUnifiedAnime(path);
    return {
      items: deduplicateAnimeItems(mapItems(payload)),
      pagination: payload.pagination || {},
      stale: Boolean(payload.stale),
      source: payload.source || 'providers',
    };
  } catch (error) {
    if (error?.status === 400) throw error;
    const payload = await requestTenrai(path);
    return {
      items: deduplicateAnimeItems(mapItems(payload)),
      pagination: payload.pagination || {},
      stale: Boolean(payload.stale),
      source: 'tenrai',
    };
  }
}

export async function getSeasonalAnime(options = {}) {
  const year = String(options.year || '');
  const season = String(options.season || '').toLowerCase();
  if (!/^(?:19|20|21)\d{2}$/.test(year) || !VALID_SEASONS.has(season)) {
    throw new TypeError('A valid season year and season are required.');
  }
  const path = buildRequestPath('season', {
    year,
    season,
    page: options.page || 1,
    limit: options.limit || 24,
    filter: options.type || '',
    genres: requestGenre(options),
    ...normalizeSort(options),
  });
  try {
    const payload = await fetchUnifiedAnime(path);
    return {
      items: deduplicateAnimeItems(mapItems(payload)),
      pagination: payload.pagination || {},
      stale: Boolean(payload.stale),
      source: payload.source || 'providers',
    };
  } catch (error) {
    if (error?.status === 400) throw error;
    const payload = await requestTenrai(path);
    return {
      items: deduplicateAnimeItems(mapItems(payload)),
      pagination: payload.pagination || {},
      stale: Boolean(payload.stale),
      source: 'tenrai',
    };
  }
}

export async function getAnimeDetails(malId) {
  const id = Number.parseInt(String(malId), 10);
  if (!Number.isInteger(id) || id < 1) throw new Error('Invalid anime ID.');
  const unifiedPath = `resource=detail&id=${encodeURIComponent(id)}`;
  try {
    const response = await fetch(`/api/jikan?provider=unified&${unifiedPath}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Unified anime detail request failed (${response.status}).`);
    const payload = await response.json();
    const item = payload?.data;
    if (!item || typeof item !== 'object') throw new Error('Unified anime detail returned invalid data.');
    const anime = normalizeUnifiedAnime(item);
    if (!anime.malId || anime.malId !== id) {
      anime.malId = id;
      anime.slug = typeof anime.slug === 'string' && anime.slug
        ? anime.slug
        : normalizeAnimeSlug(anime.title);
    }
    return { anime, stale: Boolean(payload.stale) };
  } catch (error) {
    const path = buildRequestPath('detail', { id });
    const payload = await requestTenrai(path, DETAIL_CACHE_MS);
    return { anime: normalizeAnime(payload.data), stale: Boolean(payload.stale) };
  }
}

export async function getAnimeEpisodes(malId, page = 1) {
  const id = Number.parseInt(String(malId), 10);
  if (!Number.isInteger(id) || id < 1) throw new Error('Invalid anime ID.');
  const payload = await requestTenrai(buildRequestPath('episodes', { id, page }));
  return { items: payload.data, pagination: payload.pagination || {}, stale: Boolean(payload.stale) };
}

export async function getAnimeSchedules(options = {}) {
  const path = buildRequestPath('schedules', {
    page: options.page || 1,
    limit: options.limit || 100,
    filter: options.filter || '',
    type: options.type || '',
    genres: requestGenre(options),
  });
  const payload = await requestTenrai(path, SCHEDULE_CACHE_MS);
  return {
    items: mapItems(payload, 'schedule'),
    pagination: payload.pagination || {},
    stale: Boolean(payload.stale),
  };
}

export async function getAllAnimeSchedules({ limit = 100, maxPages = 10 } = {}) {
  const items = [];
  let stale = false;
  for (let page = 1; page <= maxPages; page += 1) {
    const result = await getAnimeSchedules({ page, limit });
    items.push(...result.items);
    stale ||= result.stale;
    if (!result.pagination?.has_next_page || result.items.length === 0) break;
  }
  return { items, stale };
}

async function requestDetailCollection(resource, malId) {
  const id = Number.parseInt(String(malId), 10);
  if (!Number.isInteger(id) || id < 1) throw new Error('Invalid anime ID.');
  const payload = await requestTenrai(buildRequestPath(resource, { id }), DETAIL_CACHE_MS);
  return { items: Array.isArray(payload.data) ? payload.data : [], stale: Boolean(payload.stale) };
}

/** Characters with voice actors (Jikan-compatible /anime/{id}/characters). */
export function getAnimeCharacters(malId) {
  return requestDetailCollection('characters', malId);
}

/** Production staff (Jikan-compatible /anime/{id}/staff). */
export function getAnimeStaff(malId) {
  return requestDetailCollection('staff', malId);
}

/** Community recommendations (Jikan-compatible /anime/{id}/recommendations). */
export function getAnimeRecommendations(malId) {
  return requestDetailCollection('recommendations', malId);
}
