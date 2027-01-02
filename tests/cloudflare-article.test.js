import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createArticlePagesHandler } from '../functions/blog/[slug].js';

const template = await readFile(new URL('../blog.html', import.meta.url), 'utf8');

function firestoreValue(value) {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (typeof value === 'object') {
    return {
      mapValue: {
        fields: Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, firestoreValue(entry)])),
      },
    };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return { integerValue: String(value) };
  throw new TypeError(`Unsupported fixture value: ${typeof value}`);
}

function firestoreDocument(post, id = post.slug) {
  return {
    name: `projects/animoro-b9268/databases/(default)/documents/posts/${id}`,
    fields: Object.fromEntries(Object.entries(post).map(([key, value]) => [key, firestoreValue(value)])),
  };
}

function contextFor(slug, { assetsFetch, method = 'GET' }) {
  return {
    request: new Request(`https://www.animoro.in/blog/${slug}`, { method }),
    params: { slug },
    env: { ASSETS: { fetch: assetsFetch } },
  };
}

const publishedArticles = [
  { slug: 'tokyo-revengers-season-5-kanto-manji-arc', title: 'Tokyo Revengers Season 5' },
  { slug: 'one-piece-final-saga', title: 'One Piece Final Saga' },
  { slug: 'jujutsu-kaisen-season-3', title: 'Jujutsu Kaisen Season 3' },
  { slug: 'solo-leveling-season-2', title: 'Solo Leveling Season 2' },
  { slug: 'demon-slayer-infinity-castle', title: 'Demon Slayer Infinity Castle' },
];

function createPost({ slug, title, status = 'published' }) {
  return {
    slug,
    title,
    status,
    excerpt: `${title} article description`,
    content: '<h2>Article content</h2><p>Published article body.</p><p><a href="/blog/one-piece-final-saga">Related article</a></p>',
    seo: { metaTitle: `${title} | Animoro`, canonicalUrl: `https://www.animoro.in/blog/${slug}` },
    authorName: 'Animoro',
    publishedAt: new Date('2026-10-15T12:00:00.000Z'),
  };
}

test('Cloudflare article route renders five published slugs with existing SEO and article template', async () => {
  const firestoreRequests = [];
  const assetsRequests = [];
  const handler = createArticlePagesHandler({
    fetchImpl: async (url, init) => {
      firestoreRequests.push({ url: String(url), init, body: JSON.parse(init.body) });
      const slug = firestoreRequests.at(-1).body.structuredQuery.where.compositeFilter.filters
        .find(filter => filter.fieldFilter.field.fieldPath === 'slug').fieldFilter.value.stringValue;
      const article = publishedArticles.find(post => post.slug === slug);
      return Response.json(article ? [{ document: firestoreDocument(createPost(article)) }] : []);
    },
    logger: { error() {} },
  });

  for (const article of publishedArticles) {
    const response = await handler(contextFor(article.slug, {
      assetsFetch: async url => {
        assetsRequests.push(new URL(url).pathname);
        return new Response(template, { status: 200 });
      },
    }));
    assert.equal(response.status, 200, article.slug);
    const html = await response.text();
    assert.match(html, new RegExp(`<h1 class="article-page-title">${article.title}</h1>`));
    assert.match(html, new RegExp(`<link rel="canonical" href="https://www\\.animoro\\.in/blog/${article.slug}"`));
    assert.match(html, /property="og:type" content="article"/);
    assert.match(html, /"@type":"BlogPosting"/);
    assert.match(html, /Published article body/);
    assert.match(html, /href="\/blog\/one-piece-final-saga">Related article<\/a>/);
    assert.match(html, /serverRenderedArticleData/);
  }

  assert.equal(firestoreRequests.length, 5);
  assert.ok(firestoreRequests.every(({ url }) =>
    url === 'https://firestore.googleapis.com/v1/projects/animoro-b9268/databases/(default)/documents:runQuery'
  ));
  assert.ok(firestoreRequests.every(({ init, body }) =>
    init.method === 'POST' &&
    body.structuredQuery.limit === 1 &&
    body.structuredQuery.where.compositeFilter.filters.some(filter =>
      filter.fieldFilter.field.fieldPath === 'status' &&
      filter.fieldFilter.value.stringValue === 'published'
    )
  ));
  assert.deepEqual(assetsRequests, Array(5).fill('/blog'));
});

test('Cloudflare article route returns 404 for missing or unpublished articles', async () => {
  const responses = [
    [],
    [{ document: firestoreDocument(createPost({
      slug: 'unpublished-test-article',
      title: 'Unpublished article',
      status: 'draft',
    })) }],
  ];
  const handler = createArticlePagesHandler({
    fetchImpl: async () => Response.json(responses.shift()),
    logger: { error() {} },
  });
  const assetsFetch = async () => new Response(template);

  const missing = await handler(contextFor('missing-article', { assetsFetch }));
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /Article Not Found/);

  const unpublished = await handler(contextFor('unpublished-test-article', { assetsFetch }));
  assert.equal(unpublished.status, 404);
  assert.match(await unpublished.text(), /Article Not Found/);
});

test('Cloudflare article route validates slugs and handles HEAD and unsupported methods', async () => {
  let firestoreRequestCount = 0;
  const handler = createArticlePagesHandler({
    fetchImpl: async () => {
      firestoreRequestCount += 1;
      return Response.json([{
        document: firestoreDocument(createPost({ slug: 'valid-article', title: 'Valid article' })),
      }]);
    },
    logger: { error() {} },
  });
  const assetsFetch = async () => new Response(template);

  const invalidSlug = await handler(contextFor('Bad_Slug', { assetsFetch }));
  assert.equal(invalidSlug.status, 404);
  assert.equal(firestoreRequestCount, 0);

  const head = await handler(contextFor('valid-article', {
    method: 'HEAD',
    assetsFetch,
  }));
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');

  const method = await handler(contextFor('valid-article', {
    method: 'POST',
    assetsFetch,
  }));
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('allow'), 'GET, HEAD');
});

test('Cloudflare article route reports Firestore and asset failures as unavailable', async () => {
  const errors = [];
  const handler = createArticlePagesHandler({
    fetchImpl: async () => new Response('', { status: 503 }),
    logger: { error(...args) { errors.push(args); } },
  });
  const response = await handler(contextFor('valid-article', {
    assetsFetch: async () => new Response(template),
  }));
  assert.equal(response.status, 503);
  assert.match(await response.text(), /Article Temporarily Unavailable/);
  assert.equal(errors[0][1].stage, 'query_article');

  const assetFailureHandler = createArticlePagesHandler({
    fetchImpl: async () => Response.json([{
      document: firestoreDocument(createPost({ slug: 'valid-article', title: 'Valid article' })),
    }]),
    logger: { error() {} },
  });
  const assetFailure = await assetFailureHandler(contextFor('valid-article', {
    assetsFetch: async () => new Response('', { status: 404 }),
  }));
  assert.equal(assetFailure.status, 503);
});
