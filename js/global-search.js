import { getAnimeDirectory } from './anime-api.js';
import { getArticleCategories } from './article-editor-fields.js';
import { getArticlePath } from './article-url.js';
import { getAnimePath } from './anime-url.js';
import {
  normalizeArticleSearchText,
  scoreArticleSearch,
} from './article-search.js';

let articleIndexPromise = null;
let articleIndex = [];

function isPublishedArticle(post) {
  return post?.status === 'published' &&
    post.deleted !== true &&
    post.isDeleted !== true &&
    post.deletedAt == null &&
    post.private !== true &&
    post.isPrivate !== true &&
    post.visibility !== 'draft' &&
    post.visibility !== 'private';
}

export async function loadGlobalArticleIndex() {
  if (articleIndexPromise) return articleIndexPromise;
  articleIndexPromise = (async () => {
    const [{ db, isConfigured }, firestore] = await Promise.all([
      import('./firebase-init.js'),
      import('firebase/firestore'),
    ]);
    if (!isConfigured || !db) return [];
    const { collection, getDocs, limit, orderBy, query, startAfter, where } = firestore;
    const posts = [];
    let cursor = null;
    let usingFallback = false;
    let hasMore = true;

    while (hasMore && posts.length < 5000) {
      try {
        const constraints = [where('status', '==', 'published')];
        if (!usingFallback) constraints.push(orderBy('publishedAt', 'desc'));
        if (cursor) constraints.push(startAfter(cursor));
        constraints.push(limit(200));
        const snapshot = await getDocs(query(collection(db, 'posts'), ...constraints));
        const documents = snapshot.docs;
        if (!documents.length) break;
        documents.forEach(document => posts.push({ id: document.id, ...document.data() }));
        cursor = documents.at(-1) || cursor;
        hasMore = documents.length === 200;
      } catch (error) {
        if (!usingFallback) {
          usingFallback = true;
          cursor = null;
          continue;
        }
        console.warn('Could not complete the published article search index.', error);
        break;
      }
    }

    articleIndex = posts.filter(isPublishedArticle);
    return articleIndex;
  })();
  return articleIndexPromise;
}

export function getArticleSearchItems(queryText, limitCount = 8) {
  const normalized = normalizeArticleSearchText(queryText);
  if (!normalized) return [];
  return articleIndex
    .map(post => ({ post, score: scoreArticleSearch(post, normalized) }))
    .filter(entry => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limitCount)
    .map(({ post }) => ({
      id: post.id,
      post,
      title: post.title || 'Untitled article',
      type: 'ARTICLE',
      category: getArticleCategories(post)[0] || 'Article',
      href: getArticlePath(post),
      image: post.coverImage || '',
    }));
}

export async function searchGlobal(queryText, { animeLimit = 12, articleLimit = 8 } = {}) {
  const normalized = normalizeArticleSearchText(queryText);
  if (!normalized) return { anime: [], articles: [] };
  const [, animeResult] = await Promise.all([
    loadGlobalArticleIndex(),
    getAnimeDirectory({ query: queryText, limit: animeLimit, orderBy: 'popularity' })
      .catch(error => {
        console.warn('Anime search suggestions unavailable.', error);
        return { items: [] };
      }),
  ]);
  const anime = (animeResult.items || [])
    .filter(anime => {
      const searchable = [
        anime.title,
        anime.englishTitle,
        anime.japaneseTitle,
        anime.synopsis,
        ...(anime.alternativeTitles || []),
        ...(anime.genres || []),
      ].map(normalizeArticleSearchText).join(' ');
      return searchable.includes(normalized);
    })
    .map(anime => ({
      anime,
      title: anime.title || 'Untitled anime',
      type: 'ANIME',
      category: anime.type || 'Anime',
      rating: anime.rating,
      year: anime.releaseYear,
      href: getAnimePath(anime),
      image: anime.coverImage || anime.poster || '',
    }))
    .slice(0, animeLimit);

  return {
    anime,
    articles: getArticleSearchItems(normalized, articleLimit),
  };
}
