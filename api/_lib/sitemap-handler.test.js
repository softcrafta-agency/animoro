import assert from 'node:assert/strict';
import test from 'node:test';
import { createSitemapHandler } from '../sitemap.js';
import { buildSitemap } from './sitemap.js';

function createResponse() {
  return {
    headers: {},
    statusCode: 0,
    body: '',
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    end(body = '') {
      this.body = body;
      return body;
    },
  };
}

test('sitemap requests do not generate or persist missing slugs', async () => {
  const records = {
    posts: [
      { id: 'missing-post-slug', title: 'Post without stored slug', status: 'published' },
      { id: 'valid-post', title: 'Valid post', slug: 'valid-post', status: 'published', authorId: 'writer-1' },
    ],
    anime: [
      { id: 'missing-anime-slug', title: 'Anime without stored slug', visibility: 'published' },
      { id: 'valid-anime', title: 'Valid anime', slug: 'valid-anime', visibility: 'published' },
    ],
    upcomingAnime: [
      { id: 'missing-upcoming-slug', title: 'Upcoming without stored slug', status: 'published' },
      { id: 'valid-upcoming', title: 'Valid upcoming', slug: 'valid-upcoming', status: 'published' },
    ],
    authors: [
      { id: 'writer-1', name: 'Shoaib', slug: 'shoaib', updatedAt: new Date('2026-10-25T00:00:00Z') },
    ],
  };
  const firestore = {
    collection(name) {
      return {
        where() { return this; },
        async get() {
          return {
            docs: (records[name] || []).map(record => ({
              id: record.id,
              data: () => record,
            })),
          };
        },
      };
    },
    batch() {
      throw new Error('Sitemap generation must not write Firestore records.');
    },
  };
  const handler = createSitemapHandler({ getServices: () => ({ firestore }) });
  const response = createResponse();

  await handler({ method: 'GET' }, response);

  assert.equal(response.statusCode, 200);
  assert.match(response.headers['content-type'], /application\/xml/);
  assert.match(response.body, /\/blog\/valid-post/);
  assert.doesNotMatch(response.body, /blog\.html\//);
  assert.match(response.body, /\/anime\/valid-anime/);
  assert.match(response.body, /\/upcoming-anime\/valid-upcoming/);
  assert.match(response.body, /\/author\/shoaib/);
  assert.doesNotMatch(response.body, /post-without-stored-slug|anime-without-stored-slug|upcoming-without-stored-slug/);
});

test('sitemap reflects Firestore publication and deletion on each uncached request', async () => {
  let publishedPosts = [
    { id: 'new-post', slug: 'new-post', status: 'published', updatedAt: new Date('2026-10-22T00:00:00Z') },
  ];
  const firestore = {
    collection(name) {
      return {
        where() { return this; },
        async get() {
          const records = name === 'posts' ? publishedPosts : [];
          return { docs: records.map(record => ({ data: () => record })) };
        },
      };
    },
  };
  const handler = createSitemapHandler({ getServices: () => ({ firestore }) });
  const publishedResponse = createResponse();

  await handler({ method: 'GET' }, publishedResponse);
  assert.equal(publishedResponse.statusCode, 200);
  assert.equal(publishedResponse.headers['cache-control'], 'no-store');
  assert.match(publishedResponse.body, /https:\/\/www\.animoro\.in\/blog\/new-post/);

  publishedPosts = [];
  const deletedResponse = createResponse();
  await handler({ method: 'GET' }, deletedResponse);

  assert.equal(deletedResponse.statusCode, 200);
  assert.doesNotMatch(deletedResponse.body, /\/blog\/new-post/);
});

test('sitemap data retrieval includes public anime and upcoming collections without writing records', async () => {
  const collections = [];
  const firestore = {
    collection(name) {
      collections.push(name);
      return {
        where() { return this; },
        async get() { return { docs: [] }; },
      };
    },
    batch() {
      assert.fail('Generating a sitemap must not mutate Firestore.');
    },
  };
  const handler = createSitemapHandler({ getServices: () => ({ firestore }) });
  const response = createResponse();

  await handler({ method: 'GET' }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(collections.sort(), ['anime', 'anime_collection_cache', 'authors', 'live_public_events', 'posts', 'upcomingAnime']);
  assert.match(response.body, /https:\/\/www\.animoro\.in/);
  assert.match(response.body, /https:\/\/www\.animoro\.in\/collections\//);
});

test('sitemap includes only eligible canonical collection URLs after the content threshold is met', () => {
  const xml = buildSitemap([], [], [], [], [], [], [], [
    { collectionId: 'best-anime-of-all-time', indexable: true, eligibleCount: 12, lastSuccessfulFetchAt: '2026-10-01T00:00:00.000Z' },
    { collectionId: 'best-action-anime', indexable: true, eligibleCount: 11 },
    { collectionId: 'best-anime-in-hindi', indexable: false, eligibleCount: 0 },
    { collectionId: 'not-a-collection', indexable: true, eligibleCount: 20 },
  ]);

  assert.match(xml, /https:\/\/www\.animoro\.in\/best-anime-of-all-time\//);
  assert.doesNotMatch(xml, /\/best-action-anime\/|\/best-anime-in-hindi\/|\/not-a-collection/);
});

test('sitemap includes verified public Live event detail pages', async () => {
  const firestore = {
    collection(name) {
      return {
        where() { return this; },
        async get() {
          const records = name === 'live_public_events' ? [
            { slug: 'public-event', publicationStatus: 'published', visibility: 'public', verificationStatus: 'verified' },
            { slug: 'private-event', publicationStatus: 'published', visibility: 'private', verificationStatus: 'verified' },
          ] : [];
          return { docs: records.map(record => ({ data: () => record })) };
        },
      };
    },
  };
  const handler = createSitemapHandler({
    getServices: () => ({ firestore }),
    fetchImpl: async () => new Response(JSON.stringify({ data: [] }), { status: 200 }),
  });
  const response = createResponse();

  await handler({ method: 'GET' }, response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /\/live\/public-event/);
  assert.doesNotMatch(response.body, /\/live\/private-event/);
});

test('author profiles enter the sitemap only when linked to a published article', async () => {
  const records = {
    posts: [
      { id: 'published-post', slug: 'published-post', status: 'published', authorId: 'writer-1' },
    ],
    authors: [
      { id: 'writer-1', name: 'Amit', slug: 'amit' },
      { id: 'writer-2', name: 'Hidden', slug: 'hidden-author' },
    ],
  };
  const firestore = {
    collection(name) {
      return {
        where() { return this; },
        async get() {
          return { docs: (records[name] || []).map(record => ({ id: record.id, data: () => record })) };
        },
      };
    },
  };
  const handler = createSitemapHandler({ getServices: () => ({ firestore }) });
  const response = createResponse();

  await handler({ method: 'GET' }, response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /https:\/\/www\.animoro\.in\/author\/amit/);
  assert.doesNotMatch(response.body, /\/author\/hidden-author/);
});
