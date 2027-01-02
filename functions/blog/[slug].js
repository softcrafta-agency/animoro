import { renderArticleDocument } from '../../api/_lib/article-html.js';
import { isPublicPublishedArticle } from '../../js/article-visibility.js';
import { isValidArticleSlug } from '../../js/article-url.js';

const FIREBASE_PROJECT_ID = 'animoro-b9268';
const FIRESTORE_PARENT = `projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const ARTICLE_CACHE_CONTROL = 'public, max-age=0, s-maxage=60, must-revalidate';
const FIRESTORE_TIMEOUT_MS = 8000;

function decodeFirestoreValue(value) {
  if (Object.prototype.hasOwnProperty.call(value, 'stringValue')) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, 'integerValue')) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, 'doubleValue')) return value.doubleValue;
  if (Object.prototype.hasOwnProperty.call(value, 'booleanValue')) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, 'nullValue')) return null;
  if (Object.prototype.hasOwnProperty.call(value, 'timestampValue')) return new Date(value.timestampValue);
  if (Object.prototype.hasOwnProperty.call(value, 'arrayValue')) {
    return (value.arrayValue.values || []).map(decodeFirestoreValue);
  }
  if (Object.prototype.hasOwnProperty.call(value, 'mapValue')) {
    return decodeFirestoreFields(value.mapValue.fields || {});
  }
  if (Object.prototype.hasOwnProperty.call(value, 'geoPointValue')) return value.geoPointValue;
  if (Object.prototype.hasOwnProperty.call(value, 'referenceValue')) return value.referenceValue;
  if (Object.prototype.hasOwnProperty.call(value, 'bytesValue')) return value.bytesValue;
  return undefined;
}

function decodeFirestoreFields(fields) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, decodeFirestoreValue(value)]),
  );
}

function firestoreQuery(slug) {
  return {
    structuredQuery: {
      from: [{ collectionId: 'posts' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            {
              fieldFilter: {
                field: { fieldPath: 'slug' },
                op: 'EQUAL',
                value: { stringValue: slug },
              },
            },
            {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'published' },
              },
            },
          ],
        },
      },
      limit: 1,
    },
  };
}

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

function errorDocument(statusCode) {
  const title = statusCode === 404 ? 'Article Not Found' : 'Article Temporarily Unavailable';
  const message = statusCode === 404
    ? 'The article you requested could not be found.'
    : 'Please try again shortly.';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title} | Animoro</title><link rel="stylesheet" href="/css/animoro.css"></head><body><main class="container empty-state" style="margin: 10vh auto;max-width: 680px"><h1 class="empty-state-title">${title}</h1><p class="empty-state-desc">${message}</p><a class="btn btn-primary" href="/blogs.html">Browse Animoro articles</a></main></body></html>`;
}

function logFailure(logger, error, stage) {
  logger.error?.('Cloudflare article request failed.', {
    stage,
    errorName: error?.name || 'Error',
    errorCode: typeof error?.code === 'string' || typeof error?.code === 'number'
      ? error.code
      : undefined,
  });
}

export function createArticlePagesHandler({
  fetchImpl = fetch,
  logger = console,
} = {}) {
  return async function articlePagesHandler(context) {
    const { request, params, env } = context;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return response(405, errorDocument(404), { Allow: 'GET, HEAD' });
    }

    const slug = params?.slug;
    if (!isValidArticleSlug(slug)) {
      return response(404, request.method === 'HEAD' ? '' : errorDocument(404), {
        'Cache-Control': 'no-store',
      });
    }

    let stage = 'query_article';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FIRESTORE_TIMEOUT_MS);
    try {
      const firestoreResponse = await fetchImpl(
        `https://firestore.googleapis.com/v1/${FIRESTORE_PARENT}:runQuery`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(firestoreQuery(slug)),
          signal: controller.signal,
        },
      );
      if (!firestoreResponse.ok) {
        const error = new Error(`Firestore article query failed (${firestoreResponse.status}).`);
        error.status = firestoreResponse.status;
        throw error;
      }
      const results = await firestoreResponse.json();
      if (!Array.isArray(results)) {
        throw new TypeError('Firestore returned an invalid article query result.');
      }
      const document = results.find(result => result?.document)?.document;
      const post = document ? decodeFirestoreFields(document.fields || {}) : null;
      if (!post || !isPublicPublishedArticle(post) || post.slug !== slug) {
        return response(404, request.method === 'HEAD' ? '' : errorDocument(404), {
          'Cache-Control': 'no-store',
        });
      }

      stage = 'load_template';
      if (typeof env?.ASSETS?.fetch !== 'function') {
        throw new Error('Cloudflare Pages ASSETS binding is unavailable.');
      }
      const templateResponse = await env.ASSETS.fetch(new URL('/blog', request.url));
      if (!templateResponse.ok) {
        throw new Error(`The article template asset request failed (${templateResponse.status}).`);
      }
      const template = await templateResponse.text();
      if (!template) throw new TypeError('Article template is empty.');

      stage = 'render_article';
      const id = document.name?.split('/').pop() || '';
      const html = renderArticleDocument(template, { ...post, id });
      return response(200, request.method === 'HEAD' ? '' : html, {
        'Cache-Control': ARTICLE_CACHE_CONTROL,
      });
    } catch (error) {
      logFailure(logger, error, stage);
      return response(503, request.method === 'HEAD' ? '' : errorDocument(503), {
        'Cache-Control': 'no-store',
      });
    } finally {
      clearTimeout(timeout);
    }
  };
}

const articlePagesHandler = createArticlePagesHandler();

export function onRequest(context) {
  return articlePagesHandler(context);
}
