/**
 * Shared, cached access to published Animoro articles (Firestore `posts`).
 * Read-only; reuses the same public-visibility rules as the server renderers.
 */
import { getArticleCategories } from './article-editor-fields.js';

let runtimePromise = null;
let postsPromise = null;

export function getFirestoreRuntime() {
  if (!runtimePromise) {
    runtimePromise = Promise.all([import('firebase/firestore'), import('./firebase-init.js')])
      .then(([firestore, firebase]) => ({ ...firestore, ...firebase }))
      .catch(error => { runtimePromise = null; throw error; });
  }
  return runtimePromise;
}

export function isPublicPost(post) {
  return post?.status === 'published' &&
    post.deleted !== true && post.isDeleted !== true && post.deletedAt == null &&
    post.isPrivate !== true && post.private !== true &&
    post.isPublic !== false && post.public !== false;
}

export function requireConfiguredFirestore(runtime) {
  if (!runtime?.isConfigured || !runtime.db) {
    throw new Error('Firebase is not configured; published articles cannot be loaded.');
  }
  return runtime;
}

export function getPublishedTime(value) {
  const date = value?.toDate ? value.toDate() : new Date(value || 0);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

/** Latest published posts, newest first. One Firestore read shared across the page. */
export function loadPublishedPosts(max = 100) {
  if (!postsPromise) {
    postsPromise = (async () => {
      const fs = requireConfiguredFirestore(await getFirestoreRuntime());
      let snapshot;
      try {
        snapshot = await fs.getDocs(fs.query(fs.collection(fs.db, 'posts'), fs.where('status', '==', 'published'), fs.orderBy('publishedAt', 'desc'), fs.limit(max)));
      } catch (error) {
        console.warn('Ordered article query failed; sorting a limited published set locally.', error);
        snapshot = await fs.getDocs(fs.query(fs.collection(fs.db, 'posts'), fs.where('status', '==', 'published'), fs.limit(max)));
      }
      return snapshot.docs
        .map(document => ({ id: document.id, ...document.data() }))
        .filter(isPublicPost)
        .sort((a, b) => getPublishedTime(b.publishedAt) - getPublishedTime(a.publishedAt));
    })().catch(error => { postsPromise = null; throw error; });
  }
  return postsPromise;
}

export function postsInCategory(posts, category) {
  return posts.filter(post => getArticleCategories(post).includes(category));
}

/** Articles that mention an anime title in their title, tags, keywords or excerpt. */
export function postsAboutAnime(posts, anime, limit = 3) {
  const names = [anime?.title, ...(anime?.alternativeTitles || [])]
    .map(value => String(value || '').toLowerCase().trim())
    .filter(value => value.length >= 4);
  if (!names.length) return [];
  return posts.filter(post => {
    const haystack = [post.title, post.excerpt, ...(post.tags || []), ...(post.keywords || []), post.primaryKeyword]
      .map(value => String(value || '').toLowerCase()).join(' ');
    return names.some(name => haystack.includes(name));
  }).slice(0, limit);
}
