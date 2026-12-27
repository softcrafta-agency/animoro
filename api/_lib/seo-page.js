import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getAdminServices } from './firebase-admin.js';
import { renderArticleList } from './article-list-html.js';
import { getCategoryMetadata } from '../../js/category-seo.js';
import { isValidArticleSlug } from '../../js/article-url.js';
import { getArticleCategories } from '../../js/article-editor-fields.js';
import {
  getAnimeCanonicalUrl,
  getAnimePath,
  getAnimeSlug,
  isValidAnimeDetailSlug,
  isValidAnimeSlug,
  normalizeAnimeSlug,
} from '../../js/anime-url.js';
import { getUpcomingAnimeCanonicalUrl } from '../../js/upcoming-url.js';
import { formatAuthorDisplayName, isValidAuthorSlug } from '../../js/author-data.js';
import { normalizeAnime } from '../../js/anime-api.js';
import { getTenraiRequestUrl, isValidTenraiPayload } from './tenrai.js';
import { createAnimeStructuredData } from '../../js/anime-structured-data.js';
import { getGenre, getGenreSeo, getGenrePath, getRelatedGenres } from '../../js/genre-data.js';
import { getManhwaDetailsBySlug, getManhwaPath, getManhwaSlug } from '../../js/manhwa-service.js';
import { createManhwaDetailStructuredData } from '../../js/manhwa-seo.js';
import { renderManhwaCardHtml, renderManhwaDetailsHtml } from '../../js/manhwa-detail-html.js';
import { createAniListProvider } from './anime-providers/anilist.js';
import { createJikanProvider } from './anime-providers/jikan.js';
import { createAnimeService, ANIME_CACHE_TTL } from './anime-providers/anime-service.js';
import { AnimeCache } from './anime-providers/anime-cache.js';
import { normalizeAniListAnime, normalizeJikanAnime } from './anime-providers/normalize-anime.js';
import { mergeManualAnimeDetail } from '../../js/anime-detail-core.js';
import {
  COLLECTION_INDEX_MIN_ITEMS,
  COLLECTION_PAGE_SIZE,
  filterAndSortCollectionItems,
  getAnimeCollection,
  paginateCollectionItems,
  rankAnimeCollection,
} from '../../js/anime-collections.js';
import { createAnimeCollectionService } from './anime-collection-service.js';
import { renderAnimeCollectionContent, renderAnimeCollectionDirectory } from './anime-collection-html.js';

const TEMPLATES = {
  anime: resolve(process.cwd(), 'dist', 'anime.html'),
  collection: resolve(process.cwd(), 'dist', 'anime.html'),
  upcoming: resolve(process.cwd(), 'dist', 'upcoming-anime.html'),
  category: resolve(process.cwd(), 'dist', 'category-template.html'),
  author: resolve(process.cwd(), 'dist', 'author.html'),
  genre: resolve(process.cwd(), 'dist', 'genre.html'),
  manhwa: resolve(process.cwd(), 'dist', 'manhwa.html'),
};
const ANIME_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*--([1-9]\d*)$/i;
const ANIME_DETAIL_FIELDS = [
  'id', 'malId', 'anilistId', 'slug', 'title', 'titleEnglish', 'titleRomaji', 'titleNative',
  'englishTitle', 'japaneseTitle', 'alternativeTitles', 'coverImage', 'poster', 'bannerImage',
  'synopsis', 'description', 'shortDescription', 'genres', 'themes', 'type', 'status',
  'releaseStatus', 'releaseDate', 'releaseDatePrecision', 'releaseDateSource', 'releaseYear',
  'season', 'rating', 'ratingProvider', 'ratingScale', 'scoredBy', 'popularity', 'episodes',
  'studio', 'producers', 'sourceMaterial', 'ageRating', 'trailerUrl', 'malUrl', 'broadcast',
  'airing', 'nextEpisode', 'duration', 'airedLabel', 'relations', 'streaming',
];
const TENRAI_TIMEOUT_MS = 10000;
const CATEGORY_PAGE_SIZE = 9;
const MAX_CATEGORY_PAGE = 100;
const DEFAULT_SOCIAL_IMAGE = 'https://www.animoro.in/animoro-logo-social.png';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getQueryValue(request, name) {
  const direct = request.query?.[name];
  if (typeof direct === 'string') return direct;
  return new URL(request.url || '/', 'https://www.animoro.in').searchParams.get(name) || '';
}

function sendHtml(response, statusCode, html, cacheControl = 'no-store') {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', cacheControl);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.statusCode = statusCode;
  return response.end(html);
}

function redirectAnime(response, path) {
  response.setHeader('Location', path);
  response.setHeader('Cache-Control', 'public, max-age=86400');
  response.statusCode = 301;
  return response.end('');
}

function errorDocument(statusCode) {
  const title = statusCode === 404 ? 'Page Not Found' : 'Page Temporarily Unavailable';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title} | Animoro</title></head><body><main><h1>${title}</h1><a href="/">Return to Animoro</a></main></body></html>`;
}

function setMeta(html, attribute, name, content) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(`<meta\\s+([^>]*\\b${attribute}\\s*=\\s*(["'])${escapedName}\\2[^>]*)>`, 'i');
  const match = html.match(expression);
  if (!match) {
    const tag = `<meta ${attribute}="${escapeHtml(name)}" content="${escapeHtml(content)}" />`;
    return html.replace(/<\/head>/i, `${tag}\n</head>`);
  }
  return html.replace(expression, (_tag, attributes) => {
    if (/\bcontent\s*=/i.test(attributes)) {
      return `<meta ${attributes.replace(/\bcontent\s*=\s*(["']).*?\1/i, `content="${escapeHtml(content)}"`)}>`;
    }
    return `<meta ${attributes} content="${escapeHtml(content)}">`;
  });
}

function getSeoImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch (error) {
    if (error instanceof TypeError) return '';
    throw error;
  }
}

function addStructuredData(html, id, value) {
  const json = JSON.stringify(value).replace(/</g, '\\u003c');
  const script = `<script id="${id}" type="application/ld+json">${json}</script>`;
  return html.replace(/<\/head>/i, `${script}\n</head>`);
}

function addAnimeDetailData(html, anime) {
  const data = Object.fromEntries(ANIME_DETAIL_FIELDS
    .filter(field => anime[field] !== undefined)
    .map(field => [field, anime[field]]));
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const script = `<script id="animeDetailData" type="application/json">${json}</script>`;
  return /<\/body>/i.test(html)
    ? html.replace(/<\/body>/i, `${script}\n</body>`)
    : `${html}${script}`;
}

function createCategoryBreadcrumbSchema(category, canonical) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.animoro.in/' },
      { '@type': 'ListItem', position: 2, name: 'Articles', item: 'https://www.animoro.in/blogs.html' },
      { '@type': 'ListItem', position: 3, name: category, item: canonical },
    ],
  };
}

function setSeoMetadata(template, { title, description, canonical }) {
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  html = setMeta(html, 'name', 'description', description);
  html = setMeta(html, 'property', 'og:title', title);
  html = setMeta(html, 'property', 'og:description', description);
  html = setMeta(html, 'property', 'og:url', canonical);
  html = setMeta(html, 'name', 'twitter:url', canonical);
  html = setMeta(html, 'name', 'twitter:card', 'summary_large_image');
  html = setMeta(html, 'name', 'twitter:title', title);
  html = setMeta(html, 'name', 'twitter:description', description);
  html = html.replace(/<link\s+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" href="${escapeHtml(canonical)}" />`);
  return html;
}

function replaceElementContents(html, id, content, { reveal = false } = {}) {
  const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openingExpression = new RegExp(`<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bid="${escapedId}")[^>]*>`, 'i');
  const opening = openingExpression.exec(html);
  if (!opening) return html;

  const tagName = opening[1];
  const openingTag = reveal
    ? opening[0].replace(/\s+hidden(?:=(["']).*?\1)?/i, '')
    : opening[0];
  const contentStart = opening.index + opening[0].length;
  const tagExpression = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
  tagExpression.lastIndex = contentStart;
  let depth = 1;
  let match;
  while ((match = tagExpression.exec(html))) {
    if (match[0].startsWith('</')) {
      depth -= 1;
    } else if (!/\/>$/.test(match[0])) {
      depth += 1;
    }
    if (depth === 0) {
      return `${html.slice(0, opening.index)}${openingTag}${content}${html.slice(match.index)}`;
    }
  }
  return html;
}

function hideElement(html, id) {
  return html.replace(new RegExp(`(<[^>]*\\bid="${id}"[^>]*)(>)`, 'i'), (element, opening, close) =>
    /\shidden(?:\s|=|$)/i.test(opening) ? element : `${opening} hidden${close}`
  );
}

function renderFacts(facts) {
  const entries = facts.filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([label, value]) => `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`)
    .join('');
  return entries ? `<dl class="anime-facts">${entries}</dl>` : '';
}

function renderAnimeDetails(anime) {
  const title = anime.title || 'Anime';
  const description = anime.synopsis || `Details for ${title} on Animoro.`;
  const cover = typeof anime.coverImage === 'string' && /^https?:\/\//i.test(anime.coverImage)
    ? `<img class="anime-detail-cover" src="${escapeHtml(anime.coverImage)}" alt="${escapeHtml(title)} poster" width="600" height="900" />`
    : '';
  const scoreSource = anime.source === 'manual'
    ? 'Animoro editorial'
    : anime.sourceLabel || 'External catalogue';
  return {
    title: `${title}${anime.releaseYear ? ` (${anime.releaseYear})` : ''} | Animoro`,
    description: description.slice(0, 180),
    content: `${cover}<div class="anime-detail-information"><h2>${escapeHtml(title)}</h2>${anime.synopsis ? `<section class="anime-detail-copy"><h3>Synopsis</h3><p>${escapeHtml(anime.synopsis)}</p></section>` : ''}${renderFacts([
      ['Type', anime.type], ['Status', anime.status], ['Season', anime.season], ['Release year', anime.releaseYear],
      ['Episodes', anime.episodes], ['Score', anime.rating ? `${anime.rating} / 10 (${escapeHtml(scoreSource)}${anime.scoredBy ? `; ${anime.scoredBy.toLocaleString()} ratings` : ''})` : ''],
      ['Studio', anime.studio], ['Producers', anime.producers], ['Source material', anime.sourceMaterial || anime.source], ['Age rating', anime.ageRating],
    ])}</div>`,
  };
}

function renderUpcomingDetails(anime) {
  const title = anime.title || 'Upcoming Anime';
  const description = anime.shortDescription || `Release information for ${title}.`;
  return {
    title: `${title} — Release Information | Animoro`,
    description: description.slice(0, 180),
    content: `<div class="anime-detail-information"><p class="card-meta">${escapeHtml(anime.releaseStatus || 'Release information')}</p><h1 class="section-title">${escapeHtml(title)}</h1>${anime.japaneseTitle ? `<p class="card-excerpt">${escapeHtml(anime.japaneseTitle)}</p>` : ''}${renderFacts([
      ['Release date', anime.releaseDate], ['Release season', [anime.season, anime.releaseYear].filter(Boolean).join(' ')],
      ['Type', anime.type], ['Genres', Array.isArray(anime.genres) ? anime.genres.join(', ') : anime.genres],
      ['Last verified', anime.lastVerified],
    ])}<p>${escapeHtml(anime.description || description)}</p></div>`,
  };
}

function createProviderService(fetchImpl) {
  return createAnimeService({
    anilist: createAniListProvider({ fetchImpl }),
    jikan: createJikanProvider({ fetchImpl }),
    cache: new AnimeCache(),
    ttl: ANIME_CACHE_TTL,
  });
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

async function loadPublishedAnimeRecords(firestore) {
  if (!firestore) return [];
  const snapshot = await firestore.collection('anime')
    .where('visibility', '==', 'published')
    .get();
  return snapshot.docs
    .map(document => ({ ...document.data(), id: document.id, source: 'manual', sourceLabel: 'Animoro editorial' }))
    .filter(isPublishedAnime);
}

async function loadAnimeByMalId(malId, { fetchImpl, service }) {
  let providerError = null;
  try {
    const result = await service.details(null, Number(malId));
    const anime = result?.item || null;
    if (anime?.malId && Number(anime.malId) !== Number(malId)) return null;
    if (anime) return anime;
  } catch (error) {
    providerError = error;
  }

  try {
    const url = getTenraiRequestUrl({ resource: 'detail', id: malId });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TENRAI_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (response.status === 404) return null;
      if (!response.ok) {
        const error = new Error(`Anime provider request failed (${response.status}).`);
        error.status = response.status >= 500 || response.status === 429 ? 503 : 502;
        throw error;
      }
      const payload = await response.json();
      if (!isValidTenraiPayload(payload, 'detail')) {
        throw new Error('Anime provider returned an invalid detail response.');
      }
      if (Number(payload.data.mal_id) !== Number(malId)) return null;
      return normalizeAnime(payload.data);
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    if (error.status === 404) return null;
    if (providerError?.type === 'ProvidersUnavailable' || error.status === 503) {
      const unavailable = new Error('Anime detail providers are temporarily unavailable.');
      unavailable.status = 503;
      throw unavailable;
    }
    throw error;
  }
}

async function loadAnimeByCleanSlug(slug, { fetchImpl, service }) {
  let providerError = null;
  try {
    const result = await service.search({
      query: slug,
      limit: 50,
      preserveSlugCollisions: true,
    });
    const matches = (result?.items || []).filter(anime => getAnimeSlug(anime) === slug);
    const identities = new Map(matches.map(anime => [
      anime.malId ? `mal:${anime.malId}` : `anilist:${anime.anilistId}`,
      anime,
    ]));
    if (identities.size > 1) return null;
    const match = identities.values().next().value;
    if (match) {
      const detailed = await service.details(match.anilistId, match.malId);
      const anime = detailed?.item || match;
      return getAnimeSlug(anime) === slug ? anime : null;
    }
  } catch (error) {
    providerError = error;
  }

  try {
    const url = getTenraiRequestUrl({ resource: 'anime', q: slug, page: 1, limit: 50 });
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TENRAI_TIMEOUT_MS),
    });
    if (!response.ok) {
      const error = new Error(`Anime provider request failed (${response.status}).`);
      error.status = response.status >= 500 || response.status === 429 ? 503 : response.status;
      throw error;
    }
    const payload = await response.json();
    if (!isValidTenraiPayload(payload, 'anime')) {
      throw new Error('Anime provider returned an invalid anime search response.');
    }
    const matches = payload.data.map(item => normalizeAnime(item))
      .filter(anime => getAnimeSlug(anime) === slug);
    const identities = new Map(matches.map(anime => [`mal:${anime.malId}`, anime]));
    if (identities.size > 1) return null;
    return identities.values().next().value || null;
  } catch (error) {
    if (error.status === 404) return null;
    if (providerError?.type === 'ProvidersUnavailable' || error.status === 503) {
      const unavailable = new Error('Anime detail providers are temporarily unavailable.');
      unavailable.status = 503;
      throw unavailable;
    }
    throw error;
  }
}

async function loadAnimeBySlug(slug, { firestore, fetchImpl }) {
  const legacyMatch = ANIME_ID_PATTERN.exec(slug);
  const canonicalSlug = legacyMatch ? normalizeAnimeSlug(slug) : slug;
  if (!isValidAnimeSlug(canonicalSlug)) return null;
  const records = await loadPublishedAnimeRecords(firestore);
  const matchingManualRecords = records.filter(record =>
    legacyMatch
      ? Number(record.malId) === Number(legacyMatch[1]) ||
        (!Number(record.malId) && record.slug === slug)
      : typeof record.slug === 'string' && getAnimeSlug(record) === canonicalSlug
  );
  if (matchingManualRecords.length > 1) return null;
  const manual = matchingManualRecords[0] || null;
  const service = createProviderService(fetchImpl);

  if (legacyMatch) {
    let providerAnime;
    try {
      providerAnime = await loadAnimeByMalId(legacyMatch[1], { fetchImpl, service });
    } catch (error) {
      if (!manual) throw error;
    }
    if (providerAnime?.malId && Number(providerAnime.malId) !== Number(legacyMatch[1])) return null;
    if (providerAnime) return mergeManualAnimeDetail(providerAnime, manual);
    return manual ? mergeManualAnimeDetail(null, manual) : null;
  }
  if (manual) return manual;
  return loadAnimeByCleanSlug(canonicalSlug, { fetchImpl, service });
}

async function loadUpcomingBySlug(firestore, slug) {
  const snapshot = await firestore.collection('upcomingAnime')
    .where('status', '==', 'published')
    .where('slug', '==', slug)
    .limit(1)
    .get();
  const document = snapshot.docs.find(item =>
    item.data().status === 'published' && item.data().slug === slug
  );
  return document ? { id: document.id, ...document.data() } : null;
}

async function loadPublishedCategoryPage(firestore, category, page) {
  const start = (page - 1) * CATEGORY_PAGE_SIZE;
  const snapshot = await firestore.collection('posts')
    .where('status', '==', 'published')
    .get();
  const orderedPosts = [];
  for (const document of snapshot.docs) {
    const post = document.data();
    if (post.status !== 'published' ||
        post.deleted === true ||
        post.isDeleted === true ||
        post.deletedAt != null ||
        post.isPrivate === true ||
        post.private === true ||
        post.isPublic === false ||
        post.public === false ||
        !isValidArticleSlug(post.slug) ||
        !getArticleCategories(post).includes(category)) continue;
    orderedPosts.push({ id: document.id, ...post });
  }
  orderedPosts.sort((left, right) =>
    new Date(right.publishedAt?.toDate?.() || right.publishedAt || 0) -
    new Date(left.publishedAt?.toDate?.() || left.publishedAt || 0)
  );
  return {
    posts: orderedPosts.slice(start, start + CATEGORY_PAGE_SIZE),
    hasNext: orderedPosts.length > start + CATEGORY_PAGE_SIZE,
  };
}

function categoryPageUrl(category, page) {
  const suffix = page > 1 ? `&page=${page}` : '';
  return `/category.html?category=${encodeURIComponent(category)}${suffix}`;
}

function renderCategoryPagination(category, page, hasNext) {
  if (page === 1 && !hasNext) return '';
  return `<nav class="anime-pagination" aria-label="Category article pages">
    ${page > 1 ? `<a class="btn-outline" href="${escapeHtml(categoryPageUrl(category, page - 1))}" rel="prev">Previous articles</a>` : ''}
    <span>Page ${page}</span>
    ${hasNext ? `<a class="btn-outline" href="${escapeHtml(categoryPageUrl(category, page + 1))}" rel="next">Next articles</a>` : ''}
  </nav>`;
}

function getRequestedPage(request) {
  const page = getQueryValue(request, 'page');
  if (!page) return 1;
  if (!/^[1-9]\d{0,2}$/.test(page) || Number(page) > MAX_CATEGORY_PAGE) {
    const error = new Error(`The category page must be between 1 and ${MAX_CATEGORY_PAGE}.`);
    error.status = 400;
    throw error;
  }
  return Number(page);
}

function getRequestSearchParams(request) {
  const params = new URL(request.url || '/', 'https://www.animoro.in').searchParams;
  for (const [key, value] of Object.entries(request.query || {})) {
    if (typeof value === 'string' && !params.has(key)) params.set(key, value);
  }
  return params;
}

function getRequestedCollectionPage(request) {
  const page = getQueryValue(request, 'page');
  if (!page) return 1;
  if (!/^[1-9]\d{0,2}$/.test(page) || Number(page) > 100) {
    const error = new Error('The collection page must be between 1 and 100.');
    error.status = 400;
    throw error;
  }
  return Number(page);
}

function getOptionalFirestore(getServices, logger) {
  try {
    return getServices()?.firestore || null;
  } catch (error) {
    logger.warn('Firebase Admin is unavailable; collection caching and Hindi-audio evidence are unavailable.', {
      error: error?.message || String(error),
    });
    return null;
  }
}

async function renderCollectionWithData(template, collection, loaded, request, collectionService, firestore) {
  const ranked = rankAnimeCollection(collection, loaded.items, {
    audioAvailability: loaded.audioAvailability,
  });
  const availableGenres = new Set(ranked.flatMap(anime =>
    Array.isArray(anime.genres) ? anime.genres.map(genre => String(genre).toLowerCase()) : []
  ));
  const requestedGenre = getQueryValue(request, 'genre').trim().toLowerCase();
  const selectedGenre = availableGenres.has(requestedGenre) ? requestedGenre : '';
  const supportedSorts = new Set(['recommended', 'rating', 'popularity', 'members', 'year', 'title']);
  const requestedSort = getQueryValue(request, 'sort').trim().toLowerCase();
  const selectedSort = supportedSorts.has(requestedSort) ? requestedSort : 'recommended';
  const filtered = filterAndSortCollectionItems(ranked, {
    genre: selectedGenre,
    sort: selectedSort,
  });
  const requestedPage = getRequestedCollectionPage(request);
  const page = paginateCollectionItems(filtered, requestedPage, COLLECTION_PAGE_SIZE);
  if (requestedPage > page.totalPages) return null;

  const searchParams = getRequestSearchParams(request);
  const internalQueryKeys = new Set(['type', 'slug']);
  const hasQueryVariant = [...searchParams.keys()].some(key =>
    !internalQueryKeys.has(key) && !/^utm_/i.test(key)
  );
  const indexable = !hasQueryVariant && ranked.length >= COLLECTION_INDEX_MIN_ITEMS;
  if (!hasQueryVariant) {
    await collectionService.updateIndexability(collection, firestore, {
      indexable,
      eligibleCount: ranked.length,
      fetchedAt: loaded.fetchedAt,
    });
  }

  const rendered = renderAnimeCollectionContent({
    collection,
    items: page.items,
    allItems: ranked,
    page: page.page,
    totalItems: page.totalItems,
    totalPages: page.totalPages,
    selectedGenre,
    selectedSort,
    stale: loaded.stale,
  });
  const canonical = rendered.canonical;
  let html = setSeoMetadata(template, rendered);
  html = setMeta(html, 'name', 'robots', indexable ? 'index, follow' : 'noindex, follow');
  html = setMeta(html, 'property', 'og:type', 'website');
  html = setMeta(html, 'property', 'og:image', DEFAULT_SOCIAL_IMAGE);
  html = setMeta(html, 'property', 'og:image:alt', 'Animoro logo');
  html = setMeta(html, 'name', 'twitter:image', DEFAULT_SOCIAL_IMAGE);
  html = setMeta(html, 'name', 'twitter:image:alt', 'Animoro logo');
  html = replaceElementContents(html, 'animeCatalogue', rendered.content);
  html = html.replace(/\s*<script id="(?:animeListJsonLd|animeFaqJsonLd)" type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');
  html = html.replace(/(<body\b[^>]*)(>)/i, `$1 data-anime-collection="${escapeHtml(collection.id)}"$2`);
  html = addStructuredData(html, 'animeCollectionJsonLd', rendered.structuredData);
  return { status: 200, html, canonical };
}

async function renderAnimeCollection(template, slug, request, collectionService, getServices, logger) {
  if (slug === 'collections') return renderAnimeCollectionDirectory(template);
  const collection = getAnimeCollection(slug);
  if (!collection) return null;
  const firestore = getOptionalFirestore(getServices, logger);
  const loaded = await collectionService.load(collection, firestore);
  return renderCollectionWithData(template, collection, loaded, request, collectionService, firestore);
}

export function createSeoPageHandler({
  getServices = getAdminServices,
  loadTemplate = type => readFile(TEMPLATES[type], 'utf8'),
  fetchImpl = fetch,
  getManhwaDetails = getManhwaDetailsBySlug,
  animeCollectionService,
  logger = console,
} = {}) {
  const collectionService = animeCollectionService || createAnimeCollectionService({
    animeService: createAnimeService({
      anilist: createAniListProvider({ fetchImpl }),
      jikan: createJikanProvider({ fetchImpl }),
      cache: new AnimeCache(),
      ttl: ANIME_CACHE_TTL,
    }),
    logger,
  });

  return async function seoPageHandler(request, response) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('Allow', 'GET, HEAD');
      return sendHtml(response, 405, errorDocument(404));
    }

    try {
      const type = getQueryValue(request, 'type');
      const template = await loadTemplate(type);
      if (typeof template !== 'string' || !template) throw new TypeError('SEO page template is empty or invalid.');

      let html;
      if (type === 'category') {
        html = await renderCategoryWithServices(
          template,
          getQueryValue(request, 'category'),
          getRequestedPage(request),
          getServices
        );
        if (!html) return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
      } else if (type === 'author') {
        const slug = getQueryValue(request, 'slug');
        if (!isValidAuthorSlug(slug)) {
          return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
        }
        html = await renderAuthorWithServices(
          template,
          slug,
          getRequestedPage(request),
          getServices
        );
        if (!html) return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
      } else if (type === 'genre') {
        const genre = getGenre(getQueryValue(request, 'slug'));
        if (!genre) return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
        html = renderGenrePage(template, genre);
      } else if (type === 'anime' || type === 'upcoming') {
        const slug = getQueryValue(request, 'slug');
        if (!isValidAnimeDetailSlug(slug)) {
          return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
        }
        const { firestore } = getServices();
        const record = type === 'anime'
          ? await loadAnimeBySlug(slug, { firestore, fetchImpl })
          : await loadUpcomingBySlug(firestore, slug);
        if (!record) return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
        if (type === 'anime') {
          const canonicalPath = getAnimePath(record);
          if (slug !== canonicalPath.slice('/anime/'.length)) {
            return redirectAnime(response, canonicalPath);
          }
        }
        const metadata = type === 'anime' ? renderAnimeDetails(record) : renderUpcomingDetails(record);
        const canonical = type === 'anime'
          ? getAnimeCanonicalUrl(record)
          : getUpcomingAnimeCanonicalUrl(record);
        html = setSeoMetadata(template, { ...metadata, canonical });
        if (type === 'anime') {
          const robots = record.seo?.robots || record.robots || 'index, follow';
          html = setMeta(html, 'name', 'robots', robots);
        }
        const image = getSeoImageUrl(record.coverImage || record.poster);
        const shareImage = image || DEFAULT_SOCIAL_IMAGE;
        const imageAlt = image ? `${record.title || 'Anime'} poster` : 'Animoro logo';
        html = setMeta(html, 'property', 'og:image', shareImage);
        html = setMeta(html, 'property', 'og:image:alt', imageAlt);
        html = setMeta(html, 'name', 'twitter:image', shareImage);
        html = setMeta(html, 'name', 'twitter:image:alt', imageAlt);
        if (type === 'anime') {
          html = replaceElementContents(html, 'animePageTitle', escapeHtml(record.title || 'Anime'));
          html = replaceElementContents(html, 'animePageDescription', escapeHtml(record.synopsis || metadata.description));
          html = replaceElementContents(html, 'animeDetail', metadata.content, { reveal: true });
          for (const id of ['animeDirectoryControls', 'popularAnimeSection', 'animeDirectorySection', 'animePagination', 'animeListGuide', 'animeListFaq']) {
            html = hideElement(html, id);
          }
          // The catalogue's ItemList and FAQ schema describe /anime-list, not this title.
          html = html.replace(/\s*<script id="(?:animeListJsonLd|animeFaqJsonLd)" type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');
          html = addStructuredData(html, 'animeDetailJsonLd', createAnimeStructuredData({ ...record, slug: record.slug || slug }));
          html = addAnimeDetailData(html, record);
        } else {
          html = replaceElementContents(html, 'upcomingDetail', metadata.content);
          html = hideElement(html, 'upcomingPageHeader');
          html = hideElement(html, 'upcomingFilters');
          html = hideElement(html, 'verifiedUpcomingSection');
          const databaseSection = html.match(/<section\b[^>]*>[\s\S]*?id="upcomingDatabaseHeading"[\s\S]*?<\/section>/i)?.[0];
          if (databaseSection) html = html.replace(databaseSection, databaseSection.replace(/^<section\b([^>]*)>/i, '<section$1 hidden>'));
        }
      } else if (type === 'manhwa') {
        const slug = getQueryValue(request, 'slug');
        const result = await getManhwaDetails(slug);
        const item = result?.item;
        if (!item) return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
        const canonicalItem = { ...item, slug: getManhwaSlug(item) };
        const canonicalPath = getManhwaPath(canonicalItem);
        if (slug !== canonicalItem.slug) {
          response.setHeader('Location', canonicalPath);
          return sendHtml(response, 301, '');
        }

        const title = `${item.title} — ${item.contentType} Details | Animoro`;
        const origin = item.countryName ? ` Country of origin: ${item.countryName}.` : '';
        const description = item.synopsis ||
          `Discover ${item.title}, a ${item.contentType.toLowerCase()} recommendation.${origin} Explore its genres, creators, publication status, and official platform.`;
        const canonical = `https://www.animoro.in${canonicalPath}`;
        html = setSeoMetadata(template, { title, description, canonical });
        const image = getSeoImageUrl(item.coverImage);
        const shareImage = image || DEFAULT_SOCIAL_IMAGE;
        html = setMeta(html, 'property', 'og:type', 'website');
        html = setMeta(html, 'property', 'og:image', shareImage);
        html = setMeta(html, 'property', 'og:image:alt', image ? `${title} cover art` : 'Animoro');
        html = setMeta(html, 'name', 'twitter:image', shareImage);
        html = setMeta(html, 'name', 'twitter:image:alt', image ? `${title} cover art` : 'Animoro');
        html = hideElement(html, 'manhwaLanding');
        html = revealElement(html, 'manhwaDetailPage');
        html = replaceElementContents(html, 'manhwaBreadcrumbCurrentDetail', escapeHtml(item.title));
        const detailJson = JSON.stringify(canonicalItem).replace(/</g, '\\u003c');
        const detailMarkup = `${renderManhwaDetailsHtml(canonicalItem)}<script id="manhwaDetailData" type="application/json">${detailJson}</script>`;
        html = replaceElementContents(html, 'manhwaDetailContainer', detailMarkup);
        const recommendationMarkup = result.recommendations.length
          ? result.recommendations.slice(0, 8).map(renderManhwaCardHtml).join('')
          : '<p class="manhwa-empty-inline">Related-comic recommendations are not available from this metadata provider yet.</p>';
        html = replaceElementContents(html, 'manhwaRecommendations', recommendationMarkup);
        html = revealElement(html, 'manhwaRecommendationsSection');
        html = setStructuredData(html, 'manhwaJsonLd', createManhwaDetailStructuredData(canonicalItem));
      } else if (type === 'collection') {
        const result = await renderAnimeCollection(
          template,
          getQueryValue(request, 'slug'),
          request,
          collectionService,
          getServices,
          logger
        );
        if (!result) return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
        if (result.status === 503) return sendHtml(response, 503, request.method === 'HEAD' ? '' : errorDocument(503));
        html = result.html || result.content;
        if (result.structuredData) {
          const directory = result;
          html = setSeoMetadata(template, directory);
          html = setMeta(html, 'name', 'robots', 'index, follow');
          html = setMeta(html, 'property', 'og:type', 'website');
          html = setMeta(html, 'property', 'og:image', DEFAULT_SOCIAL_IMAGE);
          html = setMeta(html, 'property', 'og:image:alt', 'Animoro logo');
          html = setMeta(html, 'name', 'twitter:image', DEFAULT_SOCIAL_IMAGE);
          html = setMeta(html, 'name', 'twitter:image:alt', 'Animoro logo');
          html = replaceElementContents(html, 'animeCatalogue', directory.content);
          html = html.replace(/\s*<script id="(?:animeListJsonLd|animeFaqJsonLd)" type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');
          html = html.replace(/(<body\b[^>]*)(>)/i, '$1 data-anime-collection="directory"$2');
          html = addStructuredData(html, 'animeCollectionJsonLd', directory.structuredData);
        }
      } else {
        return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
      }

      return sendHtml(
        response,
        200,
        request.method === 'HEAD' ? '' : html,
        'public, max-age=0, s-maxage=60, must-revalidate'
      );
    } catch (error) {
      if (Number(error?.status) === 404 || error?.notFound === true) {
        return sendHtml(response, 404, request.method === 'HEAD' ? '' : errorDocument(404));
      }
      if (Number(error?.status) === 400) {
        return sendHtml(response, 400, request.method === 'HEAD' ? '' : errorDocument(400));
      }
      logger.error('SEO page request failed.', error);
      return sendHtml(response, 503, request.method === 'HEAD' ? '' : errorDocument(503));
    }
  };
}

function revealElement(html, id) {
  return html.replace(new RegExp(`(<[^>]*\\bid="${id}"[^>]*)(>)`, 'i'), (element, opening, close) =>
    `${opening.replace(/\s+hidden(?:=(["']).*?\1)?/i, '')}${close}`
  );
}

function setStructuredData(html, id, value) {
  const json = JSON.stringify(value).replace(/</g, '\\u003c');
  const script = `<script id="${id}" type="application/ld+json">${json}</script>`;
  const expression = new RegExp(`<script\\s+id=["']${id}["']\\s+type=["']application/ld\\+json["']>[\\s\\S]*?<\\/script>`, 'i');
  return expression.test(html) ? html.replace(expression, script) : html.replace(/<\/head>/i, `${script}\n</head>`);
}

/** Server-render a /genre/:slug page: title, meta, canonical, H1, original intro copy and schema. */
export function renderGenrePage(template, genre) {
  const seo = getGenreSeo(genre);
  let html = setSeoMetadata(template, seo);
  html = setMeta(html, 'property', 'og:image', DEFAULT_SOCIAL_IMAGE);
  html = setMeta(html, 'name', 'twitter:image', DEFAULT_SOCIAL_IMAGE);
  html = replaceElementContents(html, 'genreTitle', escapeHtml(seo.heading));
  html = replaceElementContents(html, 'genreCrumb', escapeHtml(genre.name));
  html = replaceElementContents(html, 'genreIntro', `<p>${escapeHtml(genre.intro)}</p>`);
  html = replaceElementContents(html, 'genreGuide', `<p>${escapeHtml(genre.guide)}</p>`);
  html = replaceElementContents(html, 'genreRelated', getRelatedGenres(genre.slug)
    .map(item => `<a class="chip" href="${escapeHtml(getGenrePath(item))}">${escapeHtml(item.name)}</a>`).join(''));
  html = addStructuredData(html, 'genreJsonLd', {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'CollectionPage', '@id': `${seo.canonical}#page`, name: seo.heading, url: seo.canonical, description: seo.description, isPartOf: { '@type': 'WebSite', name: 'Animoro', url: 'https://www.animoro.in/' } },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.animoro.in/' },
        { '@type': 'ListItem', position: 2, name: 'Genres', item: 'https://www.animoro.in/genres' },
        { '@type': 'ListItem', position: 3, name: genre.name, item: seo.canonical },
      ] },
    ],
  });
  return html;
}

async function loadAuthorRecord(firestore, slug) {
  const snapshot = await firestore.collection('authors')
    .where('slug', '==', slug)
    .limit(1)
    .get();
  const document = snapshot.docs.find(item => item.data().slug === slug);
  if (!document) return null;
  const record = document.data();
  if (typeof record.name !== 'string' || !record.name.trim() ||
      typeof record.slug !== 'string' || !isValidAuthorSlug(record.slug)) return null;
  return {
    id: document.id,
    name: record.name.trim(),
    slug: record.slug,
    profileImage: getSeoImageUrl(record.profileImage),
    bio: typeof record.bio === 'string' ? record.bio.trim() : '',
    role: typeof record.role === 'string' ? record.role.trim() : '',
    socialUrl: getSeoImageUrl(record.socialUrl),
  };
}

async function loadAuthorArticles(firestore, author) {
  const fields = [
    ['authorId', author.id],
    ['authorSlug', author.slug],
    ['authorName', author.name],
  ];
  const snapshots = await Promise.all(fields.map(([field, value]) =>
    firestore.collection('posts').where(field, '==', value).get()
  ));
  const postsById = new Map();
  snapshots.flatMap(snapshot => snapshot.docs).forEach(document => {
    const post = document.data();
    if (post.status !== 'published' ||
        post.deleted === true ||
        post.isDeleted === true ||
        post.deletedAt != null ||
        post.isPrivate === true ||
        post.private === true ||
        post.isPublic === false ||
        post.public === false ||
        !isValidArticleSlug(post.slug)) return;
    if (post.authorSlug && post.authorSlug !== author.slug) return;
    postsById.set(document.id, { id: document.id, ...post });
  });
  return [...postsById.values()].sort((left, right) =>
    new Date(right.publishedAt?.toDate?.() || right.publishedAt || 0) -
    new Date(left.publishedAt?.toDate?.() || left.publishedAt || 0)
  );
}

function authorPageUrl(slug, page) {
  return `/author/${encodeURIComponent(slug)}${page > 1 ? `?page=${page}` : ''}`;
}

function renderAuthorPagination(slug, page, totalPages) {
  if (totalPages <= 1) return '';
  return `<nav class="anime-pagination" aria-label="Author article pages">
    ${page > 1 ? `<a class="btn-outline" href="${escapeHtml(authorPageUrl(slug, page - 1))}" rel="prev">Previous articles</a>` : ''}
    <span>Page ${page} of ${totalPages}</span>
    ${page < totalPages ? `<a class="btn-outline" href="${escapeHtml(authorPageUrl(slug, page + 1))}" rel="next">Next articles</a>` : ''}
  </nav>`;
}

async function renderAuthorWithServices(template, slug, page, getServices) {
  const { firestore } = getServices();
  const author = await loadAuthorRecord(firestore, slug);
  if (!author) return null;
  const posts = await loadAuthorArticles(firestore, author);
  const displayName = formatAuthorDisplayName(author.name);
  const pageCount = Math.max(1, Math.ceil(posts.length / CATEGORY_PAGE_SIZE));
  if (page > pageCount) return null;
  const pagePosts = posts.slice((page - 1) * CATEGORY_PAGE_SIZE, page * CATEGORY_PAGE_SIZE);
  const profileUrl = `https://www.animoro.in${authorPageUrl(slug, page)}`;
  const description = (author.bio || `Read anime articles written by ${author.name} on Animoro.`).slice(0, 180);
  const canonical = `https://www.animoro.in${authorPageUrl(slug, page)}`;
  let html = setSeoMetadata(template, {
    title: `${author.name} | Anime Writer & Articles | Animoro`,
    description,
    canonical,
  });
  const socialImage = author.profileImage || DEFAULT_SOCIAL_IMAGE;
  html = setMeta(html, 'property', 'og:type', 'profile');
  html = setMeta(html, 'property', 'og:image', socialImage);
  html = setMeta(html, 'property', 'og:image:alt', author.profileImage ? `${author.name} profile` : 'Animoro logo');
  html = setMeta(html, 'name', 'twitter:image', socialImage);
  html = setMeta(html, 'name', 'twitter:image:alt', author.profileImage ? `${author.name} profile` : 'Animoro logo');
  html = replaceElementContents(html, 'authorBreadcrumbCurrent', escapeHtml(displayName));
  html = replaceElementContents(html, 'authorArticlesHeading', `Articles by ${escapeHtml(displayName)}`);
  const profileContent = `<div class="author-page-avatar">${author.profileImage
    ? `<img src="${escapeHtml(author.profileImage)}" alt="${escapeHtml(displayName)}" width="160" height="160" loading="eager" decoding="async" />`
    : `<span aria-hidden="true">${escapeHtml(displayName.charAt(0).toUpperCase())}</span>`}</div>
    <div class="author-page-copy"><p class="eyebrow">Animoro Contributor</p><h1>${escapeHtml(displayName)}</h1>
    ${author.role ? `<p class="author-page-role">${escapeHtml(author.role)}</p>` : ''}
    ${author.bio ? `<p>${escapeHtml(author.bio)}</p>` : ''}
    <p class="author-page-count">${posts.length} published article${posts.length === 1 ? '' : 's'}</p>
    ${author.socialUrl ? `<a href="${escapeHtml(author.socialUrl)}" rel="noopener noreferrer">Social profile</a>` : ''}</div>`;
  html = replaceElementContents(html, 'authorProfile', profileContent);
  html = replaceElementContents(html, 'authorArticlesContainer', renderArticleList(pagePosts));
  html = html.replace('<!-- AUTHOR_PAGINATION -->', renderAuthorPagination(slug, page, pageCount));
  html = addStructuredData(html, 'authorPersonJsonLd', {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': `${profileUrl}#person`,
    name: author.name,
    url: `https://www.animoro.in/author/${encodeURIComponent(slug)}`,
    ...(author.profileImage ? { image: author.profileImage } : {}),
    ...(author.role ? { jobTitle: author.role } : {}),
    ...(author.bio ? { description: author.bio } : {}),
    ...(author.socialUrl ? { sameAs: [author.socialUrl] } : {}),
  });
  html = addStructuredData(html, 'authorBreadcrumbJsonLd', {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.animoro.in/' },
      { '@type': 'ListItem', position: 2, name: 'Articles', item: 'https://www.animoro.in/blogs.html' },
      { '@type': 'ListItem', position: 3, name: author.name, item: canonical },
    ],
  });
  return html;
}

async function renderCategoryWithServices(template, category, page, getServices) {
  if (!category || category.length > 100) return null;
  const { firestore } = getServices();
  const { posts, hasNext } = await loadPublishedCategoryPage(firestore, category, page);
  if (!posts.length) return null;
  const metadata = getCategoryMetadata(category);
  const canonical = `https://www.animoro.in${categoryPageUrl(category, page)}`;
  let html = setSeoMetadata(template, { ...metadata, canonical });
  html = setMeta(html, 'name', 'robots', 'index, follow');
  html = setMeta(html, 'property', 'og:image', DEFAULT_SOCIAL_IMAGE);
  html = setMeta(html, 'property', 'og:image:alt', 'Animoro logo');
  html = setMeta(html, 'name', 'twitter:image', DEFAULT_SOCIAL_IMAGE);
  html = setMeta(html, 'name', 'twitter:image:alt', 'Animoro logo');
  html = addStructuredData(html, 'categoryBreadcrumbJsonLd', createCategoryBreadcrumbSchema(metadata.heading, canonical));
  html = replaceElementContents(html, 'categoryTitle', escapeHtml(metadata.heading));
  html = replaceElementContents(html, 'categoryDescription', escapeHtml(metadata.description));
  html = replaceElementContents(html, 'categoryArticlesContainer', renderArticleList(posts));
  html = html.replace('<!-- CATEGORY_PAGINATION -->', renderCategoryPagination(category, page, hasNext));
  return html;
}

export default createSeoPageHandler();
