import { getArticleCategories } from './article-editor-fields.js';
import { getArticlePath, isValidArticleSlug } from './article-url.js';

export function normalizeInternalLinks(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value.flatMap(link => {
    if (!link || typeof link !== 'object') return [];
    const slug = typeof link.slug === 'string' ? link.slug.trim() : '';
    if (!isValidArticleSlug(slug) || seen.has(slug)) return [];
    seen.add(slug);
    return [{
      slug,
      title: typeof link.title === 'string' ? link.title.trim().slice(0, 200) : '',
      anchorText: typeof link.anchorText === 'string' ? link.anchorText.trim().slice(0, 200) : '',
      path: getArticlePath({ slug }),
    }];
  });
}

function normalizeText(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[^a-z0-9]+/gi, ' ')
    .toLowerCase()
    .trim();
}

export function searchInternalLinkCandidates(posts, query = '') {
  const normalizedQuery = normalizeText(query);
  return posts.filter(post => {
    if (post.status !== 'published' || !isValidArticleSlug(post.slug)) return false;
    if (!normalizedQuery) return true;
    const searchable = normalizeText([
      post.title,
      post.animeTitle,
      ...getArticleCategories(post),
      post.authorName,
      ...(Array.isArray(post.tags) ? post.tags : []),
      ...(Array.isArray(post.keywords) ? post.keywords : []),
      ...(Array.isArray(post.secondaryKeywords) ? post.secondaryKeywords : []),
    ].join(' '));
    return searchable.includes(normalizedQuery);
  });
}

export function scoreRelatedArticle(currentPost, candidate) {
  if (candidate.status !== 'published' || candidate.slug === currentPost?.slug) return -1;
  const currentText = normalizeText(`${currentPost?.title || ''} ${currentPost?.content || ''}`);
  let score = 0;
  if (normalizeText(candidate.animeTitle) &&
      normalizeText(currentPost?.animeTitle) &&
      normalizeText(candidate.animeTitle) === normalizeText(currentPost.animeTitle)) score += 8;
  const sharedCategories = getArticleCategories(currentPost).filter(category =>
    getArticleCategories(candidate).some(candidateCategory =>
      normalizeText(candidateCategory) === normalizeText(category)
    ));
  score += sharedCategories.length * 4;
  const terms = normalizeText(candidate.title).split(' ').filter(word => word.length >= 4);
  terms.forEach(term => {
    if (` ${currentText} `.includes(` ${term} `)) score += 2;
  });
  const sharedTags = (Array.isArray(candidate.tags) ? candidate.tags : [])
    .filter(tag => (Array.isArray(currentPost?.tags) ? currentPost.tags : [])
      .some(currentTag => normalizeText(currentTag) === normalizeText(tag)));
  score += sharedTags.length * 3;
  return score;
}
