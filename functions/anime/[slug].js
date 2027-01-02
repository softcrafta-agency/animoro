import { getAnimeCanonicalUrl, getAnimePath, getAnimeSlug, isValidAnimeDetailSlug, isValidAnimeSlug, normalizeAnimeSlug } from '../../js/anime-url.js';
import { mergeManualAnimeDetail } from '../../js/anime-detail-core.js';
import { normalizeAnime } from '../../js/anime-api.js';
import { createAnimeStructuredData } from '../../js/anime-structured-data.js';
import { createAniListProvider } from '../../api/_lib/anime-providers/anilist.js';
import { createJikanProvider } from '../../api/_lib/anime-providers/jikan.js';
import { createAnimeService, ANIME_CACHE_TTL } from '../../api/_lib/anime-providers/anime-service.js';
import { AnimeCache } from '../../api/_lib/anime-providers/anime-cache.js';
import { getTenraiRequestUrl, isValidTenraiPayload } from '../../api/_lib/tenrai.js';
import { queryFirestoreDocuments } from '../_lib/firestore-rest.js';
import {
  escapeHtml,
  getSafeImageUrl,
  hideElement,
  replaceElementContents,
  setMeta,
  setSeoMetadata,
  setStructuredData,
} from '../_lib/html-render.js';

const DETAIL_FIELDS = [
  'id', 'malId', 'anilistId', 'slug', 'title', 'titleEnglish', 'titleRomaji', 'titleNative',
  'englishTitle', 'japaneseTitle', 'alternativeTitles', 'coverImage', 'poster', 'bannerImage',
  'synopsis', 'description', 'shortDescription', 'genres', 'themes', 'type', 'status',
  'releaseStatus', 'releaseDate', 'releaseDatePrecision', 'releaseDateSource', 'releaseYear',
  'season', 'rating', 'ratingProvider', 'ratingScale', 'scoredBy', 'popularity', 'episodes',
  'studio', 'producers', 'source', 'sourceLabel', 'sourceMaterial', 'ageRating', 'trailerUrl', 'malUrl', 'broadcast',
  'airing', 'nextEpisode', 'duration', 'airedLabel', 'relations', 'streaming',
];
const FIRESTORE_TIMEOUT_MS = 8000;
const TENRAI_TIMEOUT_MS = 10000;
const CACHE_CONTROL = 'public, max-age=0, s-maxage=60, must-revalidate';
const DEFAULT_SOCIAL_IMAGE = 'https://www.animoro.in/animoro-logo-social.png';

function response(status, body, headers = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...headers,
    },
  });
}

function errorDocument(status) {
  const title = status === 404 ? 'Anime Not Found' : 'Anime Temporarily Unavailable';
  const message = status === 404
    ? 'The anime you requested could not be found.'
    : 'Please try again shortly.';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title} | Animoro</title><link rel="stylesheet" href="/css/animoro.css"></head><body><main class="container empty-state" style="margin:10vh auto;max-width:680px"><h1 class="empty-state-title">${title}</h1><p class="empty-state-desc">${message}</p><a class="btn btn-primary" href="/anime-list">Browse anime</a></main></body></html>`;
}

function addAnimeDetailData(html, anime) {
  const data = Object.fromEntries(DETAIL_FIELDS
    .filter(field => anime[field] !== undefined)
    .map(field => [field, anime[field]]));
  const script = `<script id="animeDetailData" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${script}\n</body>`) : `${html}${script}`;
}

function renderFacts(facts) {
  return facts.filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
    .join('');
}

function renderAnimeDetail(anime) {
  const title = anime.title || 'Anime';
  const coverImage = getSafeImageUrl(anime.coverImage);
  const image = coverImage
    ? `<img class="anime-detail-cover" src="${escapeHtml(coverImage)}" alt="${escapeHtml(title)} poster" width="600" height="900" />`
    : '';
  const scoreSource = anime.source === 'manual' ? 'Animoro editorial' : anime.sourceLabel || 'External catalogue';
  const facts = renderFacts([
    ['Type', anime.type],
    ['Status', anime.status],
    ['Season', anime.season],
    ['Release year', anime.releaseYear],
    ['Episodes', anime.episodes],
    ['Score', anime.rating ? `${anime.rating} / 10 (${scoreSource}${anime.scoredBy ? `; ${Number(anime.scoredBy).toLocaleString()} ratings` : ''})` : ''],
    ['Studio', anime.studio],
    ['Producers', anime.producers],
    ['Source material', anime.sourceMaterial || anime.source],
    ['Age rating', anime.ageRating],
  ]);
  return `${image}<div class="anime-detail-information"><h2>${escapeHtml(title)}</h2>${anime.synopsis ? `<section class="anime-detail-copy"><h3>Synopsis</h3><p>${escapeHtml(anime.synopsis)}</p></section>` : ''}${facts ? `<dl class="anime-facts">${facts}</dl>` : ''}</div>`;
}

function isPublishedAnime(record) {
  return record?.visibility === 'published' &&
    record.deleted !== true &&
    record.isDeleted !== true &&
    record.deletedAt == null &&
    record.isPrivate !== true &&
    record.private !== true &&
    record.isPublic !== false &&
    record.public !== false &&
    !['draft', 'private', 'deleted', 'archived'].includes(record.status);
}

function createAnimeProviderService(fetchImpl, logger) {
  return createAnimeService({
    anilist: createAniListProvider({ fetchImpl }),
    jikan: createJikanProvider({ fetchImpl }),
    cache: new AnimeCache(),
    ttl: ANIME_CACHE_TTL,
    logger,
  });
}

function publishedAnimeQuery() {
  return {
    where: {
      fieldFilter: {
        field: { fieldPath: 'visibility' },
        op: 'EQUAL',
        value: { stringValue: 'published' },
      },
    },
  };
}

async function loadPublishedAnimeRecords({ fetchImpl, signal }) {
  const records = await queryFirestoreDocuments('anime', publishedAnimeQuery(), { fetchImpl, signal });
  return records
    .map(record => ({ ...record, source: 'manual', sourceLabel: 'Animoro editorial' }))
    .filter(isPublishedAnime);
}

async function loadTenraiAnime(slug, { fetchImpl }) {
  const isLegacySlug = /--([1-9]\d*)$/i.test(slug);
  const params = isLegacySlug
    ? { resource: 'detail', id: slug.match(/--([1-9]\d*)$/i)[1] }
    : { resource: 'anime', q: slug, page: 1, limit: 50 };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TENRAI_TIMEOUT_MS);
  try {
    const response = await fetchImpl(getTenraiRequestUrl(params), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      const error = new Error(`Anime provider request failed (${response.status}).`);
      error.status = response.status >= 500 || response.status === 429 ? 503 : response.status;
      throw error;
    }
    const payload = await response.json();
    if (!isValidTenraiPayload(payload, isLegacySlug ? 'detail' : 'anime')) {
      throw new TypeError('Anime provider returned an invalid response.');
    }
    const candidates = isLegacySlug ? [payload.data] : payload.data;
    const matches = candidates
      .map(item => normalizeAnime(item))
      .filter(item => item && getAnimeSlug(item) === normalizeAnimeSlug(slug));
    const identities = new Map(matches.map(item => [`mal:${item.malId}`, item]));
    if (identities.size > 1) return null;
    return identities.values().next().value || null;
  } finally {
    clearTimeout(timeout);
  }
}

async function loadAnimeBySlug(slug, { fetchImpl, records, service }) {
  const legacyMatch = /--([1-9]\d*)$/i.exec(slug);
  const canonicalSlug = normalizeAnimeSlug(slug);
  if (!isValidAnimeSlug(canonicalSlug)) return null;

  const manualMatches = records.filter(record =>
    legacyMatch
      ? Number(record.malId) === Number(legacyMatch[1]) || record.slug === slug
      : typeof record.slug === 'string' && getAnimeSlug(record) === canonicalSlug
  );
  if (manualMatches.length > 1) return null;
  const manual = manualMatches[0] || null;
  if (!legacyMatch && manual) return manual;

  let providerError = null;
  try {
    if (legacyMatch) {
      const result = await service.details(null, Number(legacyMatch[1]));
      const anime = result?.item;
      if (anime?.malId && Number(anime.malId) !== Number(legacyMatch[1])) return null;
      if (anime) return mergeManualAnimeDetail(anime, manual);
    } else {
      const result = await service.search({
        query: canonicalSlug,
        limit: 50,
        preserveSlugCollisions: true,
      });
      const matches = (result?.items || []).filter(item => getAnimeSlug(item) === canonicalSlug);
      const identities = new Map(matches.map(item => [
        item.malId ? `mal:${item.malId}` : `anilist:${item.anilistId}`,
        item,
      ]));
      if (identities.size > 1) return null;
      const match = identities.values().next().value;
      if (match) {
        const detailed = await service.details(match.anilistId, match.malId);
        const anime = detailed?.item || match;
        if (getAnimeSlug(anime) === canonicalSlug) return mergeManualAnimeDetail(anime, manual);
      }
    }
  } catch (error) {
    providerError = error;
  }

  try {
    const fallback = await loadTenraiAnime(slug, { fetchImpl });
    return fallback ? mergeManualAnimeDetail(fallback, manual) : null;
  } catch (error) {
    if (error?.status === 404) return null;
    if (providerError?.type === 'ProvidersUnavailable' || error?.status === 503) {
      const unavailable = new Error('Anime detail providers are temporarily unavailable.');
      unavailable.status = 503;
      throw unavailable;
    }
    throw error;
  }
}

function logFailure(logger, error, stage) {
  logger.error?.('Cloudflare anime request failed.', {
    stage,
    errorName: error?.name || 'Error',
    errorCode: typeof error?.code === 'string' || typeof error?.code === 'number'
      ? error.code
      : undefined,
  });
}

export function createAnimePagesHandler({ fetchImpl = fetch, logger = console } = {}) {
  const service = createAnimeProviderService(fetchImpl, logger);
  return async function animePagesHandler(context) {
    const { request, params, env } = context;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return response(405, errorDocument(404), { Allow: 'GET, HEAD' });
    }
    const slug = params?.slug;
    if (!isValidAnimeDetailSlug(slug)) {
      return response(404, request.method === 'HEAD' ? '' : errorDocument(404), { 'Cache-Control': 'no-store' });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FIRESTORE_TIMEOUT_MS);
    try {
      const records = await loadPublishedAnimeRecords({ fetchImpl, signal: controller.signal });
      const anime = await loadAnimeBySlug(slug, { fetchImpl, records, service });
      if (!anime) {
        return response(404, request.method === 'HEAD' ? '' : errorDocument(404), { 'Cache-Control': 'no-store' });
      }
      const canonicalPath = getAnimePath(anime);
      if (new URL(request.url).pathname !== canonicalPath) {
        return response(301, '', {
          Location: canonicalPath,
          'Cache-Control': 'public, max-age=86400',
        });
      }
      if (typeof env?.ASSETS?.fetch !== 'function') {
        throw new Error('Cloudflare Pages ASSETS binding is unavailable.');
      }
      const templateResponse = await env.ASSETS.fetch(new URL('/anime', request.url));
      if (!templateResponse.ok) {
        throw new Error(`The anime template asset request failed (${templateResponse.status}).`);
      }
      let html = await templateResponse.text();
      if (!html) throw new TypeError('Anime template is empty.');

      const title = anime.title || 'Anime';
      const description = String(anime.synopsis || `Discover ${title} on Animoro.`).slice(0, 180);
      const canonical = getAnimeCanonicalUrl({ ...anime, slug: normalizeAnimeSlug(anime.slug || slug) });
      html = setSeoMetadata(html, {
        title: `${title}${anime.releaseYear ? ` (${anime.releaseYear})` : ''} | Animoro`,
        description,
        canonical,
      });
      const coverImage = getSafeImageUrl(anime.coverImage);
      const image = coverImage || DEFAULT_SOCIAL_IMAGE;
      html = setMeta(html, 'property', 'og:type', 'website');
      html = setMeta(html, 'property', 'og:image', image);
      html = setMeta(html, 'property', 'og:image:alt', coverImage ? `${title} poster` : 'Animoro logo');
      html = setMeta(html, 'name', 'twitter:image', image);
      html = setMeta(html, 'name', 'twitter:image:alt', coverImage ? `${title} poster` : 'Animoro logo');
      html = replaceElementContents(html, 'animePageTitle', escapeHtml(title));
      html = replaceElementContents(html, 'animePageDescription', escapeHtml(description));
      html = replaceElementContents(html, 'animeDetail', renderAnimeDetail(anime), { reveal: true });
      for (const id of [
        'animeDirectoryControls', 'popularAnimeSection', 'animeDirectorySection',
        'animePagination', 'animeListGuide', 'animeListFaq',
      ]) {
        html = hideElement(html, id);
      }
      html = html.replace(/\s*<script id="(?:animeListJsonLd|animeFaqJsonLd)" type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');
      html = setStructuredData(html, 'animeDetailJsonLd', createAnimeStructuredData({ ...anime, slug: anime.slug || slug }));
      html = addAnimeDetailData(html, anime);
      return response(200, request.method === 'HEAD' ? '' : html, { 'Cache-Control': CACHE_CONTROL });
    } catch (error) {
      logFailure(logger, error, 'render_anime');
      return response(503, request.method === 'HEAD' ? '' : errorDocument(503), { 'Cache-Control': 'no-store' });
    } finally {
      clearTimeout(timeout);
    }
  };
}

const animePagesHandler = createAnimePagesHandler();

export function onRequest(context) {
  return animePagesHandler(context);
}
