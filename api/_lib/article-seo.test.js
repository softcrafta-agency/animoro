import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getArticleSeo,
  getArticleSeoMetadata,
  validateArticleSeoMetadata,
} from '../../js/article-seo.js';

test('uses a distinct short description from the article body when summaries are empty', () => {
  assert.deepEqual(getArticleSeo({
    title: 'Top 5 Anime in India',
    excerpt: ' ',
    content: '<p>Discover the standout fantasy series &amp; films to watch.</p><script>Ignore this text.</script>',
  }), {
    title: 'Top 5 Anime in India',
    description: 'Discover the standout fantasy series & films to watch.',
  });
});

test('custom SEO values override defaults and clearing them restores generated values', () => {
  const post = {
    title: 'Top 5 Anime in India',
    excerpt: 'A concise article summary for readers.',
    seoTitle: 'Best Anime in India – Top 5 Must Watch Anime',
    seoDescription: 'A custom search description.',
  };

  assert.deepEqual(getArticleSeo(post), {
    title: 'Best Anime in India – Top 5 Must Watch Anime',
    description: 'A custom search description.',
  });
  assert.deepEqual(getArticleSeo({ ...post, seoTitle: '', seoDescription: '' }), {
    title: 'Top 5 Anime in India',
    description: 'A concise article summary for readers.',
  });
});

test('limits generated descriptions without altering custom descriptions', () => {
  const generated = getArticleSeo({
    title: 'Long story',
    excerpt: `${'A useful summary. '.repeat(20)}`,
  }).description;
  const custom = getArticleSeo({
    title: 'Long story',
    seoDescription: 'A'.repeat(200),
  }).description;

  assert.ok(generated.length <= 160);
  assert.equal(custom.length, 200);
});

test('nested SEO metadata overrides legacy fields without overwriting generated fallbacks', () => {
  const metadata = getArticleSeoMetadata({
    title: 'Top 5 Anime',
    excerpt: 'A useful article summary.',
    coverImage: 'https://cdn.example.com/cover.jpg',
    seoTitle: 'Legacy SEO title',
    seoDescription: 'Legacy SEO description',
    seo: {
      metaTitle: 'Nested SEO title',
      metaDescription: 'Nested SEO description',
      focusKeyword: 'top anime',
      secondaryKeywords: ['anime list', 'anime guide'],
      canonicalUrl: 'https://www.animoro.in/blog/top-5-anime',
      robots: 'index,follow',
      ogTitle: 'Nested social title',
      ogDescription: 'Nested social description',
      ogImage: 'https://cdn.example.com/social.jpg',
      twitterTitle: 'Nested Twitter title',
      twitterDescription: 'Nested Twitter description',
      twitterImage: 'https://cdn.example.com/twitter.jpg',
      schemaType: 'Article',
    },
  }, 'https://www.animoro.in/blog/top-5-anime');

  assert.equal(metadata.metaTitle, 'Nested SEO title');
  assert.equal(metadata.metaDescription, 'Nested SEO description');
  assert.equal(metadata.focusKeyword, 'top anime');
  assert.deepEqual(metadata.secondaryKeywords, ['anime list', 'anime guide']);
  assert.equal(metadata.ogImage, 'https://cdn.example.com/social.jpg');
  assert.equal(metadata.twitterImage, 'https://cdn.example.com/twitter.jpg');
  assert.equal(metadata.schemaType, 'Article');
  assert.deepEqual(validateArticleSeoMetadata(metadata), []);
});
