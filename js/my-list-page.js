import { watchAuthState } from './auth.js';
import { auth } from './auth-init.js';
import { isConfigured } from './firebase-init.js';
import {
  getFavoriteState,
  getFavorites,
  getLibraryCounts,
  getMyListActionErrorMessage,
  markArticleAsRead,
  migrateLocalArticleBookmarks,
  readAllLibraryItems,
  readLibraryPage,
  removeFromMyList,
  showPendingMyListActionNotice,
  toggleArticleLibraryAction,
  toggleFavorite,
} from './my-list.js';
import { getManhwaPath } from './manhwa-service.js';
import { MY_LIST_TABS, filterLibraryItems, getLibraryTabCounts, sortLibraryItems } from './my-list-core.js';
import { animeHref, debounce, el, formatScore, toast } from './components.js';
import { getArticlePath } from './article-url.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';

const $ = id => document.getElementById(id);
const AUTH_TIMEOUT_MS = 10000;
const PAGE_SIZE = 40;
const COLLECTIONS_BY_TAB = {
  all: ['anime', 'articles'],
  anime: ['anime'],
  articles: ['articles'],
  favourites: ['favourites'],
  'read-later': ['readLater'],
  history: ['history'],
};
const DEFAULT_COUNTS = {
  anime: 0,
  comics: 0,
  articles: 0,
  favourites: 0,
  readLater: 0,
  history: 0,
};

let userId = '';
let started = false;
let booting = false;
let counts = { ...DEFAULT_COUNTS };
let favorites = [];
const collections = new Map();
const view = { tab: 'all', type: 'all', query: '', sort: 'recent-added' };

function collectionState(key) {
  if (!collections.has(key)) {
    collections.set(key, {
      items: [],
      cursor: null,
      hasMore: true,
      loaded: false,
      loading: false,
      complete: false,
    });
  }
  return collections.get(key);
}

function clearCollectionData() {
  collections.clear();
  counts = { ...DEFAULT_COUNTS };
  favorites = [];
}

function stamp(value) {
  if (!value) return null;
  const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateLabel(value) {
  const date = stamp(value);
  return date ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}

function articleHref(item) {
  return getArticlePath({ slug: item.slug });
}

function itemHref(item) {
  if (item.kind === 'article') return articleHref(item);
  return item.kind === 'comic' ? getManhwaPath(item) : animeHref(item);
}

function currentCollectionKeys() {
  return COLLECTIONS_BY_TAB[view.tab] || COLLECTIONS_BY_TAB.all;
}

async function loadCollectionPage(key, { reset = false, size = PAGE_SIZE } = {}) {
  const state = collectionState(key);
  if (state.loading || (state.loaded && !reset)) return;
  if (reset) {
    state.items = [];
    state.cursor = null;
    state.hasMore = true;
    state.loaded = false;
    state.complete = false;
  }
  if (!state.hasMore) return;
  state.loading = true;
  try {
    const page = await readLibraryPage(auth.currentUser, key, {
      sort: view.sort,
      cursor: state.cursor,
      pageSize: size,
    });
    state.items.push(...page.items);
    state.cursor = page.cursor;
    state.hasMore = page.hasMore;
    state.loaded = true;
    if (key === 'favourites') favorites = state.items;
  } finally {
    state.loading = false;
  }
}

async function loadEntireCollection(key) {
  const state = collectionState(key);
  if (state.complete) return;
  state.loading = true;
  try {
    state.items = await readAllLibraryItems(auth.currentUser, key);
    state.cursor = null;
    state.hasMore = false;
    state.loaded = true;
    state.complete = true;
    if (key === 'favourites') favorites = state.items;
  } finally {
    state.loading = false;
  }
}

async function prepareView({ reset = false } = {}) {
  const keys = currentCollectionKeys();
  const needsAll = Boolean(view.query || view.type !== 'all' || view.sort !== 'recent-added');
  if (reset) {
    keys.forEach(key => {
      const state = collectionState(key);
      state.loaded = false;
      state.complete = false;
      state.items = [];
      state.cursor = null;
      state.hasMore = true;
    });
  }
  await Promise.all(keys.map(key => needsAll ? loadEntireCollection(key) : loadCollectionPage(key)));
}

function renderProfile(user) {
  const name = user.displayName || user.email?.split('@')[0] || 'Your library';
  const avatar = $('listAvatar');
  avatar.replaceChildren();
  if (/^https:\/\//.test(user.photoURL || '')) {
    const image = el('img', {
      src: getSafeImageUrl(user.photoURL, '/favicon.svg'),
      alt: '',
      width: 64,
      height: 64,
      loading: 'lazy',
      referrerpolicy: 'no-referrer',
    });
    image.addEventListener('error', () => { image.src = '/favicon.svg'; }, { once: true });
    avatar.append(image);
  } else {
    avatar.textContent = name.charAt(0).toUpperCase();
  }
  $('listName').textContent = name;
}

function renderStats() {
  $('listStats').replaceChildren(...[
    ['Saved Anime', counts.anime],
    ['Saved Articles', counts.articles],
    ['Favourite Items', counts.favourites],
    ['Articles Read', counts.history],
  ].map(([label, value]) => {
    const stat = el('div');
    stat.append(el('strong', { text: Number(value).toLocaleString() }), el('span', { text: label }));
    return stat;
  }));
}

function renderTabs() {
  const tabCounts = getLibraryTabCounts(counts);
  $('listTabs').replaceChildren(...MY_LIST_TABS.map(tab => {
    const button = el('button', {
      type: 'button',
      className: 'tab',
      role: 'tab',
      id: `tab-${tab.id}`,
      'aria-selected': String(view.tab === tab.id),
      'aria-controls': 'myListContainer',
      'data-tab': tab.id,
      tabindex: view.tab === tab.id ? '0' : '-1',
    });
    button.append(document.createTextNode(`${tab.label} `), el('span', { className: 'count', text: Number(tabCounts[tab.id] || 0).toLocaleString() }));
    return button;
  }));
}

function setStatus(message, isError = false) {
  const status = $('libraryStatus');
  status.textContent = message;
  status.hidden = !message;
  status.classList.toggle('is-error', isError);
}

function imageMarkup(item, alt, className) {
  return `<img class="${className}" src="${escapeHtml(getSafeImageUrl(item.coverImage, '/favicon.svg'))}" alt="${escapeHtml(alt)}" width="${item.kind === 'article' ? 800 : 320}" height="${item.kind === 'article' ? 450 : 480}" loading="lazy" decoding="async" />`;
}

function safeButton(label, action, active = false, extraClass = '') {
  return `<button class="library-action-button ${extraClass}" type="button" data-action="${action}" aria-pressed="${active}" aria-label="${escapeHtml(label)}">${escapeHtml(label)}</button>`;
}

function animeCard(item) {
  const href = itemHref(item);
  const fav = favorites.some(entry => entry.kind === item.kind && entry.slug === item.slug);
  const score = formatScore(item.rating);
  const details = [
    score ? `★ ${score}` : '',
    item.releaseYear,
    ...(Array.isArray(item.genres) ? item.genres.slice(0, 3) : []),
  ].filter(Boolean);
  const relatedHref = `/blogs.html?anime=${encodeURIComponent(item.slug)}`;
  return `<article class="library-card anime-library-card" data-key="${escapeHtml(item.slug)}">
    <a class="library-card-media anime-library-media" href="${escapeHtml(href)}">${imageMarkup(item, `${item.title} poster`, 'library-card-image')}</a>
    <div class="library-card-body">
      <h2 class="library-card-title"><a href="${escapeHtml(href)}">${escapeHtml(item.title || 'Untitled anime')}</a></h2>
      <p class="library-card-meta">${details.map(value => `<span>${escapeHtml(String(value))}</span>`).join('')}</p>
      <div class="library-card-actions">
        <a class="btn btn-primary btn-sm" href="${escapeHtml(href)}">View Anime</a>
        <a class="btn btn-ghost btn-sm" href="${escapeHtml(relatedHref)}">Explore Articles</a>
        ${safeButton(fav ? 'Favourited' : 'Favourite', 'favorite', fav)}
        ${safeButton('Remove bookmark', 'remove')}
      </div>
    </div>
  </article>`;
}

function articleCard(item) {
  const href = articleHref(item);
  const collection = item.collection;
  const date = dateLabel(item.publishedAt);
  const categories = Array.isArray(item.categories) ? item.categories.slice(0, 2).join(', ') : '';
  const isHistory = collection === 'history';
  const isReadLater = collection === 'readLater';
  const isFavourite = collection === 'favourites';
  const dateText = isHistory
    ? `Last opened ${dateLabel(item.lastOpenedAt) || 'recently'}`
    : date ? `Published ${date}` : '';
  const extra = [
    dateText,
    Number(item.readingTime) > 0 ? `${item.readingTime} min read` : '',
    categories,
  ].filter(Boolean);
  const actions = [];
  actions.push(`<a class="btn btn-primary btn-sm" href="${escapeHtml(href)}">Read Article</a>`);
  if (isReadLater) {
    actions.push(safeButton('Mark as Read', 'mark-read'));
    actions.push(safeButton('Remove from Read Later', 'remove-read-later'));
  }
  if (isFavourite) actions.push(safeButton('Remove from favourites', 'favorite', true));
  else {
    actions.push(safeButton('Favourite', 'favorite'));
    if (collection === 'articles') actions.push(safeButton('Remove bookmark', 'remove-article'));
  }
  return `<article class="library-card article-library-card" data-key="${escapeHtml(item.slug)}">
    <a class="library-card-media article-library-media" href="${escapeHtml(href)}">${imageMarkup(item, `${item.title} cover`, 'library-card-image')}</a>
    <div class="library-card-body">
      ${categories ? `<p class="library-card-category">${escapeHtml(categories)}</p>` : ''}
      <h2 class="library-card-title"><a href="${escapeHtml(href)}">${escapeHtml(item.title || 'Untitled article')}</a></h2>
      ${item.excerpt ? `<p class="library-card-excerpt">${escapeHtml(item.excerpt)}</p>` : ''}
      ${extra.length ? `<p class="library-card-meta">${extra.map(value => `<span>${escapeHtml(value)}</span>`).join('')}</p>` : ''}
      <div class="library-card-actions">${actions.join('')}</div>
    </div>
  </article>`;
}

function itemCard(item) {
  return item.kind === 'article' ? articleCard(item) : animeCard(item);
}

function emptyState() {
  const messages = {
    all: ['Your library is empty', 'Discover anime and save articles to build your personal collection.'],
    anime: ['No saved anime yet.', 'Discover anime and add your favourites to your personal library.'],
    articles: ['No saved articles yet.', 'Bookmark Animoro articles to keep them close for later.'],
    favourites: ['No favourites yet.', 'Add anime or articles to your favourites from their pages.'],
    'read-later': ['Nothing in Read Later.', 'Save an article for when you have more time.'],
    history: ['No reading history yet.', 'Articles you open while signed in appear here.'],
  };
  const [title, description] = messages[view.tab] || messages.all;
  const primary = view.tab === 'articles' || view.tab === 'read-later' || view.tab === 'history'
    ? '<a class="btn btn-primary" href="/blogs.html">Explore Articles</a>'
    : '<a class="btn btn-primary" href="/discover">Discover Anime</a>';
  return `<div class="empty-state library-empty-state"><h2 class="empty-state-title">${escapeHtml(title)}</h2><p class="empty-state-desc">${escapeHtml(description)}</p>${primary}</div>`;
}

function currentItems() {
  return currentCollectionKeys().flatMap(key => collectionState(key).items);
}

function renderItems() {
  const container = $('myListContainer');
  const filtered = filterLibraryItems(currentItems(), {
    tab: view.tab,
    type: view.type,
    query: view.query,
  });
  const visible = sortLibraryItems(filtered, view.sort);
  if (!visible.length) {
    container.innerHTML = view.query
      ? `<div class="empty-state library-empty-state"><h2 class="empty-state-title">No matching items</h2><p class="empty-state-desc">Try another search or clear your filters.</p><button class="btn btn-ghost" type="button" data-action="clear-search">Clear search</button></div>`
      : emptyState();
  } else {
    container.innerHTML = visible.map(itemCard).join('');
    container.querySelectorAll('.library-card-image').forEach(image => {
      image.addEventListener('error', () => { image.src = '/favicon.svg'; }, { once: true });
    });
    container.querySelectorAll('[data-action="favorite"]').forEach(button => {
      const card = button.closest('.library-card');
      const item = visible.find(entry => String(entry.slug) === card?.dataset.key);
      if (item?.kind === 'article') {
        void syncArticleFavourite(button, item);
      } else if (item) {
        void syncAnimeFavourite(button, item);
      }
    });
  }
  container.removeAttribute('aria-busy');
  container.setAttribute('aria-labelledby', `tab-${view.tab}`);
  const hasMore = currentCollectionKeys().some(key => collectionState(key).hasMore);
  $('libraryLoadMore').hidden = Boolean(view.query || view.sort !== 'recent-added' || view.type !== 'all' || !hasMore);
}

async function syncAnimeFavourite(button, item) {
  try {
    const active = item.collection === 'favourites' || await getFavoriteState(item);
    button.textContent = active ? 'Favourited' : 'Favourite';
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? `Remove ${item.title} from favourites` : `Add ${item.title} to favourites`);
  } catch (error) {
    console.error('Could not load anime favourite status:', error);
  }
}

async function syncArticleFavourite(button, item) {
  try {
    const active = item.collection === 'favourites' || await getFavoriteState(item);
    button.textContent = active ? 'Favourited' : 'Favourite';
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? `Remove ${item.title} from favourites` : `Add ${item.title} to favourites`);
  } catch (error) {
    console.error('Could not load article favourite status:', error);
    button.disabled = true;
  }
}

function render() {
  renderStats();
  renderTabs();
  renderItems();
}

function showLoadError(error) {
  console.error('My List library failed to load.', error);
  $('myListContainer').innerHTML = `<div class="empty-state library-empty-state" role="alert"><h2 class="empty-state-title">Your library could not be loaded</h2><p class="empty-state-desc">${escapeHtml(getMyListActionErrorMessage(error))}</p><button class="btn btn-ghost" type="button" data-action="retry">Retry</button></div>`;
  $('myListContainer').removeAttribute('aria-busy');
  setStatus(getMyListActionErrorMessage(error), true);
}

function showGate() {
  $('listApp').hidden = true;
  const gate = $('listGate');
  gate.hidden = false;
  const redirect = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
  gate.querySelector('a.btn-primary').href = `/login.html?redirect=${redirect}`;
  gate.querySelector('a.btn-ghost').href = `/register.html?redirect=${redirect}`;
  $('myListContainer').replaceChildren();
  $('listStats').replaceChildren();
  clearCollectionData();
}

async function loadMore() {
  try {
    $('libraryLoadMore').disabled = true;
    $('libraryLoadMore').textContent = 'Loading…';
    await Promise.all(currentCollectionKeys().map(key => loadCollectionPage(key)));
    render();
  } catch (error) {
    setStatus(getMyListActionErrorMessage(error), true);
    console.error('Could not load more library items.', error);
  } finally {
    $('libraryLoadMore').disabled = false;
    $('libraryLoadMore').textContent = 'Load more';
  }
}

async function refreshCounts() {
  counts = await getLibraryCounts(auth.currentUser);
  favorites = getFavorites();
  render();
}

async function refreshAfterAction(keys = currentCollectionKeys()) {
  await refreshCounts();
  for (const key of keys) {
    const state = collectionState(key);
    state.items = [];
    state.cursor = null;
    state.loaded = false;
    state.complete = false;
    state.hasMore = true;
  }
  await prepareView();
  render();
}

async function onAction(event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'clear-search') {
    $('listSearch').value = '';
    view.query = '';
    writeView();
    await refreshActiveView({ reset: false });
    return;
  }
  if (action === 'retry') {
    await boot();
    return;
  }
  const card = button.closest('.library-card');
  const item = card
    ? currentItems().find(entry => String(entry.slug) === card.dataset.key && (entry.kind === 'article') === card.classList.contains('article-library-card'))
    : null;
  if (!item) return;

  button.disabled = true;
  setStatus('');
  try {
    if (action === 'favorite') {
      if (item.kind === 'article') await toggleArticleLibraryAction(item, 'favorite');
      else await toggleFavorite(item);
      await refreshAfterAction(['favourites', ...currentCollectionKeys()]);
      toast('Favourites updated.');
    } else if (action === 'remove') {
      await removeFromMyList(item);
      await refreshAfterAction(['anime']);
      toast('Removed from My Anime.');
    } else if (action === 'remove-article') {
      await toggleArticleLibraryAction(item, 'saved');
      await refreshAfterAction(['articles']);
      toast('Removed from Saved Articles.');
    } else if (action === 'remove-read-later') {
      await toggleArticleLibraryAction(item, 'readLater');
      await refreshAfterAction(['readLater']);
      toast('Removed from Read Later.');
    } else if (action === 'mark-read') {
      await markArticleAsRead(item);
      await refreshAfterAction(['readLater', 'history']);
      toast('Marked as read.');
    }
  } catch (error) {
    console.error(`Could not perform library action "${action}".`, error);
    setStatus(getMyListActionErrorMessage(error), true);
    button.disabled = false;
  }
}

async function refreshActiveView({ reset = false } = {}) {
  const container = $('myListContainer');
  container.setAttribute('aria-busy', 'true');
  try {
    await prepareView({ reset });
    setStatus('');
    render();
  } catch (error) {
    showLoadError(error);
  }
}

function writeView() {
  const params = new URLSearchParams();
  if (view.tab !== 'all') params.set('tab', view.tab);
  if (view.query) params.set('q', view.query);
  if (view.sort !== 'recent-added') params.set('sort', view.sort);
  if (view.type !== 'all') params.set('type', view.type);
  const query = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
}

function readView() {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  view.tab = MY_LIST_TABS.some(item => item.id === tab) ? tab : 'all';
  view.query = String(params.get('q') || '').slice(0, 80);
  view.type = ['all', 'anime', 'article'].includes(params.get('type')) ? params.get('type') : 'all';
  view.sort = ['recent-added', 'recent-updated', 'alphabetical', 'publication-date'].includes(params.get('sort'))
    ? params.get('sort')
    : 'recent-added';
}

function setupControls() {
  const tabs = $('listTabs');
  tabs.addEventListener('click', async event => {
    const tab = event.target.closest('[data-tab]');
    if (!tab) return;
    view.tab = tab.dataset.tab;
    writeView();
    await refreshActiveView();
    $(`tab-${view.tab}`)?.focus();
  });
  tabs.addEventListener('keydown', async event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = MY_LIST_TABS.findIndex(tab => tab.id === view.tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? MY_LIST_TABS.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + MY_LIST_TABS.length) % MY_LIST_TABS.length;
    view.tab = MY_LIST_TABS[next].id;
    writeView();
    await refreshActiveView();
    $(`tab-${view.tab}`)?.focus();
  });
  $('myListContainer').addEventListener('click', event => { void onAction(event); });
  $('libraryLoadMore').addEventListener('click', () => { void loadMore(); });
  $('listSearchForm').addEventListener('submit', event => event.preventDefault());
  const search = $('listSearch');
  search.value = view.query;
  search.addEventListener('input', debounce(() => {
    view.query = search.value.trim().slice(0, 80);
    writeView();
    void refreshActiveView({ reset: Boolean(view.query) });
  }, 250));
  const type = $('listType');
  type.value = view.type;
  type.addEventListener('change', () => {
    view.type = type.value;
    writeView();
    void refreshActiveView({ reset: view.type !== 'all' });
  });
  const sort = $('listSort');
  sort.value = view.sort;
  sort.addEventListener('change', () => {
    view.sort = sort.value;
    writeView();
    void refreshActiveView({ reset: view.sort !== 'recent-added' });
  });
}

async function boot() {
  document.documentElement.classList.remove('auth-checking');
  if (!isConfigured || !auth) {
    showLoadError(Object.assign(new Error('Authentication is unavailable.'), { code: 'firebase/not-configured' }));
    return;
  }
  if (booting) return;
  booting = true;
  try {
    let timer;
    await Promise.race([
      auth.authStateReady(),
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(Object.assign(new Error('Authentication timed out.'), { code: 'auth/timeout' })), AUTH_TIMEOUT_MS);
      }),
    ]).finally(() => window.clearTimeout(timer));
    const user = auth.currentUser;
    if (!user) {
      userId = '';
      showGate();
      return;
    }
    userId = user.uid;
    $('listGate').hidden = true;
    $('listApp').hidden = false;
    renderProfile(user);
    $('myListContainer').setAttribute('aria-busy', 'true');
    showPendingMyListActionNotice($('myListNotice'), async () => {
      await refreshAfterAction(['anime']);
    });

    try {
      const migration = await migrateLocalArticleBookmarks(user);
      if (migration.migrated) setStatus(`Imported ${migration.migrated} saved article${migration.migrated === 1 ? '' : 's'} from this browser.`);
      if (migration.remaining) setStatus('Some older browser-only article bookmarks could not be imported; they remain stored on this device.', true);
    } catch (error) {
      console.error('Could not migrate existing article bookmarks.', error);
      setStatus('Some older browser-only article bookmarks could not be imported.', true);
    }

    counts = await getLibraryCounts(user);
    favorites = getFavorites();
    await prepareView({ reset: true });
    setStatus('');
    render();
  } catch (error) {
    showLoadError(error);
  } finally {
    booting = false;
  }
}

function init() {
  if (started) return;
  started = true;
  readView();
  setupControls();
  watchAuthState(user => {
    if (!user && userId) {
      userId = '';
      showGate();
    } else if (user && user.uid !== userId) {
      userId = user.uid;
      clearCollectionData();
      void boot();
    }
  });
  document.addEventListener('animoro-library-change', event => {
    if (event.detail?.kind === 'article' || event.detail?.kind === 'favorite' || event.detail?.kind === 'anime') {
      void refreshCounts().catch(error => {
        console.error('Could not refresh personal library counts.', error);
        setStatus(getMyListActionErrorMessage(error), true);
      });
    }
  });
  void boot();
}

init();
