import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { WATCH_STATUSES, normalizeWatchStatus, normalizeEpisodeCount } from './watch-status.js';
import { auth } from './auth-init.js';
import { db, isConfigured } from './firebase-init.js';

const MY_LIST_STORAGE_KEY = 'animoro_my_list';
const PENDING_MY_LIST_ERROR_KEY = 'animoro_pending_my_list_error';

export function getListStorageKey(uid = auth?.currentUser?.uid) {
  return uid ? `animoro_my_list_${uid}` : MY_LIST_STORAGE_KEY;
}

function readStoredList(key) {
  try {
    const stored = window.localStorage.getItem(key);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    return parsed.filter(item => {
      const keyValue = getListKey(item);
      if (seen.has(keyValue)) return false;
      seen.add(keyValue);
      return true;
    });
  } catch (error) {
    console.warn('Could not read Animoro My List from localStorage:', error);
    return [];
  }
}

export function getMyList() {
  const key = getListStorageKey();
  return readStoredList(key);
}

export function saveMyList(items, uid = auth?.currentUser?.uid) {
  window.localStorage.setItem(getListStorageKey(uid), JSON.stringify(items));
}

export function getPendingMyListItem() {
  try {
    const raw = window.sessionStorage.getItem('animoro_pending_my_list_item');
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn('Could not restore pending My List item:', error);
    return null;
  }
}

export function queuePendingMyListItem(item) {
  if (!item) return null;
  window.sessionStorage.setItem('animoro_pending_my_list_item', JSON.stringify(item));
  return item;
}

export function clearPendingMyListItem() {
  window.sessionStorage.removeItem('animoro_pending_my_list_item');
}

export function rememberPendingMyListActionError(error) {
  try {
    window.sessionStorage.setItem(PENDING_MY_LIST_ERROR_KEY, error?.code || 'unknown');
  } catch (storageError) {
    console.error('Could not save the pending My List error for the destination page:', storageError);
  }
}

export function consumePendingMyListActionError() {
  try {
    const code = window.sessionStorage.getItem(PENDING_MY_LIST_ERROR_KEY);
    window.sessionStorage.removeItem(PENDING_MY_LIST_ERROR_KEY);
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
    const error = new Error('The signed-in account changed before the list operation completed.');
    error.code = 'auth/user-mismatch';
    throw error;
  }
  return currentUser || (!auth ? user || null : null);
}

export async function applyPendingMyListAction(user) {
  const pending = getPendingMyListItem();
  if (!pending) return null;
  user = await resolveAuthenticatedUser(user);
  if (!user) return null;

  const record = buildListRecord(pending);
  const key = getListKey(record);
  if (!isConfigured || !db) {
    const error = new Error('Firebase is unavailable. Please try again later.');
    error.code = 'firebase/not-configured';
    throw error;
  }

  const itemRef = doc(db, 'users', user.uid, 'myList', key);
  const snapshot = await getDoc(itemRef);
  const cachedList = getMyList();
  const next = cachedList.some(item => getListKey(item) === key)
    ? cachedList
    : [...cachedList, record];

  if (!snapshot.exists()) await setDoc(itemRef, buildListDocumentPayload(record));
  saveMyList(next);
  clearPendingMyListItem();
  return next;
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
  const broadcast = item?.broadcast && typeof item.broadcast === 'object'
    ? {
      day: typeof item.broadcast.day === 'string' ? item.broadcast.day : '',
      time: typeof item.broadcast.time === 'string' ? item.broadcast.time : '',
      timezone: typeof item.broadcast.timezone === 'string' ? item.broadcast.timezone : '',
    }
    : null;
  return {
    kind,
    slug,
    malId: Number.isInteger(malId) && malId > 0 ? malId : null,
    title: item?.title || 'Untitled',
    coverImage: item?.coverImage || item?.poster || '',
    genres: Array.isArray(item?.genres) ? item.genres : [],
    releaseYear: item?.releaseYear || item?.startDate?.year || item?.year || '',
    rating: item?.rating ?? '',
    type: item?.type || item?.releaseType || '',
    season: item?.season || '',
    status: item?.status || '',
    releaseStatus: item?.releaseStatus || '',
    releaseDate: item?.releaseDate || '',
    releaseDatePrecision: item?.releaseDatePrecision || '',
    broadcast,
    featured: Boolean(item?.featured),
    shortDescription: item?.shortDescription || item?.synopsis || '',
    japaneseTitle: item?.japaneseTitle || '',
    originalTitle: item?.originalTitle || '',
    contentType: item?.contentType || '',
    countryName: item?.countryName || '',
    originalLanguageName: item?.originalLanguageName || '',
    tags: Array.isArray(item?.tags) ? item.tags : [],
    synopsis: item?.synopsis || item?.shortDescription || '',
    episodes: Number.isFinite(Number(item?.episodes)) && Number(item?.episodes) > 0 ? Number(item.episodes) : '',
    watchStatus: normalizeWatchStatus(item?.watchStatus),
    episodesWatched: normalizeEpisodeCount(item?.episodesWatched),
  };
}

export { WATCH_STATUSES, normalizeWatchStatus, normalizeEpisodeCount };

function buildListDocumentPayload(item) {
  return {
    animeId: item.slug,
    malId: item.malId || null,
    kind: item.kind,
    title: item.title,
    slug: item.slug,
    coverImage: item.coverImage || '',
    status: item.status || 'plan_to_watch',
    addedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    genres: item.genres || [],
    releaseYear: item.releaseYear || '',
    type: item.type || '',
    season: item.season || '',
    rating: item.rating ?? '',
    releaseDate: item.releaseDate || '',
    releaseDatePrecision: item.releaseDatePrecision || '',
    broadcast: item.broadcast || null,
    shortDescription: item.shortDescription || '',
    japaneseTitle: item.japaneseTitle || '',
    originalTitle: item.originalTitle || '',
    contentType: item.contentType || '',
    countryName: item.countryName || '',
    originalLanguageName: item.originalLanguageName || '',
    tags: item.tags || [],
    synopsis: item.synopsis || '',
    episodes: item.episodes || '',
    watchStatus: normalizeWatchStatus(item.watchStatus),
    episodesWatched: normalizeEpisodeCount(item.episodesWatched),
  };
}

export function isInMyList(item) {
  const list = getMyList();
  const key = getListKey(item);
  return list.some(entry => getListKey(entry) === key);
}

export function migrateGuestListToUser(uid) {
  if (!uid) return [];
  const guestList = readStoredList(MY_LIST_STORAGE_KEY);
  if (!guestList.length) return readStoredList(getListStorageKey(uid));
  const userKey = getListStorageKey(uid);
  const userList = readStoredList(userKey);
  const merged = [...userList, ...guestList].filter((item, index, items) => {
    const key = getListKey(item);
    return items.findIndex(entry => getListKey(entry) === key) === index;
  });
  window.localStorage.setItem(userKey, JSON.stringify(merged));
  window.localStorage.removeItem(MY_LIST_STORAGE_KEY);
  return merged;
}

export async function readUserList(user) {
  user = await resolveAuthenticatedUser(user);
  if (!user || !isConfigured || !db) {
    return getMyList();
  }

  try {
    const snapshot = await getDocs(collection(db, 'users', user.uid, 'myList'));
    const list = snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
    const normalized = list.map(item => ({
      ...buildListRecord({
        ...item,
        slug: item.animeId || item.slug || item.id,
        kind: item.kind || 'anime',
      }),
      status: item.status || '',
      addedAt: item.addedAt,
      updatedAt: item.updatedAt,
    }));
    saveMyList(normalized);
    return normalized;
  } catch (error) {
    console.warn('Could not read the authenticated My List from Firestore:', error);
    throw error;
  }
}

export async function writeUserList(user, items) {
  user = await resolveAuthenticatedUser(user);
  items = items || getMyList();
  if (!user || !isConfigured || !db) {
    saveMyList(items);
    return items;
  }

  const normalized = items
    .map(item => buildListRecord(item))
    .filter((item, index, list) => list.findIndex(candidate => getListKey(candidate) === getListKey(item)) === index);

  const current = await readUserList(user);
  const currentKeys = new Set(current.map(item => getListKey(item)));

  for (const item of normalized) {
    const documentId = getListKey(item);
    const payload = buildListDocumentPayload(item);
    if (!currentKeys.has(documentId)) {
      await setDoc(doc(db, 'users', user.uid, 'myList', documentId), payload);
    } else {
      await setDoc(doc(db, 'users', user.uid, 'myList', documentId), payload, { merge: true });
    }
  }

  const allIds = new Set(normalized.map(item => getListKey(item)));
  const existingDocs = await getDocs(collection(db, 'users', user.uid, 'myList'));
  for (const document of existingDocs.docs) {
    if (!allIds.has(document.id)) {
      await deleteDoc(doc(db, 'users', user.uid, 'myList', document.id));
    }
  }

  saveMyList(normalized);
  return normalized;
}

export async function toggleMyList(item) {
  const user = await resolveAuthenticatedUser();
  if (!user) {
    const error = new Error('Sign in before saving this title to your list.');
    error.code = 'auth/no-current-user';
    throw error;
  }

  if (!isConfigured || !db) {
    const error = new Error('Firebase is unavailable. Please try again later.');
    error.code = 'firebase/not-configured';
    throw error;
  }

  const record = buildListRecord(item);
  const documentId = getListKey(record);
  const itemRef = doc(db, 'users', user.uid, 'myList', documentId);
  const snapshot = await getDoc(itemRef);
  const list = getMyList();
  const exists = snapshot.exists();

  if (exists) {
    await deleteDoc(itemRef);
  } else {
    await setDoc(itemRef, buildListDocumentPayload(record));
  }

  const key = getListKey(record);
  const nextList = exists
    ? list.filter(entry => getListKey(entry) !== key)
    : [...list.filter(entry => getListKey(entry) !== key), record];
  saveMyList(nextList);
  return { exists: !exists, list: nextList };
}

export function getMyListActionErrorMessage(error) {
  const code = typeof error === 'string' ? error : error?.code;
  if (code === 'auth/no-current-user') {
    return 'Please sign in to save this title to your list.';
  }
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return 'You do not have permission to modify this list.';
  }
  if (['unavailable', 'deadline-exceeded', 'network-request-failed', 'auth/network-request-failed'].includes(code)) {
    return 'Network error. Check your connection and try again.';
  }
  if (code === 'firebase/not-configured') {
    return 'Saving is unavailable right now. Please try again later.';
  }
  return 'Unable to update your list. Please try again.';
}

export function showPendingMyListActionNotice(target, onSuccess = () => {}) {
  const errorCode = consumePendingMyListActionError();
  if (!target || !errorCode) return;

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
      message.textContent = 'Title saved to your list.';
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
          : state === 'in' ? '✓ In My List' : '＋ Add to My List';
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
      status.style.cssText = 'display:block;color:var(--text-muted);font-size:0.85rem;margin-top:6px;';
      button.insertAdjacentElement('afterend', status);
    }
    status.textContent = message;
  };

  syncButton();
  document.addEventListener('animoro-my-list-change', syncButton);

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
      if (typeof options.onChange === 'function') options.onChange(result.exists);
      document.dispatchEvent(new CustomEvent('animoro-my-list-change', {
        detail: { item, inList: result.exists, list: result.list }
      }));
    } catch (error) {
      console.error('Could not update the authenticated My List:', error);
      syncButton();
      setStatus(getMyListActionErrorMessage(error));
      if (error?.code === 'auth/no-current-user') {
        redirectToLoginForPendingAction(item);
      }
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
}

function notifyListChange(detail = {}) {
  document.dispatchEvent(new CustomEvent('animoro-my-list-change', { detail: { list: getMyList(), ...detail } }));
}

/**
 * Update watch status and/or episode progress for a saved title.
 * Writes only to users/{uid}/myList/{key}; Firestore rules restrict this path to its owner.
 */
export async function updateMyListEntry(item, changes = {}) {
  const user = await resolveAuthenticatedUser();
  if (!user) {
    const error = new Error('Sign in before updating your list.');
    error.code = 'auth/no-current-user';
    throw error;
  }
  if (!isConfigured || !db) {
    const error = new Error('Firebase is unavailable. Please try again later.');
    error.code = 'firebase/not-configured';
    throw error;
  }
  const record = buildListRecord(item);
  const key = getListKey(record);
  const totalEpisodes = Number(record.episodes) || 0;
  const patch = { updatedAt: serverTimestamp() };
  if (changes.watchStatus !== undefined) patch.watchStatus = normalizeWatchStatus(changes.watchStatus);
  if (changes.episodesWatched !== undefined) {
    patch.episodesWatched = normalizeEpisodeCount(changes.episodesWatched, totalEpisodes || 5000);
    if (totalEpisodes && patch.episodesWatched >= totalEpisodes && changes.watchStatus === undefined) {
      patch.watchStatus = 'completed';
    }
  }
  await setDoc(doc(db, 'users', user.uid, 'myList', key), patch, { merge: true });
  const list = getMyList().map(entry => getListKey(entry) === key
    ? { ...entry, ...('watchStatus' in patch ? { watchStatus: patch.watchStatus } : {}),
      ...('episodesWatched' in patch ? { episodesWatched: patch.episodesWatched } : {}) }
    : entry);
  saveMyList(list);
  notifyListChange({ item: record });
  return list.find(entry => getListKey(entry) === key) || null;
}

export async function removeFromMyList(item) {
  if (!isInMyList(item)) return getMyList();
  const result = await toggleMyList(item);
  notifyListChange({ item, inList: false });
  return result.list;
}

/* Favourites live in users/{uid}/favorites (owner-only in firestore.rules). */
const FAVORITES_STORAGE_PREFIX = 'animoro_favorites_';

function readFavoriteCache(uid) {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(`${FAVORITES_STORAGE_PREFIX}${uid || 'guest'}`) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFavoriteCache(uid, items) {
  try {
    window.localStorage.setItem(`${FAVORITES_STORAGE_PREFIX}${uid || 'guest'}`, JSON.stringify(items));
  } catch {
    // Storage is a convenience cache only.
  }
}

export function getFavorites() {
  return readFavoriteCache(auth?.currentUser?.uid);
}

export function isFavorite(item) {
  const key = getListKey(buildListRecord(item));
  return getFavorites().some(entry => getListKey(entry) === key);
}

export async function readFavorites(user) {
  user = await resolveAuthenticatedUser(user);
  if (!user || !isConfigured || !db) return [];
  const snapshot = await getDocs(collection(db, 'users', user.uid, 'favorites'));
  const items = snapshot.docs.map(document => buildListRecord({ ...document.data(), slug: document.data().slug || document.id }));
  writeFavoriteCache(user.uid, items);
  return items;
}

export async function toggleFavorite(item) {
  const user = await resolveAuthenticatedUser();
  if (!user) {
    const error = new Error('Sign in to save favourites.');
    error.code = 'auth/no-current-user';
    throw error;
  }
  if (!isConfigured || !db) {
    const error = new Error('Firebase is unavailable. Please try again later.');
    error.code = 'firebase/not-configured';
    throw error;
  }
  const record = buildListRecord(item);
  const key = getListKey(record);
  const ref = doc(db, 'users', user.uid, 'favorites', key);
  const exists = (await getDoc(ref)).exists();
  if (exists) {
    await deleteDoc(ref);
  } else {
    await setDoc(ref, {
      kind: record.kind, slug: record.slug, malId: record.malId, title: record.title,
      coverImage: record.coverImage, genres: record.genres, type: record.type,
      releaseYear: record.releaseYear, rating: record.rating, addedAt: serverTimestamp(),
    });
  }
  const current = readFavoriteCache(user.uid).filter(entry => getListKey(entry) !== key);
  const next = exists ? current : [...current, record];
  writeFavoriteCache(user.uid, next);
  document.dispatchEvent(new CustomEvent('animoro-favorites-change', { detail: { item: record, favorite: !exists, list: next } }));
  return { favorite: !exists, list: next };
}

if (auth && isConfigured) {
  auth.authStateReady().then(() => {
    if (auth.currentUser) {
      readUserList(auth.currentUser).then(list => {
        document.dispatchEvent(new CustomEvent('animoro-my-list-change', {
          detail: { list }
        }));
      }).catch(err => {
        console.warn('Initial list sync failed:', err);
      });
    }
  }).catch(err => {
    console.warn('Auth readiness check failed:', err);
  });
}
