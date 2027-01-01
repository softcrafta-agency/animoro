import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createBlogsHandler } from '../blogs.js';

const template = await readFile(new URL('../../index.html', import.meta.url), 'utf8');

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

test('renders published article titles and canonical routes in homepage initial HTML', async () => {
  const posts = [
    { id: 'news', title: 'Anime News Story', slug: 'anime-news-story', status: 'published', category: 'Anime News', content: '', publishedAt: new Date('2026-12-08') },
    { id: 'guide', title: 'Unique Anime Guide', slug: 'unique-anime-guide', status: 'published', category: 'Guides', excerpt: 'A useful guide.', publishedAt: new Date('2026-12-07') },
    { id: 'private-guide', title: 'Private Guide', slug: 'private-guide', status: 'published', category: 'Guides', visibility: 'private' },
    { id: 'unlisted-guide', title: 'Unlisted Guide', slug: 'unlisted-guide', status: 'published', category: 'Guides', public: false },
  ];
  const firestore = {
    collection() {
      return {
        where() { return this; },
        orderBy() { return this; },
        limit() { return this; },
        async get() {
          return { docs: posts.map(post => ({ id: post.id, data: () => post })) };
        },
      };
    },
  };
  const handler = createBlogsHandler({
    getServices: () => ({ firestore }),
    loadHomepageTemplate: async () => template,
  });
  const response = createResponse();

  await handler({ method: 'GET', query: { home: '1' }, url: '/?home=1' }, response);

  assert.equal(response.statusCode, 200);
  assert.match(response.body, /<h3 class="card-title"><a href="\/blog\/anime-news-story">Anime News Story<\/a><\/h3>/);
  assert.match(response.body, /<h3 class="card-title"><a href="\/blog\/unique-anime-guide">Unique Anime Guide<\/a><\/h3>/);
  assert.doesNotMatch(response.body, /Private Guide|Unlisted Guide/);
  assert.doesNotMatch(response.body, /<!-- HOME_ARTICLES -->/);
});
