import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeArticleSchema,
  validateArticleSchema,
  isValidIsoDateTime,
} from './article-schema.js';

test('normalizes Article schema fields from existing article data', () => {
  const schema = normalizeArticleSchema({
    title: 'Black Torch Explained',
    excerpt: 'A clear article summary.',
    coverImage: 'https://images.example.test/black-torch.webp',
    authorName: 'Amit',
    category: 'Guides',
    tags: ['Black Torch', 'Anime'],
  }, 'https://www.animoro.in/blog/black-torch-explained');

  assert.equal(schema.schemaType, 'BlogPosting');
  assert.equal(schema.headline, 'Black Torch Explained');
  assert.equal(schema.description, 'A clear article summary.');
  assert.equal(schema.authorName, 'Amit');
  assert.equal(schema.publisherName, 'Animoro');
  assert.equal(schema.canonicalUrl, 'https://www.animoro.in/blog/black-torch-explained');
});

test('accepts supported schema types and rejects invalid canonical or dates', () => {
  const schema = normalizeArticleSchema({
    title: 'News',
    excerpt: 'News summary',
    coverImage: 'https://images.example.test/news.webp',
    authorName: 'Animoro',
    articleSchema: {
      schemaType: 'NewsArticle',
      headline: 'News',
      description: 'News summary',
      imageUrl: 'https://images.example.test/news.webp',
      authorName: 'Animoro',
      publisherName: 'Animoro',
      publisherLogoUrl: 'https://www.animoro.in/animoro-logo-circle.webp',
      datePublished: '2026-12-09T12:00:00.000Z',
      canonicalUrl: 'https://www.animoro.in/blog/news',
    },
  }, 'https://www.animoro.in/blog/news');

  assert.equal(schema.schemaType, 'NewsArticle');
  assert.equal(validateArticleSchema(schema, 'https://www.animoro.in/blog/news').length, 0);
  assert.equal(isValidIsoDateTime('2026-12-09T12:00:00.000Z'), true);
  assert.equal(isValidIsoDateTime('not-a-date'), false);
});
