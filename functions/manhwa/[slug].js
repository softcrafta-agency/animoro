import { getManhwaDetailsBySlug, getManhwaPath, getManhwaSlug } from '../../js/manhwa-service.js';
import { createManhwaDetailStructuredData } from '../../js/manhwa-seo.js';
import { renderManhwaCardHtml, renderManhwaDetailsHtml } from '../../js/manhwa-detail-html.js';
import {
  escapeHtml,
  getSafeImageUrl,
  hideElement,
  replaceElementContents,
  revealElement,
  setMeta,
  setSeoMetadata,
  setStructuredData,
} from '../_lib/html-render.js';

const CACHE_CONTROL = 'public, max-age=0, s-maxage=60, must-revalidate';
const DEFAULT_SOCIAL_IMAGE = 'https://www.animoro.in/animoro-logo-social.png';
const SITE_ORIGIN = 'https://www.animoro.in';
const VALID_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:--[1-9]\d*|-md-[0-9a-f-]{36})?$/i;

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
  const title = status === 404 ? 'Comic Not Found' : 'Comics Temporarily Unavailable';
  const message = status === 404
    ? 'The comic you requested could not be found.'
    : 'Please try again shortly.';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title} | Animoro</title><link rel="stylesheet" href="/css/animoro.css"></head><body><main class="container empty-state" style="margin:10vh auto;max-width:680px"><h1 class="empty-state-title">${title}</h1><p class="empty-state-desc">${message}</p><a class="btn btn-primary" href="/manhwa/">Browse comics</a></main></body></html>`;
}

function logFailure(logger, error) {
  logger.error?.('Cloudflare manhwa request failed.', {
    errorName: error?.name || 'Error',
    errorCode: typeof error?.code === 'string' || typeof error?.code === 'number'
      ? error.code
      : undefined,
    errorStatus: Number.isInteger(error?.status) ? error.status : undefined,
    errorType: typeof error?.type === 'string' ? error.type : undefined,
  });
}

async function renderClientHydrationFallback(request, env) {
  if (typeof env?.ASSETS?.fetch !== 'function') {
    throw new Error('Cloudflare Pages ASSETS binding is unavailable.');
  }
  const templateResponse = await env.ASSETS.fetch(new URL('/manhwa', request.url));
  if (!templateResponse.ok) {
    throw new Error(`The manhwa template asset request failed (${templateResponse.status}).`);
  }
  let html = await templateResponse.text();
  if (!html) throw new TypeError('Manhwa template is empty.');

  const canonical = `${SITE_ORIGIN}${new URL(request.url).pathname}`;
  html = setSeoMetadata(html, {
    title: 'Comic Details | Animoro',
    description: 'Explore comic metadata, genres, creators, publication status, and official publishing platforms.',
    canonical,
  });
  html = hideElement(html, 'manhwaLanding');
  html = revealElement(html, 'manhwaDetailPage');
  return response(200, request.method === 'HEAD' ? '' : html, {
    'Cache-Control': 'no-store',
    'X-Manhwa-Rendering': 'client-hydration-fallback',
  });
}

export function createManhwaPagesHandler({
  getDetails = getManhwaDetailsBySlug,
  logger = console,
} = {}) {
  return async function manhwaPagesHandler(context) {
    const { request, params, env } = context;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return response(405, errorDocument(404), { Allow: 'GET, HEAD' });
    }
    const slug = params?.slug;
    if (typeof slug !== 'string' || !VALID_SLUG.test(slug)) {
      return response(404, request.method === 'HEAD' ? '' : errorDocument(404), { 'Cache-Control': 'no-store' });
    }

    let resolvingDetails = true;
    try {
      const result = await getDetails(slug);
      resolvingDetails = false;
      const item = result?.item;
      if (!item) {
        return response(404, request.method === 'HEAD' ? '' : errorDocument(404), { 'Cache-Control': 'no-store' });
      }
      const canonicalItem = { ...item, slug: getManhwaSlug(item) };
      const canonicalPath = getManhwaPath(canonicalItem);
      if (new URL(request.url).pathname !== canonicalPath) {
        return response(301, '', {
          Location: canonicalPath,
          'Cache-Control': 'public, max-age=86400',
        });
      }
      if (typeof env?.ASSETS?.fetch !== 'function') {
        throw new Error('Cloudflare Pages ASSETS binding is unavailable.');
      }
      const templateResponse = await env.ASSETS.fetch(new URL('/manhwa', request.url));
      if (!templateResponse.ok) {
        throw new Error(`The manhwa template asset request failed (${templateResponse.status}).`);
      }
      let html = await templateResponse.text();
      if (!html) throw new TypeError('Manhwa template is empty.');

      const title = `${item.title} — ${item.contentType} Details | Animoro`;
      const origin = item.countryName ? ` Country of origin: ${item.countryName}.` : '';
      const description = String(item.synopsis ||
        `Discover ${item.title}, a ${String(item.contentType || 'comic').toLowerCase()} recommendation.${origin} Explore its genres, creators, publication status, and official platform.`).slice(0, 180);
      const canonical = `${SITE_ORIGIN}${canonicalPath}`;
      html = setSeoMetadata(html, { title, description, canonical });
      const image = getSafeImageUrl(item.coverImage);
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
      html = replaceElementContents(
        html,
        'manhwaDetailContainer',
        `${renderManhwaDetailsHtml(canonicalItem)}<script id="manhwaDetailData" type="application/json">${detailJson}</script>`,
      );
      const recommendations = Array.isArray(result.recommendations) ? result.recommendations.slice(0, 8) : [];
      const recommendationMarkup = recommendations.length
        ? recommendations.map(renderManhwaCardHtml).join('')
        : '<p class="manhwa-empty-inline">Related-comic recommendations are not available from this metadata provider yet.</p>';
      html = replaceElementContents(html, 'manhwaRecommendations', recommendationMarkup);
      html = revealElement(html, 'manhwaRecommendationsSection');
      html = setStructuredData(html, 'manhwaJsonLd', createManhwaDetailStructuredData(canonicalItem));
      return response(200, request.method === 'HEAD' ? '' : html, { 'Cache-Control': CACHE_CONTROL });
    } catch (error) {
      if (error?.notFound === true) {
        return response(404, request.method === 'HEAD' ? '' : errorDocument(404), { 'Cache-Control': 'no-store' });
      }
      if (resolvingDetails) {
        logFailure(logger, error);
        try {
          return await renderClientHydrationFallback(request, env);
        } catch (fallbackError) {
          logFailure(logger, fallbackError);
        }
        return response(503, request.method === 'HEAD' ? '' : errorDocument(503), { 'Cache-Control': 'no-store' });
      }
      logFailure(logger, error);
      return response(503, request.method === 'HEAD' ? '' : errorDocument(503), { 'Cache-Control': 'no-store' });
    }
  };
}

const manhwaPagesHandler = createManhwaPagesHandler();

export function onRequest(context) {
  return manhwaPagesHandler(context);
}
