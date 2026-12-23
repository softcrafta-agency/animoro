import { getArticleCategories } from './article-editor-fields.js';

export const BLOG_CATEGORY_OPTIONS = [
  'Anime News',
  'Reviews',
  'Rankings',
  'Guides',
  'Recommendations',
  'Manga',
  'Seasonal Anime',
];

function normalizeCategory(value) {
  return typeof value === 'string'
    ? value.normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/[\s_-]+/g, ' ')
    : '';
}

export function normalizeBlogCategory(value) {
  const key = normalizeCategory(value);
  if (key === 'all') return 'all';
  return BLOG_CATEGORY_OPTIONS.find(category => normalizeCategory(category) === key) || '';
}

export function articleMatchesCategory(post, category) {
  if (category === 'all') return true;
  const key = normalizeCategory(category);
  return Boolean(key) && getArticleCategories(post)
    .some(value => normalizeCategory(value) === key);
}

function getTimestamp(value) {
  if (value && typeof value.toDate === 'function') {
    value = value.toDate();
  }
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function getPublishedTimestamp(post) {
  return getTimestamp(post.publishedAt) ?? getTimestamp(post.createdAt);
}

export function sortBlogArticles(posts, sort) {
  return posts
    .map((post, index) => ({ post, index }))
    .sort((left, right) => {
      const a = left.post;
      const b = right.post;
      let difference = 0;

      if (sort === 'az' || sort === 'za') {
        difference = String(a.title || '').localeCompare(
          String(b.title || ''),
          'en',
          { sensitivity: 'base', numeric: true }
        );
        if (sort === 'za') difference *= -1;
      } else if (sort === 'popular') {
        difference = (Number(b.views) || 0) - (Number(a.views) || 0);
      } else {
        const aTime = getPublishedTimestamp(a);
        const bTime = getPublishedTimestamp(b);
        if (aTime === null && bTime !== null) return 1;
        if (bTime === null && aTime !== null) return -1;
        if (aTime !== null && bTime !== null) {
          difference = sort === 'oldest' ? aTime - bTime : bTime - aTime;
        }
      }

      return difference || left.index - right.index;
    })
    .map(({ post }) => post);
}

export function getBlogArticlePage(posts, page, pageSize) {
  const start = Math.max(0, page - 1) * pageSize;
  return posts.slice(start, start + pageSize);
}
