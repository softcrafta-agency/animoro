/**
 * /my-list — personal tracker: status tabs, episode progress, search, sort, favourites and reminders.
 * Data: users/{uid}/myList and users/{uid}/favorites (owner-only Firestore rules, unchanged).
 */
import { setupMobileNav } from './ui.js';
import { getManhwaPath } from './manhwa-service.js';
import {
  getListKey, readUserList, readFavorites, updateMyListEntry, removeFromMyList, toggleFavorite,
  showPendingMyListActionNotice, getMyListActionErrorMessage, WATCH_STATUSES, normalizeWatchStatus,
} from './my-list.js';
import { watchAuthState } from './auth.js';
import { auth } from './auth-init.js';
import { isConfigured } from './firebase-init.js';
import { getAllAnimeSchedules } from './anime-api.js';
import {
  getAnimeReminderLastNotified, getNextAnimeReminder, isAnimeReminderEnabled,
  markAnimeReminderNotified, setAnimeReminderEnabled,
} from './anime-reminders.js';
import { el, icon, animeHref, formatScore, toast, showState, debounce } from './components.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';

const $ = id => document.getElementById(id);
const AUTH_TIMEOUT_MS = 10000;
const LIST_TIMEOUT_MS = 12000;
const TABS = [{ id: 'all', label: 'All' }, ...WATCH_STATUSES, { id: 'favourites', label: 'Favourites' }];
const SORTS = {
  updated: (a, b) => stamp(b.updatedAt || b.addedAt) - stamp(a.updatedAt || a.addedAt),
  title: (a, b) => String(a.title).localeCompare(String(b.title)),
  score: (a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0),
  progress: (a, b) => progressRatio(b) - progressRatio(a),
};

let list = [];
let favourites = [];
let userId = '';
let scheduleByMalId = new Map();
let reminderTimer = null;
let started = false;
const view = { tab: 'all', q: '', sort: 'updated' };

function stamp(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function progressRatio(item) {
  const total = Number(item.episodes) || 0;
  return total ? Math.min(1, (Number(item.episodesWatched) || 0) / total) : 0;
}

function itemHref(item) {
  return item.kind === 'comic' ? getManhwaPath(item) : animeHref(item);
}

function getMalId(item) {
  const stored = Number(item?.malId);
  if (Number.isInteger(stored) && stored > 0) return stored;
  const fromSlug = String(item?.slug || '').match(/--([1-9]\d*)$/)?.[1];
  return fromSlug ? Number(fromSlug) : null;
}

function withSchedule(item) {
  if (typeof item?.broadcast?.day === 'string' && item.broadcast.day.trim()) return item;
  const scheduled = scheduleByMalId.get(getMalId(item));
  return scheduled ? { ...item, broadcast: scheduled.broadcast } : item;
}

/* ---------- URL state ---------- */
function readView() {
  const params = new URLSearchParams(window.location.search);
  const tab = String(params.get('tab') || '').replace(/-/g, '_');
  view.tab = TABS.some(item => item.id === tab) ? tab : 'all';
  view.q = String(params.get('q') || '').slice(0, 80);
  view.sort = Object.hasOwn(SORTS, params.get('sort')) ? params.get('sort') : 'updated';
}

function writeView() {
  const params = new URLSearchParams();
  if (view.tab !== 'all') params.set('tab', view.tab);
  if (view.q) params.set('q', view.q);
  if (view.sort !== 'updated') params.set('sort', view.sort);
  const query = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
}

/* ---------- Rendering ---------- */
function renderProfile(user) {
  const name = user.displayName || (user.email ? user.email.split('@')[0] : 'Your list');
  const avatar = $('listAvatar');
  avatar.textContent = '';
  if (/^https:\/\//.test(user.photoURL || '')) {
    avatar.append(el('img', { src: user.photoURL, alt: '', width: 64, height: 64, referrerpolicy: 'no-referrer' }));
  } else {
    avatar.textContent = name.charAt(0).toUpperCase();
  }
  $('listName').textContent = name;
}

function renderStats() {
  const count = id => list.filter(item => normalizeWatchStatus(item.watchStatus) === id).length;
  const episodes = list.reduce((sum, item) => sum + (Number(item.episodesWatched) || 0), 0);
  $('listStats').innerHTML = [
    ['Saved', list.length], ['Watching', count('watching')], ['Completed', count('completed')], ['Episodes watched', episodes],
  ].map(([label, value]) => `<div><strong>${value.toLocaleString()}</strong><span>${label}</span></div>`).join('');
}

function tabCount(id) {
  if (id === 'all') return list.length;
  if (id === 'favourites') return favourites.length;
  return list.filter(item => normalizeWatchStatus(item.watchStatus) === id).length;
}

function renderTabs() {
  $('listTabs').replaceChildren(...TABS.map(tab => {
    const button = el('button', { type: 'button', className: 'tab', role: 'tab', id: `tab-${tab.id}`, 'aria-selected': String(view.tab === tab.id), 'aria-controls': 'myListContainer', 'data-tab': tab.id, tabindex: view.tab === tab.id ? '0' : '-1' });
    button.innerHTML = `${escapeHtml(tab.label)} <span class="count">${tabCount(tab.id)}</span>`;
    return button;
  }));
}

function visibleItems() {
  const source = view.tab === 'favourites' ? favourites
    : view.tab === 'all' ? list
      : list.filter(item => normalizeWatchStatus(item.watchStatus) === view.tab);
  const query = view.q.toLowerCase();
  return source
    .filter(item => !query || [item.title, item.japaneseTitle, item.originalTitle].some(value => String(value || '').toLowerCase().includes(query)))
    .slice()
    .sort(SORTS[view.sort]);
}

function reminderButton(item) {
  const scheduled = withSchedule(item);
  const reminder = getNextAnimeReminder(scheduled);
  const key = getListKey(item);
  const enabled = isAnimeReminderEnabled(key, userId);
  const button = el('button', { type: 'button', className: 'btn btn-ghost btn-sm', 'aria-pressed': String(enabled), 'data-action': 'reminder', 'data-key': key });
  button.innerHTML = `${icon('bell')}${enabled ? 'Reminder on' : 'Remind me'}`;
  button.disabled = !reminder?.canRemind;
  button.title = reminder
    ? (reminder.kind === 'broadcast' ? `Next listed broadcast: ${reminder.label}` : `Listed release: ${reminder.label}`)
    : 'Needs a listed weekly broadcast time or exact release date.';
  return button;
}

function listRow(item) {
  const href = itemHref(item);
  const key = getListKey(item);
  const inList = list.some(entry => getListKey(entry) === key);
  const listed = inList ? list.find(entry => getListKey(entry) === key) : item;
  const row = el('article', { className: 'list-row', 'data-key': key });
  const total = Number(listed.episodes) || 0;
  const watched = Number(listed.episodesWatched) || 0;
  const score = formatScore(listed.rating);
  const meta = [listed.type, listed.releaseYear, (listed.genres || []).slice(0, 2).join(', ')].filter(Boolean);
  row.innerHTML = `
    <a href="${escapeHtml(href)}" tabindex="-1" aria-hidden="true"><img src="${escapeHtml(getSafeImageUrl(listed.coverImage, '/favicon.svg'))}" alt="" width="64" height="90" loading="lazy" /></a>
    <div>
      <h3><a href="${escapeHtml(href)}">${escapeHtml(listed.title || 'Untitled')}</a></h3>
      <p class="poster-meta">${score ? `<span class="score">${icon('star')}${escapeHtml(score)}</span>` : ''}${meta.map(value => `<span>${escapeHtml(value)}</span>`).join('')}</p>
      ${inList && listed.kind !== 'comic' ? `<div class="progress-bar" aria-hidden="true"><span style="width:${(progressRatio(listed) * 100).toFixed(1)}%"></span></div>` : ''}
    </div>`;
  const controls = el('div', { className: 'list-controls' });
  if (inList) {
    const select = el('select', { className: 'select', 'data-action': 'status', 'aria-label': `Status for ${listed.title}` });
    select.innerHTML = WATCH_STATUSES.map(status => `<option value="${status.id}"${normalizeWatchStatus(listed.watchStatus) === status.id ? ' selected' : ''}>${escapeHtml(status.label)}</option>`).join('');
    controls.append(select);
    if (listed.kind !== 'comic') {
      const progress = el('div', { className: 'progress', role: 'group', 'aria-label': `Episodes watched for ${listed.title}` });
      progress.innerHTML = `<button type="button" data-action="minus" aria-label="One fewer episode watched"${watched <= 0 ? ' disabled' : ''}>−</button>
        <output aria-live="polite">${watched}${total ? ` / ${total}` : ''} ep</output>
        <button type="button" data-action="plus" aria-label="One more episode watched"${total && watched >= total ? ' disabled' : ''}>+</button>`;
      controls.append(progress);
      if (listed.kind !== 'upcoming' || listed.releaseDate) controls.append(reminderButton(listed));
    }
  } else {
    controls.append(el('span', { className: 'tag', text: 'Favourite only' }));
  }
  const fav = favourites.some(entry => getListKey(entry) === key);
  controls.append(el('button', { type: 'button', className: 'icon-btn', 'data-action': 'favourite', 'aria-pressed': String(fav), 'aria-label': fav ? `Remove ${listed.title} from favourites` : `Add ${listed.title} to favourites` }, icon('heart')));
  if (inList) controls.append(el('button', { type: 'button', className: 'icon-btn', 'data-action': 'remove', 'aria-label': `Remove ${listed.title} from My List` }, icon('trash')));
  row.append(controls);
  return row;
}

function render() {
  renderStats();
  renderTabs();
  const container = $('myListContainer');
  container.setAttribute('aria-labelledby', `tab-${view.tab}`);
  const items = visibleItems();
  if (!items.length) {
    const emptyTab = TABS.find(tab => tab.id === view.tab)?.label || 'this tab';
    if (view.q) showState(container, { title: `Nothing matches “${view.q}”`, message: 'Clear the search to see everything in this tab.', actionLabel: 'Clear search', onAction: () => { $('listSearch').value = ''; view.q = ''; writeView(); render(); } });
    else if (!list.length && !favourites.length) showState(container, { title: 'Your list is empty', message: 'Save anime from any poster or detail page and track every episode here.', actionLabel: 'Discover anime', href: '/discover' });
    else showState(container, { title: `No titles in ${emptyTab}`, message: view.tab === 'favourites' ? 'Tap the heart on any anime page to add a favourite.' : 'Change a title’s status from its row to move it here.' });
    return;
  }
  container.removeAttribute('aria-busy');
  container.replaceChildren(...items.map(listRow));
  checkReminders();
}

/* ---------- Actions ---------- */
function findItem(key) {
  return list.find(entry => getListKey(entry) === key) || favourites.find(entry => getListKey(entry) === key);
}

async function patch(item, changes, message) {
  const previous = { ...item };
  Object.assign(item, changes);
  if (changes.episodesWatched !== undefined && Number(item.episodes) && item.episodesWatched >= Number(item.episodes) && changes.watchStatus === undefined) item.watchStatus = 'completed';
  render();
  try {
    await updateMyListEntry(item, changes);
    if (message) toast(message);
  } catch (error) {
    Object.assign(item, previous);
    render();
    toast(getMyListActionErrorMessage(error));
  }
}

async function onAction(event) {
  const control = event.target.closest('[data-action]');
  const row = event.target.closest('.list-row');
  if (!control || !row || (event.type === 'click' && control.tagName === 'SELECT')) return;
  const item = findItem(row.dataset.key);
  if (!item) return;
  const action = control.dataset.action;
  const watched = Number(item.episodesWatched) || 0;
  if (action === 'status' && event.type === 'change') {
    const label = WATCH_STATUSES.find(status => status.id === control.value)?.label;
    await patch(item, { watchStatus: control.value }, `Moved to ${label}`);
  } else if (action === 'plus') {
    const changes = { episodesWatched: watched + 1 };
    if (normalizeWatchStatus(item.watchStatus) === 'plan_to_watch') changes.watchStatus = 'watching';
    await patch(item, changes);
  } else if (action === 'minus') {
    await patch(item, { episodesWatched: Math.max(0, watched - 1) });
  } else if (action === 'reminder') {
    try {
      setAnimeReminderEnabled(control.dataset.key, !isAnimeReminderEnabled(control.dataset.key, userId), userId);
      render();
    } catch {
      toast('Could not save the reminder on this device. Check browser storage settings.');
    }
  } else if (action === 'favourite') {
    try {
      const { list: next, favorite } = await toggleFavorite(item);
      favourites = next;
      render();
      toast(favorite ? 'Added to favourites' : 'Removed from favourites');
    } catch (error) {
      toast(getMyListActionErrorMessage(error));
    }
  } else if (action === 'remove') {
    control.disabled = true;
    try {
      await removeFromMyList(item);
      list = list.filter(entry => getListKey(entry) !== row.dataset.key);
      render();
      toast(`Removed ${item.title}`);
    } catch (error) {
      control.disabled = false;
      toast(getMyListActionErrorMessage(error));
    }
  }
}

function setupControls() {
  const container = $('myListContainer');
  container.addEventListener('click', onAction);
  container.addEventListener('change', onAction);
  const tabs = $('listTabs');
  tabs.addEventListener('click', event => {
    const tab = event.target.closest('[data-tab]');
    if (!tab) return;
    view.tab = tab.dataset.tab;
    writeView();
    render();
    $(`tab-${view.tab}`)?.focus();
  });
  tabs.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = TABS.findIndex(tab => tab.id === view.tab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    view.tab = TABS[next].id;
    writeView();
    render();
    $(`tab-${view.tab}`)?.focus();
  });
  const search = $('listSearch');
  search.value = view.q;
  search.addEventListener('input', debounce(() => { view.q = search.value.trim(); writeView(); render(); }, 150));
  $('listSearchForm').addEventListener('submit', event => event.preventDefault());
  const sort = $('listSort');
  sort.value = view.sort;
  sort.addEventListener('change', () => { view.sort = sort.value; writeView(); render(); });
}

/* ---------- Reminders (unchanged behaviour, new markup) ---------- */
function checkReminders() {
  if (!userId || !list.length) return;
  const now = Date.now();
  const area = $('animeReminderNotifications');
  for (const item of list) {
    const key = getListKey(item);
    if (!isAnimeReminderEnabled(key, userId)) continue;
    const reminder = getNextAnimeReminder(withSchedule(item), new Date(now));
    if (!reminder?.canRemind || reminder.eventAt <= now || reminder.remindAt > now) continue;
    const occurrence = String(reminder.eventAt);
    if (getAnimeReminderLastNotified(key, userId) === occurrence) continue;
    markAnimeReminderNotified(key, occurrence, userId);
    area.append(el('p', { className: 'my-list-reminder-notice', text: reminder.kind === 'broadcast'
      ? `${item.title}: a listed weekly broadcast is coming up at ${reminder.label}.`
      : `${item.title}: the listed release-date reminder for ${reminder.label} is due now.` }));
  }
}

async function loadSchedules() {
  if (!list.some(item => (item.kind || 'anime') === 'anime' && !item.broadcast?.day && getMalId(item))) return;
  try {
    const result = await getAllAnimeSchedules({ limit: 100, maxPages: 10 });
    scheduleByMalId = new Map(result.items.filter(item => item.malId && item.broadcast).map(item => [item.malId, item]));
    render();
  } catch (error) {
    console.warn('Weekly schedules for reminders could not be loaded.', error);
  }
}

/* ---------- Boot ---------- */
function withTimeout(promise, ms, operation) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = window.setTimeout(() => reject(Object.assign(new Error(`${operation} timed out.`), { code: 'my-list/timeout' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer));
}

function showGate() {
  $('listApp').hidden = true;
  const gate = $('listGate');
  gate.hidden = false;
  const redirect = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
  gate.querySelector('a.btn-primary').href = `/login.html?redirect=${redirect}`;
  gate.querySelector('a.btn-ghost').href = `/register.html?redirect=${redirect}`;
}

function showLoadError(error) {
  const message = error?.code === 'my-list/timeout'
    ? 'Loading your list took too long. Check your connection and try again.'
    : /permission/.test(error?.code || '') ? 'Your list could not be read because of a permissions problem. Sign out and back in, then retry.'
      : 'Your list could not be loaded. Check your connection and try again.';
  showState($('myListContainer'), { kind: 'error', title: 'List unavailable', message, actionLabel: 'Retry', onAction: boot });
}

async function boot() {
  document.documentElement.classList.remove('auth-checking');
  if (!isConfigured || !auth) { showLoadError(new Error('Authentication is unavailable.')); return; }
  try {
    await withTimeout(auth.authStateReady(), AUTH_TIMEOUT_MS, 'Authentication');
    const user = auth.currentUser;
    if (!user) { showGate(); return; }
    userId = user.uid;
    $('listGate').hidden = true;
    $('listApp').hidden = false;
    renderProfile(user);
    showPendingMyListActionNotice($('myListNotice'), next => { list = next; render(); });
    const [listResult, favResult] = await Promise.allSettled([
      withTimeout(readUserList(user), LIST_TIMEOUT_MS, 'Loading your list'),
      readFavorites(user),
    ]);
    if (listResult.status === 'rejected') throw listResult.reason;
    list = listResult.value;
    favourites = favResult.status === 'fulfilled' ? favResult.value : [];
    render();
    void loadSchedules();
    window.clearInterval(reminderTimer);
    reminderTimer = window.setInterval(checkReminders, 30000);
  } catch (error) {
    console.error('My List failed to load.', error);
    showLoadError(error);
  }
}

function init() {
  if (started) return;
  started = true;
  setupMobileNav();
  readView();
  setupControls();
  watchAuthState(user => {
    if (!user && userId) { userId = ''; window.clearInterval(reminderTimer); showGate(); }
  });
  document.addEventListener('animoro-my-list-change', event => {
    if (Array.isArray(event.detail?.list)) { list = event.detail.list; render(); }
  });
  boot();
}

init();
