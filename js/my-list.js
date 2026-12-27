import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  where,
} from 'firebase/firestore';
import { getArticlePath, getArticleSlug, isValidArticleSlug } from './article-url.js';
import { getArticleCategories } from './article-editor-fields.js';
import { auth } from './auth-init.js';
import { db, isConfigured } from './firebase-init.js';

const MY_LIST_STORAGE_KEY = 'animoro_my_list';
const PENDING_MY_LIST_ERROR_KEY = 'animoro_pending_my_list_error';
const FAVORITES_STORAGE_PREFIX = 'animoro_favorites_';
const ARTICLE_BOOKMARKS_STORAGE_KEY = 'animoro_article_bookmarks';
const ARTICLE_COLLECTIONS = {
  anime: 'myList',
  articles: 'savedArticles',
  favourites: 'favorites',
  readLater: 'readLater',
  history: 'readingHistory',
};
const articleActionState = new Map();
const favoriteStateCache = new Map();

export function getListStorageKey(uid = auth?.currentUser?.uid) {
  return uid ? `animoro_my_list_${uid}` : MY_LIST_STORAGE_KEY;
}

function getBrowserStorage(storageName) {
  return typeof window === 'undefined' ? null : window[storageName];
}

function readStoredList(key) {
  try {
    const stored = getBrowserStorage('localStorage')?.getItem(key);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    return parsed.filter(item => {
      const itemKey = getListKey(item);
      if (seen.has(itemKey)) return false;
      seen.add(itemKey);
      return true;
    });
  } catch (error) {
    console.warn('Could not read Animoro My List from localStorage:', error);
    return [];
  }
}

export function getMyList() {
  return readStoredList(getListStorageKey());
}

export function saveMyList(items, uid = auth?.currentUser?.uid) {
  try {
    getBrowserStorage('localStorage')?.setItem(getListStorageKey(uid), JSON.stringify(items));
  } catch (error) {
    console.warn('Could not update the Animoro My List cache:', error);
  }
}

export function getPendingMyListItem() {
  try {
    const raw = getBrowserStorage('sessionStorage')?.getItem('animoro_pending_my_list_item');
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Could not restore pending My List item:', error);
    return null;
  }
}

export function queuePendingMyListItem(item) {
  if (!item) return null;
  getBrowserStorage('sessionStorage')?.setItem('animoro_pending_my_list_item', JSON.stringify(item));
  return item;
}

export function clearPendingMyListItem() {
  getBrowserStorage('sessionStorage')?.removeItem('animoro_pending_my_list_item');
}

export function rememberPendingMyListActionError(error) {
  try {
    getBrowserStorage('sessionStorage')?.setItem(PENDING_MY_LIST_ERROR_KEY, error?.code || 'unknown');
  } catch (storageError) {
    console.error('Could not save the pending My List error for the destination page:', storageError);
  }
}

export function consumePendingMyListActionError() {
  try {
    const storage = getBrowserStorage('sessionStorage');
    const code = storage?.getItem(PENDING_MY_LIST_ERROR_KEY);
    storage?.removeItem(PENDING_MY_LIST_ERROR_KEY);
    return code;
  } catch (error) {
    console.error('Could not read the pending My List error:', error);
    return null;
  }
}

async function resolveAuthenticatedUser(user) {
  if (auth) await auth.authStateReady();
  const currentUser = auth?.currentUser || null;
  if (user && currentUser && user.uid !== currentUser.uid) {
    const error = new Error('The signed-in account changed before the library operation completed.');
    error.code = 'auth/user-mismatch';
    throw error;
  }
  return currentUser || (!auth ? user || null : null);
}

function requireFirestore(user) {
  if (!user) {
    const error = new Error('Sign in before updating your personal library.');
    error.code = 'auth/no-current-user';
    throw error;
  }
  if (!isConfigured || !db) {
    const error = new Error('Firebase is unavailable. Please try again later.');
    error.code = 'firebase/not-configured';
    throw error;
  }
}

function dispatchLibraryChange(detail = {}) {
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('animoro-library-change', { detail }));
  }
}

export function getListKey(item) {
  const rawSlug = item?.slug || item?.id || item?.title || 'item';
  const slug = String(rawSlug).replace(/\//g, '-');
  const kind = item?.kind || 'anime';
  return `${kind}:${slug}`;
}

export function buildListRecord(item) {
  const kind = item?.kind || 'anime';
  const slug = item?.slug || item?.id || item?.title || 'item';
  const malId = ['anime', 'upcoming'].includes(kind)
    ? Number(item?.malId || String(slug).match(/--([1-9]\d*)$/)?.[1])
    : Number(item?.malId);
  return {
    kind,
    slug: String(slug),
    malId: Number.isInteger(malId) && malId > 0 ? malId : null,
    title: typeof item?.title === 'string' && item.title.trim() ? item.title.trim() : 'Untitled',
    coverImage: typeof (item?.coverImage || item?.poster) === 'string' ? item.coverImage || item.poster : '',
    genres: Array.isArray(item?.genres) ? item.genres.filter(value => typeof value === 'string').slice(0, 20) : [],
    releaseYear: String(item?.releaseYear || item?.startDate?.year || item?.year || ''),
    rating: item?.rating ?? item?.score ?? '',
    type: String(item?.type || item?.releaseType || ''),
  };
}

function buildListDocumentPayload(item) {
  return {
    animeId: item.slug,
    kind: item.kind,
    title: item.title,
    slug: item.slug,
    malId: item.malId || null,
    coverImage: item.coverImage || '',
    genres: item.genres || [],
    releaseYear: item.releaseYear || '',
    type: item.type || '',
    rating: item.rating ?? '',
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function isInMyList(item) {
  const key = getListKey(item);
  return getMyList().some(entry => getListKey(entry) === key);
}

export function migrateGuestListToUser(uid) {
  if (!uid) return [];
  const localStorage = getBrowserStorage('localStorage');
  const guestList = readStoredList(MY_LIST_STORAGE_KEY);
  if (!guestList.length) return readStoredList(getListStorageKey(uid));
  const userKey = getListStorageKey(uid);
  const userList = readStoredList(userKey);
  const merged = [...userList, ...guestList].filter((item, index, items) => {
    const key = getListKey(item);
    return items.findIndex(entry => getListKey(entry) === key) === index;
  });
  localStorage?.setItem(userKey, JSON.stringify(merged));
  localStorage?.removeItem(MY_LIST_STORAGE_KEY);
  return merged;
}

function recordFromDocument(document, collectionKey) {
  const data = document.data();
  if (data.kind === 'article') {
    return {
      ...buildArticleRecord(data),
      id: document.id,
      collection: collectionKey,
      addedAt: data.addedAt,
      updatedAt: data.updatedAt,
      lastOpenedAt: data.lastOpenedAt,
      publishedAt: data.publishedAt || '',
    };
  }
  return {
    ...buildListRecord({
      ...data,
      slug: data.animeId || data.slug || document.id,
      kind: data.kind || 'anime',
    }),
    id: document.id,
    collection: collectionKey,
    addedAt: data.addedAt,
    updatedAt: data.updatedAt,
  };
}

export async function readUserList(user) {
  user = await resolveAuthenticatedUser(user);
  requireFirestore(user);
  const snapshot = await getDocs(collection(db, 'users', user.uid, 'myList'));
  const items = snapshot.docs.map(document => recordFromDocument(document, 'anime'));
  saveMyList(items, user.uid);
  return items;
}

export async function applyPendingMyListAction(user) {
  const pending = getPendingMyListItem();
  if (!pending) return null;
  user = await resolveAuthenticatedUser(user);
  requireFirestore(user);

  const record = buildListRecord(pending);
  const key = getListKey(record);
  const itemRef = doc(db, 'users', user.uid, 'myList', key);
  const snapshot = await getDoc(itemRef);
  const cachedList = getMyList();
  const next = cachedList.some(item => getListKey(item) === key)
    ? cachedList
    : [...cachedList, record];
  if (!snapshot.exists()) await setDoc(itemRef, buildListDocumentPayload(record));
  saveMyList(next, user.uid);
  clearPendingMyListItem();
  return next;
}

export async function toggleMyList(item) {
  const user = await resolveAuthenticatedUser();
  requireFirestore(user);
  const record = buildListRecord(item);
  const key = getListKey(record);
  const itemRef = doc(db, 'users', user.uid, 'myList', key);
  const exists = (await getDoc(itemRef)).exists();
  if (exists) await deleteDoc(itemRef);
  else await setDoc(itemRef, buildListDocumentPayload(record));

  const list = getMyList().filter(entry => getListKey(entry) !== key);
  const nextList = exists ? list : [...list, record];
  saveMyList(nextList, user.uid);
  dispatchLibraryChange({ kind: 'anime', key, saved: !exists });
  return { exists: !exists, list: nextList };
}

export async function removeFromMyList(item) {
  const user = await resolveAuthenticatedUser();
  requireFirestore(user);
  const key = getListKey(item);
  await deleteDoc(doc(db, 'users', user.uid, 'myList', key));
  const list = getMyList().filter(entry => getListKey(entry) !== key);
  saveMyList(list, user.uid);
  dispatchLibraryChange({ kind: 'anime', key, saved: false });
  return list;
}

export function getMyListActionErrorMessage(error) {
  const code = typeof error === 'string' ? error : error?.code;
  if (code === 'auth/no-current-user') return 'Please sign in to save items to your library.';
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return 'You do not have permission to modify this library.';
  }
  if (['unavailable', 'deadline-exceeded', 'network-request-failed', 'auth/network-request-failed'].includes(code)) {
    return 'Network error. Check your connection and try again.';
  }
  if (code === 'firebase/not-configured') return 'Saving is unavailable right now. Please try again later.';
  return 'Unable to update your library. Please try again.';
}

export function showPendingMyListActionNotice(target, onSuccess = () => {}) {
  const errorCode = consumePendingMyListActionError();
  if (!target || !errorCode || typeof document === 'undefined') return;

  const notice = document.createElement('div');
  notice.className = 'empty-state';
  notice.setAttribute('role', 'alert');
  notice.style.cssText = 'margin:0 0 24px;';
  const message = document.createElement('p');
  message.className = 'empty-state-desc';
  message.textContent = getMyListActionErrorMessage(errorCode);
  const retryButton = document.createElement('button');
  retryButton.type = 'button';
  retryButton.className = 'btn-cta';
  retryButton.style.marginTop = '16px';
  retryButton.textContent = 'Retry save';
  retryButton.addEventListener('click', async () => {
    retryButton.disabled = true;
    retryButton.setAttribute('aria-busy', 'true');
    retryButton.textContent = 'Saving…';
    try {
      const list = await applyPendingMyListAction();
      message.textContent = 'Anime saved to My Anime.';
      notice.setAttribute('role', 'status');
      retryButton.remove();
      await onSuccess(list);
    } catch (error) {
      console.error('Could not retry the pending My List action:', error);
      message.textContent = getMyListActionErrorMessage(error);
    } finally {
      if (retryButton.isConnected) {
        retryButton.disabled = false;
        retryButton.removeAttribute('aria-busy');
        retryButton.textContent = 'Retry save';
      }
    }
  });
  notice.append(message, retryButton);
  target.insertAdjacentElement('beforebegin', notice);
}

export function redirectToLoginForPendingAction(item) {
  queuePendingMyListItem(item);
  const redirect = encodeURIComponent(`${window.location.pathname}${window.location.search}` || '/');
  window.location.href = `/login.html?redirect=${redirect}`;
}

export function attachMyListToggle(button, item, options = {}) {
  if (!button) return;
  button.type = 'button';
  let status = null;
  const render = typeof options.render === 'function'
    ? options.render
    : (target, state) => {
      target.textContent = state === 'saving' ? 'Saving…'
        : state === 'removing' ? 'Removing…'
          : state === 'in' ? '✓ In My Anime' : '＋ Add to My Anime';
    };
  const syncButton = () => {
    const inList = isInMyList(item);
    button.classList.toggle('is-active', inList);
    render(button, inList ? 'in' : 'out');
    button.setAttribute('aria-pressed', String(inList));
    button.dataset.myListState = String(inList);
  };
  const setStatus = message => {
    if (typeof options.onError === 'function') {
      options.onError(message);
      return;
    }
    if (!status) {
      status = document.createElement('span');
      status.className = 'my-list-action-status';
      status.setAttribute('role', 'status');
      status.setAttribute('aria-live', 'polite');
      button.insertAdjacentElement('afterend', status);
    }
    status.textContent = message;
  };
  syncButton();
  if (typeof document !== 'undefined') document.addEventListener('animoro-my-list-change', syncButton);
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    const wasInList = button.dataset.myListState === 'true';
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    render(button, wasInList ? 'removing' : 'saving');
    if (status) status.textContent = '';
    try {
      const result = await toggleMyList(item);
      syncButton();
      options.onChange?.(result.exists);
      if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('animoro-my-list-change', {
          detail: { item, inList: result.exists, list: result.list },
        }));
      }
    } catch (error) {
      console.error('Could not update the authenticated My List:', error);
      syncButton();
      setStatus(getMyListActionErrorMessage(error));
      if (error?.code === 'auth/no-current-user') redirectToLoginForPendingAction(item);
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
}

function readFavoriteCache(uid) {
  try {
    const storage = getBrowserStorage('localStorage');
    const parsed = JSON.parse(storage?.getItem(`${FAVORITES_STORAGE_PREFIX}${uid || 'guest'}`) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('Could not read the Animoro favourites cache:', error);
    return [];
  }
}

function writeFavoriteCache(uid, items) {
  try {
    getBrowserStorage('localStorage')?.setItem(`${FAVORITES_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(items));
  } catch (error) {
    console.warn('Could not update the Animoro favourites cache:', error);
  }
}

export function getFavorites() {
  return readFavoriteCache(auth?.currentUser?.uid);
}

export function isFavorite(item) {
  const key = getListKey(item);
  return getFavorites().some(entry => getListKey(entry) === key);
}

export async function readFavorites(user) {
  user = await resolveAuthenticatedUser(user);
  requireFirestore(user);
  const snapshot = await getDocs(collection(db, 'users', user.uid, 'favorites'));
  const items = snapshot.docs.map(document => recordFromDocument(document, 'favourites'));
  writeFavoriteCache(user.uid, items);
  items.forEach(item => favoriteStateCache.set(`${user.uid}:${getListKey(item)}`, true));
  return items;
}

export async function getFavoriteState(item) {
  const user = await resolveAuthenticatedUser();
  if (!user) return false;
  requireFirestore(user);
  const record = item?.kind === 'article' ? buildArticleRecord(item) : buildListRecord(item);
  const cacheKey = `${user.uid}:${getListKey(record)}`;
  if (favoriteStateCache.has(cacheKey)) return favoriteStateCache.get(cacheKey);
  const exists = (await getDoc(doc(db, 'users', user.uid, 'favorites', getListKey(record)))).exists();
  favoriteStateCache.set(cacheKey, exists);
  return exists;
}

export function buildArticleRecord(post) {
  const slug = getArticleSlug(post);
  return {
    kind: 'article',
    slug,
    title: typeof post?.title === 'string' && post.title.trim() ? post.title.trim() : 'Untitled article',
    path: getArticlePath({ slug }),
    coverImage: typeof post?.coverImage === 'string' ? post.coverImage : '',
    excerpt: typeof post?.excerpt === 'string' ? post.excerpt.slice(0, 500) : '',
    categories: getArticleCategories(post).slice(0, 10),
    readingTime: Number.isFinite(Number(post?.readingTime)) && Number(post.readingTime) > 0
      ? Math.min(600, Math.round(Number(post.readingTime)))
      : 0,
    publishedAt: articleDate(post?.publishedAt),
  };
}

function articleDate(value) {
  if (!value) return '';
  const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function buildArticleDocumentPayload(article) {
  return {
    kind: 'article',
    slug: article.slug,
    title: article.title,
    path: article.path,
    coverImage: article.coverImage,
    excerpt: article.excerpt,
    categories: article.categories,
    readingTime: article.readingTime,
    publishedAt: article.publishedAt,
  };
}

export async function toggleFavorite(item) {
  const user = await resolveAuthenticatedUser();
  requireFirestore(user);
  const record = item?.kind === 'article' ? buildArticleRecord(item) : buildListRecord(item);
  const key = getListKey(record);
  const ref = doc(db, 'users', user.uid, 'favorites', key);
  const exists = (await getDoc(ref)).exists();
  if (exists) {
    await deleteDoc(ref);
  } else {
    await setDoc(ref, {
      ...record,
      addedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  const current = readFavoriteCache(user.uid).filter(entry => getListKey(entry) !== key);
  const next = exists ? current : [...current, record];
  writeFavoriteCache(user.uid, next);
  favoriteStateCache.set(`${user.uid}:${key}`, !exists);
  articleActionState.delete(`${user.uid}:${record.slug}`);
  dispatchLibraryChange({ kind: 'favorite', key, favorite: !exists });
  if (typeof document !== 'undefined') {
    document.dispatchEvent(new CustomEvent('animoro-favorites-change', {
      detail: { item: record, favorite: !exists, list: next },
    }));
  }
  return { favorite: !exists, list: next };
}

function collectionNameFor(key) {
  const name = ARTICLE_COLLECTIONS[key];
  if (!name) throw new Error(`Unknown library collection: ${key}`);
  return name;
}

export async function getLibraryCounts(user) {
  user = await resolveAuthenticatedUser(user);
  requireFirestore(user);
  const root = ['users', user.uid];
  const myListRef = collection(db, ...root, 'myList');
  const [animeTotal, comics, articles, favourites, readLater, history] = await Promise.all([
    getCountFromServer(myListRef),
    getCountFromServer(query(myListRef, where('kind', '==', 'comic'))),
    getCountFromServer(collection(db, ...root, 'savedArticles')),
    getCountFromServer(collection(db, ...root, 'favorites')),
    getCountFromServer(collection(db, ...root, 'readLater')),
    getCountFromServer(collection(db, ...root, 'readingHistory')),
  ]);
  const comicCount = comics.data().count;
  return {
    anime: Math.max(0, animeTotal.data().count - comicCount),
    comics: comicCount,
    articles: articles.data().count,
    favourites: favourites.data().count,
    readLater: readLater.data().count,
    history: history.data().count,
  };
}

function getPageOrder(collectionKey, sort) {
  if (sort === 'alphabetical') return ['title', 'asc'];
  if (sort === 'publication-date' && collectionKey === 'articles') return ['publishedAt', 'desc'];
  if (sort === 'recent-updated') {
    return [collectionKey === 'favourites' ? 'addedAt'
      : collectionKey === 'history' ? 'lastOpenedAt'
        : 'updatedAt', 'desc'];
  }
  return [collectionKey === 'history' ? 'lastOpenedAt' : 'addedAt', 'desc'];
}

export async function readLibraryPage(user, collectionKey, {
  sort = 'recent-added',
  cursor = null,
  pageSize = 40,
} = {}) {
  user = await resolveAuthenticatedUser(user);
  requireFirestore(user);
  const ref = collection(db, 'users', user.uid, collectionNameFor(collectionKey));
  const [field, direction] = getPageOrder(collectionKey, sort);
  const constraints = [orderBy(field, direction)];
  if (cursor) constraints.push(startAfter(cursor));
  constraints.push(limit(Math.min(100, Math.max(1, pageSize))));
  const snapshot = await getDocs(query(ref, ...constraints));
  return {
    items: snapshot.docs.map(document => recordFromDocument(document, collectionKey)),
    cursor: snapshot.docs.at(-1) || null,
    hasMore: snapshot.size === Math.min(100, Math.max(1, pageSize)),
  };
}

export async function readAllLibraryItems(user, collectionKey, pageSize = 100) {
  user = await resolveAuthenticatedUser(user);
  requireFirestore(user);
  const ref = collection(db, 'users', user.uid, collectionNameFor(collectionKey));
  const items = [];
  let cursor = null;
  while (true) {
    const constraints = [orderBy('title', 'asc')];
    if (cursor) constraints.push(startAfter(cursor));
    constraints.push(limit(Math.min(100, Math.max(1, pageSize))));
    const snapshot = await getDocs(query(ref, ...constraints));
    items.push(...snapshot.docs.map(document => recordFromDocument(document, collectionKey)));
    if (snapshot.size < Math.min(100, Math.max(1, pageSize))) break;
    cursor = snapshot.docs.at(-1);
  }
  return items;
}

async function readArticleStateForUser(user, article) {
  const [saved, readLater, favorite] = await Promise.all([
    getDoc(doc(db, 'users', user.uid, 'savedArticles', article.slug)),
    getDoc(doc(db, 'users', user.uid, 'readLater', article.slug)),
    getDoc(doc(db, 'users', user.uid, 'favorites', getListKey(article))),
  ]);
  return { saved: saved.exists(), readLater: readLater.exists(), favorite: favorite.exists() };
}

export async function getArticleLibraryState(post) {
  const user = await resolveAuthenticatedUser();
  if (!user) return { saved: false, readLater: false, favorite: false };
  requireFirestore(user);
  const article = buildArticleRecord(post);
  const cacheKey = `${user.uid}:${article.slug}`;
  if (!articleActionState.has(cacheKey)) {
    articleActionState.set(cacheKey, readArticleStateForUser(user, article).catch(error => {
      articleActionState.delete(cacheKey);
      throw error;
    }));
  }
  return articleActionState.get(cacheKey);
}

export async function getArticleBookmarkState(post) {
  const user = await resolveAuthenticatedUser();
  if (!user) return false;
  requireFirestore(user);
  const article = buildArticleRecord(post);
  return (await getDoc(doc(db, 'users', user.uid, 'savedArticles', article.slug))).exists();
}

async function writeArticleCollection(user, collectionKey, article, currentlyActive) {
  const ref = doc(db, 'users', user.uid, collectionNameFor(collectionKey), article.slug);
  if (currentlyActive) {
    await deleteDoc(ref);
    return false;
  }
  await setDoc(ref, {
    ...buildArticleDocumentPayload(article),
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return true;
}

export async function toggleArticleLibraryAction(post, action) {
  const user = await resolveAuthenticatedUser();
  requireFirestore(user);
  const article = buildArticleRecord(post);
  if (action === 'favorite') {
    const current = await getArticleLibraryState(article);
    const result = await toggleFavorite(article);
    const cacheKey = `${user.uid}:${article.slug}`;
    articleActionState.set(cacheKey, Promise.resolve({ ...current, favorite: result.favorite }));
    return result.favorite;
  }
  const collectionKey = action === 'saved' ? 'articles'
    : action === 'readLater' ? 'readLater'
      : null;
  if (!collectionKey) throw new Error(`Unknown article library action: ${action}`);
  const current = await getArticleLibraryState(article);
  const added = await writeArticleCollection(user, collectionKey, article, current[action]);
  const cacheKey = `${user.uid}:${article.slug}`;
  articleActionState.set(cacheKey, Promise.resolve({
    ...current,
    [action]: added,
  }));
  dispatchLibraryChange({ kind: 'article', slug: article.slug, action, saved: added });
  return added;
}

export async function markArticleAsRead(post) {
  const user = await resolveAuthenticatedUser();
  requireFirestore(user);
  const article = buildArticleRecord(post);
  const historyRef = doc(db, 'users', user.uid, 'readingHistory', article.slug);
  const readLaterRef = doc(db, 'users', user.uid, 'readLater', article.slug);
  const [history, readLater] = await Promise.all([getDoc(historyRef), getDoc(readLaterRef)]);
  const payload = {
    ...buildArticleDocumentPayload(article),
    addedAt: history.exists() ? history.data().addedAt : serverTimestamp(),
    lastOpenedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(historyRef, payload);
  if (readLater.exists()) await deleteDoc(readLaterRef);
  const cacheKey = `${user.uid}:${article.slug}`;
  const current = await getArticleLibraryState(article);
  articleActionState.set(cacheKey, Promise.resolve({ ...current, readLater: false }));
  dispatchLibraryChange({ kind: 'article', slug: article.slug, action: 'read', saved: true });
}

export async function trackArticleOpened(post) {
  const user = await resolveAuthenticatedUser();
  if (!user) return false;
  requireFirestore(user);
  const article = buildArticleRecord(post);
  const historyRef = doc(db, 'users', user.uid, 'readingHistory', article.slug);
  const current = await getDoc(historyRef);
  await setDoc(historyRef, {
    ...buildArticleDocumentPayload(article),
    addedAt: current.exists() ? current.data().addedAt : serverTimestamp(),
    lastOpenedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  dispatchLibraryChange({ kind: 'article', slug: article.slug, action: 'opened', saved: true });
  return true;
}

export async function migrateLocalArticleBookmarks(user) {
  user = await resolveAuthenticatedUser(user);
  requireFirestore(user);
  const storage = getBrowserStorage('localStorage');
  const raw = storage?.getItem(ARTICLE_BOOKMARKS_STORAGE_KEY);
  if (!raw) return { migrated: 0, remaining: 0 };
  const oldBookmarks = JSON.parse(raw);
  if (!Array.isArray(oldBookmarks)) throw new TypeError('Saved article data is not a list.');
  let migrated = 0;
  const remaining = [];
  for (const bookmark of oldBookmarks) {
    if (!isValidArticleSlug(bookmark?.slug) || typeof bookmark?.title !== 'string' || !bookmark.title.trim()) {
      remaining.push(bookmark);
      continue;
    }
    const article = buildArticleRecord(bookmark);
    const ref = doc(db, 'users', user.uid, 'savedArticles', article.slug);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...buildArticleDocumentPayload(article),
        addedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    migrated += 1;
  }
  if (remaining.length) storage?.setItem(ARTICLE_BOOKMARKS_STORAGE_KEY, JSON.stringify(remaining));
  else storage?.removeItem(ARTICLE_BOOKMARKS_STORAGE_KEY);
  return { migrated, remaining: remaining.length };
}

function setArticleActionButton(button, action, active) {
  const labels = {
    saved: active ? 'Remove saved article' : 'Save article',
    readLater: active ? 'Remove from Read Later' : 'Add to Read Later',
    favorite: active ? 'Remove from favourites' : 'Add to favourites',
  };
  const text = {
    saved: active ? 'Saved' : 'Save',
    readLater: active ? 'In Read Later' : 'Read Later',
    favorite: active ? 'Favourited' : 'Favourite',
  };
  button.setAttribute('aria-pressed', String(active));
  button.setAttribute('aria-label', labels[action]);
  const label = button.querySelector('[data-article-action-label]');
  if (label) label.textContent = text[action];
  else button.textContent = text[action];
}

function setActionStatus(status, message, needsLogin = false) {
  if (!status) return;
  status.replaceChildren(document.createTextNode(message));
  if (needsLogin) {
    status.append(' ');
    const link = document.createElement('a');
    link.href = `/login.html?redirect=${encodeURIComponent(`${window.location.pathname}${window.location.search}`)}`;
    link.textContent = 'Log in';
    status.append(link);
  }
  status.hidden = false;
}

export function attachArticleBookmark(button, article) {
  if (!button) return;
  const status = button.closest('.card-footer, .article-actions')?.parentElement
    ?.querySelector('[data-article-action-status]') || null;
  const sync = async () => {
    try {
      setArticleActionButton(button, 'saved', await getArticleBookmarkState(article));
    } catch (error) {
      console.error('Could not load saved article state:', error);
      setActionStatus(status, 'Saved article status is unavailable.');
    }
  };
  void sync();
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      const saved = await toggleArticleLibraryAction(article, 'saved');
      setArticleActionButton(button, 'saved', saved);
      if (status) status.hidden = true;
    } catch (error) {
      console.error('Could not update saved article:', error);
      setActionStatus(status, error?.code === 'auth/no-current-user'
        ? 'Sign in to save this article.' : getMyListActionErrorMessage(error),
      error?.code === 'auth/no-current-user');
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
}

export function attachArticleLibraryActions(container, article) {
  if (!container) return;
  const buttons = [...container.querySelectorAll('[data-article-library-action]')];
  if (!buttons.length) return;
  const status = container.querySelector('[data-article-action-status]');
  const sync = async () => {
    try {
      const state = await getArticleLibraryState(article);
      buttons.forEach(button => setArticleActionButton(button, button.dataset.articleLibraryAction, state[button.dataset.articleLibraryAction]));
    } catch (error) {
      console.error('Could not load article library state:', error);
      setActionStatus(status, 'Article library status is unavailable.');
    }
  };
  void sync();
  buttons.forEach(button => button.addEventListener('click', async () => {
    if (button.disabled) return;
    const action = button.dataset.articleLibraryAction;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await toggleArticleLibraryAction(article, action);
      const nextState = await getArticleLibraryState(article);
      buttons.forEach(target => {
        const targetAction = target.dataset.articleLibraryAction;
        setArticleActionButton(target, targetAction, nextState[targetAction]);
      });
      if (status) status.hidden = true;
    } catch (error) {
      console.error(`Could not update article ${action} state:`, error);
      setActionStatus(status, error?.code === 'auth/no-current-user'
        ? 'Sign in to update your article library.' : getMyListActionErrorMessage(error),
      error?.code === 'auth/no-current-user');
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }));
}

if (auth && isConfigured && typeof document !== 'undefined' &&
    !['/my-list', '/my-list.html', '/account.html', '/profile'].includes(window.location.pathname)) {
  auth.authStateReady().then(async () => {
    if (!auth.currentUser) return;
    if (getPendingMyListItem()) {
      try {
        const list = await applyPendingMyListAction(auth.currentUser);
        document.dispatchEvent(new CustomEvent('animoro-my-list-change', { detail: { list } }));
      } catch (error) {
        rememberPendingMyListActionError(error);
        console.error('Could not complete the pending My List action after sign-in:', error);
      }
    }
    const list = await readUserList(auth.currentUser);
    document.dispatchEvent(new CustomEvent('animoro-my-list-change', { detail: { list } }));
  }).catch(error => {
    console.warn('Initial My List sync failed:', error);
  });
}
