import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BLOG_CATEGORY_OPTIONS,
  articleMatchesCategory,
  getBlogArticlePage,
  normalizeBlogCategory,
  sortBlogArticles,
} from './article-listing-core.js';

test('matches every archive category across legacy, array, and case variants', () => {
  const posts = BLOG_CATEGORY_OPTIONS.map((category, index) => ({
    title: category,
    ...(index % 2
      ? { category: category.toLowerCase() }
      : { categories: [` ${category.toUpperCase()} `] }),
  }));
  posts.push({
    title: 'Mixed category',
    category: ['Anime News', 'Rankings'],
  });

  for (const category of BLOG_CATEGORY_OPTIONS) {
    const matches = posts.filter(post => articleMatchesCategory(post, category));
    assert.deepEqual(matches.map(post => post.title), [
      category,
      ...(category === 'Anime News' || category === 'Rankings' ? ['Mixed category'] : []),
    ]);
  }
  assert.equal(posts.filter(post => articleMatchesCategory(post, 'all')).length, posts.length);
});

test('normalizes known category labels but rejects unknown selections', () => {
  assert.equal(normalizeBlogCategory(' rankings '), 'Rankings');
  assert.equal(normalizeBlogCategory('seasonal_anime'), 'Seasonal Anime');
  assert.equal(normalizeBlogCategory('anime-news'), 'Anime News');
  assert.equal(normalizeBlogCategory('not a category'), '');
  assert.equal(articleMatchesCategory({ title: 'Uncategorized' }, 'Rankings'), false);
});

test('sorts articles by date and title, keeping invalid dates at the end', () => {
  const posts = [
    { title: 'Middle', publishedAt: '2025-01-02T00:00:00Z' },
    { title: 'Oldest', publishedAt: new Date('2025-01-01T00:00:00Z') },
    { title: 'Newest', publishedAt: { toDate: () => new Date('2025-01-03T00:00:00Z') } },
    { title: 'Undated' },
    { title: 'Invalid Date', publishedAt: 'not-a-date' },
  ];
  posts[0].views = 30;
  posts[1].views = 10;
  posts[2].views = 20;

  assert.deepEqual(sortBlogArticles(posts, 'latest').map(post => post.title), [
    'Newest', 'Middle', 'Oldest', 'Undated', 'Invalid Date',
  ]);
  assert.deepEqual(sortBlogArticles(posts, 'oldest').map(post => post.title), [
    'Oldest', 'Middle', 'Newest', 'Undated', 'Invalid Date',
  ]);
  assert.deepEqual(sortBlogArticles(posts, 'az').map(post => post.title), [
    'Invalid Date', 'Middle', 'Newest', 'Oldest', 'Undated',
  ]);
  assert.deepEqual(sortBlogArticles(posts, 'za').map(post => post.title), [
    'Undated', 'Oldest', 'Newest', 'Middle', 'Invalid Date',
  ]);
  assert.deepEqual(sortBlogArticles(posts, 'popular').map(post => post.title), [
    'Middle', 'Newest', 'Oldest', 'Undated', 'Invalid Date',
  ]);
});

test('sorting remains scoped to the selected category and pages the sorted results', () => {
  const posts = [
    { title: 'Ranking B', category: ' rankings ', publishedAt: '2025-01-01' },
    { title: 'News', category: 'Anime News', publishedAt: '2025-01-04' },
    { title: 'Ranking A', categories: ['Rankings'], publishedAt: '2025-01-03' },
  ];
  const rankings = sortBlogArticles(
    posts.filter(post => articleMatchesCategory(post, 'Rankings')),
    'latest'
  );

  assert.deepEqual(rankings.map(post => post.title), ['Ranking A', 'Ranking B']);

  const manyPosts = Array.from({ length: 20 }, (_, index) => ({ title: `Article ${index + 1}` }));
  assert.equal(getBlogArticlePage(manyPosts, 1, 9).length, 9);
  assert.deepEqual(getBlogArticlePage(manyPosts, 2, 9).map(post => post.title), [
    'Article 10', 'Article 11', 'Article 12', 'Article 13', 'Article 14',
    'Article 15', 'Article 16', 'Article 17', 'Article 18',
  ]);
  assert.deepEqual(getBlogArticlePage(manyPosts, 3, 9).map(post => post.title), ['Article 19', 'Article 20']);
});
