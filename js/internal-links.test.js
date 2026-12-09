import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeInternalLinks,
  searchInternalLinkCandidates,
  scoreRelatedArticle,
} from './internal-links.js';

test('normalizes selected links and removes duplicate slugs', () => {
  assert.deepEqual(
    normalizeInternalLinks([
      { slug: 'one-story', title: 'One Story', anchorText: 'Read One' },
      { slug: 'one-story', title: 'Duplicate', anchorText: 'Duplicate' },
    ]),
    [{ slug: 'one-story', title: 'One Story', anchorText: 'Read One', path: '/blog/one-story' }]
  );
});

test('searches title, anime, category, author, tags and keywords', () => {
  const posts = [{
    status: 'published',
    slug: 'frieren-guide',
    title: 'Frieren Guide',
    animeTitle: 'Frieren',
    category: 'Guides',
    authorName: 'Amit',
    tags: ['Fantasy'],
    keywords: ['Elf mage'],
  }];
  assert.equal(searchInternalLinkCandidates(posts, 'Amit').length, 1);
  assert.equal(searchInternalLinkCandidates(posts, 'Elf mage').length, 1);
  assert.equal(searchInternalLinkCandidates(posts, 'Fantasy').length, 1);
  assert.equal(searchInternalLinkCandidates(posts, 'missing').length, 0);
});

test('scores shared anime, categories and title terms for suggestions', () => {
  const current = { slug: 'frieren-news', title: 'Frieren Season News', animeTitle: 'Frieren', categories: ['Anime News'], tags: ['Fantasy'], content: 'Frieren fantasy anime.' };
  const candidate = { status: 'published', slug: 'frieren-guide', title: 'Frieren Guide', animeTitle: 'Frieren', categories: ['Guides'], tags: ['Fantasy'] };
  assert.equal(scoreRelatedArticle(current, candidate) > 0, true);
});
