import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { normalizeAnime } from '../../js/anime-api.js';
import { getAnimePath } from '../../js/anime-url.js';
import { getGenre } from '../../js/genre-data.js';
import { getTenraiRequestUrl, isValidTenraiPayload } from './tenrai.js';

const TEMPLATE = resolve(process.cwd(), 'dist', 'anime.html');
const ORIGIN = 'https://www.animoro.in';
const MIN_RESULTS = 12;
const PAGE_SIZE = 24;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setMeta(html, attribute, name, content) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(`<meta\\s+([^>]*\\b${attribute}\\s*=\\s*(["'])${escapedName}\\2[^>]*)>`, 'i');
  if (!html.match(expression)) {
    return html.replace(/<\/head>/i, `<meta ${attribute}="${escapeHtml(name)}" content="${escapeHtml(content)}" />\n</head>`);
  }
  return html.replace(expression, (tag, attributes) => {
    if (/\bcontent\s*=/i.test(attributes)) {
      return `<meta ${attributes.replace(/\bcontent\s*=\s*(["']).*?\1/i, `content="${escapeHtml(content)}"`)}>`;
    }
    return `<meta ${attributes} content="${escapeHtml(content)}">`;
  });
}

function replaceElementContents(html, id, content) {
  const opening = new RegExp(`<([a-z][a-z0-9:-]*)\\b(?=[^>]*\\bid=["']${id}["'])[^>]*>`, 'i').exec(html);
  if (!opening) return html;
  const tagName = opening[1];
  const start = opening.index + opening[0].length;
  const tags = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
  tags.lastIndex = start;
  let depth = 1;
  let match;
  while ((match = tags.exec(html))) {
    if (match[0].startsWith('</')) depth -= 1;
    else if (!/\/>$/.test(match[0])) depth += 1;
    if (depth === 0) {
      return `${html.slice(0, start)}${content}${html.slice(match.index)}`;
    }
  }
  return html;
}

function hideElement(html, id) {
  return html.replace(
    new RegExp(`(<[^>]*\\bid=["']${id}["'][^>]*)>`, 'i'),
    (tag, opening) => /\shidden(?:\s|=|$)/i.test(opening) ? tag : `${opening} hidden>`
  );
}

function titleCase(value) {
  return String(value).replace(/(^|-)([a-z])/g, (_match, prefix, letter) => `${prefix}${letter.toUpperCase()}`);
}

function getRequestParts(request) {
  const queryKind = typeof request.query?.kind === 'string' ? request.query.kind : '';
  const querySlug = typeof request.query?.slug === 'string' ? request.query.slug : '';
  if (queryKind && querySlug) return { kind: queryKind, slug: querySlug };
  if (queryKind && queryKind === 'curated') return { kind: 'curated', slug: querySlug };
  const url = new URL(request.url || '/', ORIGIN);
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments[0] !== 'anime') return null;
  if (segments[1] === 'genre') return { kind: 'genre', slug: segments[2] };
  if (segments[1] === 'year') return { kind: 'year', slug: segments[2] };
  if (segments[1] === 'season') return { kind: 'season', slug: segments[2] };
  if (segments[1] === 'type') return { kind: 'type', slug: segments[2] };
  if (segments.length === 2 && ['top-rated', 'most-popular', 'hidden-gems'].includes(segments[1])) {
    return { kind: 'curated', slug: segments[1] };
  }
  return null;
}

function pageDefinition(parts) {
  if (parts.kind === 'genre') {
    const genre = getGenre(parts.slug);
    if (!genre) return null;
    return {
      heading: `${genre.name} Anime to Watch`,
      title: `Best ${genre.name} Anime to Watch | Animoro`,
      description: `Browse ${genre.name.toLowerCardCase ? genre.name.toLowerCase() : genre.name.toLowerCase()} anime from Animoro's catalogue, with available titles, formats and detail pages.`,
      intro: genre.intro,
      guide: genre.guide,
      request: { resource: 'anime', genres: genre.tenrai, limit: 24, order_by: 'popularity', sort: 'asc' },
      canonical: `${ORIGIN}/anime/genre/${encodeURIComponent(parts.slug)}`,
    };
  }

  if (parts.kind === 'year' && /^(19|20|21)\d{2}$/.test(parts.slug)) {
    const year = parts.slug;
    return {
      heading: `Anime Released in ${year}`,
      title: `Anime of ${year}: Series and Films | Animoro`,
      description: `Explore anime catalogue entries released in ${year}, including available formats and individual detail pages.`,
      intro: `Browse anime catalogue entries associated with ${year}. Availability and release details are shown only when present in the source records.`,
      guide: 'Use the linked detail pages to check format, episode count, release status and other available production information.',
      request: { resource: 'anime', year, limit: 24, order_by: 'popularity', sort: 'asc' },
      canonical: `${ORIGIN}/anime/year/${year}`,
    };
  }
  if (parts.kind === 'season') {
    const match = /^(winter|spring|summer|fall)-((?:19|20|21)\d{2})$/.exec(parts.slug);
    if (!match) return null;
    const [, season, year] = match;
    const seasonName = titleCase(season);
    return {
      heading: `${seasonName} ${year} Anime Season`,
      title: `${seasonName} ${year} Anime Season | Animoro`,
      description: `Browse anime catalogue entries for ${seasonName} ${year}, with available formats and individual detail pages.`,
      intro: `Explore anime associated with the ${seasonName} ${year} season. Only catalogue data supplied by the source is displayed.`,
      guide: 'Open each series for available synopsis, format, episode and release information.',
      request: { resource: 'season', season, year, limit: 24 },
      canonical: `${ORIGIN}/anime/season/${parts.slug}`,
    };
  }
  if (parts.kind === 'type' && ['tv', 'movie', 'ova', 'ona'].includes(parts.slug)) {
    const type = parts.slug.toUpperCase();
    return {
      heading: `${type} Anime`,
      title: `${type} Anime Catalogue | Animoro`,
      description: `Browse ${type} anime in Animoro's catalogue and open available individual detail pages.`,
      intro: `Explore anime catalogue entries formatted as ${type}.`,
      guide: 'Use the individual detail pages to check episodes, duration, status and release information supplied by the catalogue.',
      request: { resource: 'anime', type: parts.slug, limit: 24, order_by: 'popularity', sort: 'asc' },
      canonical: `${ORIGIN}/anime/type/${parts.slug}`,
    };
  }
  if (parts.kind === 'curated') {
    if (parts.slug === 'top-rated') {
      return {
        heading: 'Top-Rated Anime',
        title: 'Top-Rated Anime Catalogue | Animoro',
        description: 'Browse top-rated anime catalogue entries and open individual pages for available information.',
        intro: 'This page lists catalogue entries ordered by the score supplied by the connected catalogue source.',
        guide: 'Community scores remain source-provided catalogue values and are not represented as Animoro ratings.',
        request: { resource: 'top', limit: 24 },
        canonical: `${ORIGIN}/anime/top-rated`,
      };
    }
    if (parts.slug === 'most-popular') {
      return {
        heading: 'Most-Popular Anime',
        title: 'Most-Popular Anime Catalogue | Animoro',
        description: 'Browse popular anime catalogue entries and open individual pages for available information.',
        intro: 'This page lists catalogue entries using the popularity information supplied by the connected source.',
        guide: 'Popularity values are source-provided catalogue values and are not invented or recalculated by Animoro.',
        request: { resource: 'anime', limit: 24, order_by: 'popularity', sort: 'asc' },
        canonical: `${ORIGIN}/anime/most-popular`,
      };
    }
    return {
      heading: 'Hidden-Gem Anime',
      title: 'Hidden-Gem Anime Catalogue | Animoro',
      description: 'Browse lower-profile anime catalogue candidates with available source scores.',
      intro: 'This catalogue view highlights entries selected with a source score threshold and popularity ordering. It is an editorial discovery aid, not a source-independent ranking.',
      guide: 'Open an individual title to review the available synopsis and production details before deciding what to watch.',
      request: { resource: 'anime', limit: 24, min_score: '7', order_by: 'popularity', sort: 'desc' },
      canonical: `${ORIGIN}/anime/hidden-gems`,
    };
  }
  return null;
}

export function getDiscoveryPage(request) {
  const url = new URL(request.url || '/', ORIGIN);
  const raw = url.searchParams.get('page');
  if (raw === null || raw === '') return 1;
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const page = Number(raw);
  return page <= 20000 ? page : null;
}

export function getDiscoveryCanonical(definition, page) {
  return page === 1 ? definition.canonical : `${definition.canonical}?page=${page}`;
}

export function getDiscoveryPageCount(payload) {
  const pagination = payload?.pagination;
  for (const key of ['last_visible_page', 'last_page', 'total_pages']) {
    const value = Number(pagination?.[key]);
    if (Number.isInteger(value) && value > 0) return value;
  }
  return 1;
}

function send(response, status, html = '') {
  response.statusCode = status;
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (status !== 200) {
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  response.setHeader('Cache-Control', status === 200
    ? 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400'
    : 'public, max-age=300');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  return response.end(status === 200 ? html : '');
}

function card(anime) {
  const path = getAnimePath(anime);
  const image = /^https?:\/\//i.test(anime.coverImage || '') ? anime.coverImage : '/animoro-logo-social.png';
  return `<article class="poster-card"><a href="${escapeHtml(path)}"><img src="${escapeHtml(image)}" alt="${escapeHtml(anime.title)} poster" loading="lazy" width="300" height="450" /><h3>${escapeHtml(anime.title)}</h3></a>${anime.releaseYear ? `<p>${escapeHtml(anime.releaseYear)}</p>` : ''}</article>`;
}

export default async function animeDiscoveryHandler(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    return send(response, 405);
  }
  const requestUrl = new URL(request.url || '/', ORIGIN);
  const internalQueryKeys = new Set(['kind', 'slug', 'page']);
  const hasUnknownQuery = [...requestUrl.searchParams.keys()].some(key => !internalQueryKeys.has(key));
  const parts = getRequestParts(request);
  const definition = parts ? pageDefinition(parts) : null;
  if (!definition) return send(response, 404);
  const page = getDiscoveryPage(request);
  if (!page) return send(response, 404);
  const canonical = getDiscoveryCanonical(definition, page);

  let payload;
  try {
    const upstream = await fetch(getTenraiRequestUrl({ ...definition.request, page, limit: PAGE_SIZE }), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!upstream.ok) return send(response, 503);
    payload = await upstream.json();
  } catch {
    return send(response, 503);
  }
  if (!isValidTenraiPayload(payload, definition.request.resource) || !Array.isArray(payload.data)) return send(response, 502);
  const pageCount = getDiscoveryPageCount(payload);
  if (page > pageCount) return send(response, 404);
  const entries = payload.data.map(item => normalizeAnime(item)).filter(anime => anime.title && anime.malId).slice(0, PAGE_SIZE);
  if (page === 1 && entries.length < MIN_RESULTS) return send(response, 404);
  if (page > 1 && entries.length === 0) return send(response, 404);

  let html = await readFile(TEMPLATE, 'utf8');
  html = setMeta(html, 'name', 'robots', hasUnknownQuery ? 'noindex, follow' : 'index, follow');
  response.setHeader('X-Robots-Tag', hasUnknownQuery ? 'noindex, follow' : 'index, follow');
  const pageTitle = page === 1 ? definition.title : `${definition.heading} - Page ${page} | Animoro`;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(pageTitle)}</title>`);
  html = setMeta(html, 'name', 'description', definition.description);
  html = setMeta(html, 'property', 'og:title', pageTitle);
  html = setMeta(html, 'property', 'og:description', definition.description);
  html = setMeta(html, 'property', 'og:url', canonical);
  html = setMeta(html, 'name', 'twitter:title', pageTitle);
  html = setMeta(html, 'name', 'twitter:description', definition.description);
  html = html.replace(/<link\s+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" href="${escapeHtml(canonical)}" />`);
  html = html.replace(/(<h1\b[^>]*\bid=["']animePageTitle["'][^>]*>)[\s\S]*?(<\/h1>)/i, `$1${escapeHtml(definition.heading)}${page > 1 ? ` - Page ${page}` : ''}$2`);
  html = html.replace(/(<p\b[^>]*\bid=["']animePageDescription["'][^>]*>)[\s\S]*?(<\/p>)/i, `$1${escapeHtml(definition.intro)}$2`);
  html = html.replace(/\s*<script id="(?:animeListJsonLd|animeFaqJsonLd)" type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');
  html = hideElement(html, 'animeDirectoryControls');
  html = hideElement(html, 'popularAnimeSection');
  const paginationLinks = [];
  if (page > 1) paginationLinks.push(`<a rel="prev" href="${escapeHtml(page === 2 ? definition.canonical : `${definition.canonical}?page=${page - 1}`)}">Previous page</a>`);
  if (page < pageCount) paginationLinks.push(`<a rel="next" href="${escapeHtml(`${definition.canonical}?page=${page + 1}`)}">Next page</a>`);
  const results = `<div class="poster-grid">${entries.map(card).join('')}</div><nav class="pagination" aria-label="Discovery pages">${paginationLinks.join('')}</nav><section><h2>Browse with guidance</h2><p>${escapeHtml(definition.guide)}</p></section>`;
  html = replaceElementContents(html, 'animeDirectorySection', results);

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/` },
      { '@type': 'ListItem', position: 2, name: 'Anime List', item: `${ORIGIN}/anime-list` },
      { '@type': 'ListItem', position: 3, name: definition.heading, item: canonical },
    ],
  };
  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: definition.heading,
    numberOfItems: entries.length,
    itemListElement: entries.map((anime, index) => ({
      '@type': 'ListItem',
      position: ((page - 1) * PAGE_SIZE) + index + 1,
      name: anime.title,
      url: `${ORIGIN}${getAnimePath(anime)}`,
    })),
  };
  const jsonLd = `<script id="discoveryJsonLd" type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [breadcrumb, itemList] }).replace(/</g, '\\u003c')}</script>`;
  html = html.replace(/<\/head>/i, `${jsonLd}\n</head>`);
  return send(response, 200, request.method === 'HEAD' ? '' : html);
}
