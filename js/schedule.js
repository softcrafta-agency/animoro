/** /schedule — weekly broadcast timeline, this season and upcoming releases. */
import { setupMobileNav, formatDate } from './ui.js';
import { getAllAnimeSchedules, getCurrentSeasonAnime, getUpcomingAnime } from './anime-api.js';
import { el, createWideCard, fillPosters, showError, showLoading, showState, safeList } from './components.js';
import { getAnimePath } from './anime-url.js';
import { getSafeImageUrl, escapeHtml } from './html-utils.js';
import { handleFirestoreError } from './firebase-init.js';
import { getPublishedAnimeSchedules } from './anime-schedule-data.js';
import {
  formatCalendarDate,
  getCalendarDateKey,
  getCountdownParts,
  getEpisodeCountdownState,
  getReleaseInstant,
  isValidReleaseSchedule,
} from './anime-release-calendar.js';

const $ = id => document.getElementById(id);
const DAYS = ['sundays', 'mondays', 'tuesdays', 'wednesdays', 'thursdays', 'fridays', 'saturdays'];
const EPISODE_SCHEDULE_REFRESH_MS = 15 * 60 * 1000;
let schedule = [];
let tenraiCatalogue = [];
let episodeScheduleRecords = [];
let episodeSchedulesLoaded = false;
let episodeScheduleError = false;
let episodeEntries = [];
let featuredEpisodes = [];
let featuredIndex = 0;
let countdownInterval = null;
let episodeRefreshInterval = null;

/** Convert a JST weekly broadcast slot into the visitor's local Date for the current week. */
export function localSlot(broadcast, reference = new Date()) {
  const match = String(broadcast?.time || '').match(/^(\d{1,2}):(\d{2})/);
  const day = DAYS.indexOf(String(broadcast?.day || '').toLowerCase());
  if (!match || day < 0) return null;
  const jst = new Date(reference.getTime() + 9 * 3600e3);
  const diff = (day - jst.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate() + diff, Number(match[1]) - 9, Number(match[2])));
}

function weekDates(reference = new Date()) {
  const start = new Date(reference);
  start.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, index) => new Date(start.getTime() + index * 86400e3));
}

function renderTabs(selected) {
  const tabs = $('weekTabs');
  const today = new Date().toDateString();
  tabs.replaceChildren(...weekDates().map((date, index) => {
    const tab = el('button', { className: `week-tab${date.toDateString() === today ? ' is-today' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(index === selected), 'data-index': index });
    tab.innerHTML = `<small>${escapeHtml(date.toLocaleDateString([], { weekday: 'short' }))}</small><strong>${date.getDate()}</strong>`;
    tab.setAttribute('aria-label', date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }));
    return tab;
  }));
}

function renderDay(index) {
  const timeline = $('dayTimeline');
  const date = weekDates()[index];
  const type = $('scheduleType').value;
  const entries = schedule
    .filter(entry => entry.at && entry.at.toDateString() === date.toDateString())
    .filter(entry => !type || entry.anime.type === type)
    .sort((a, b) => a.at - b.at);
  if (!entries.length) {
    showState(timeline, { title: 'No broadcasts listed', message: 'Nothing in the catalogue airs on this day for the selected format.' });
    return;
  }
  const slots = new Map();
  entries.forEach(entry => {
    const key = entry.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (!slots.has(key)) slots.set(key, []);
    slots.get(key).push(entry.anime);
  });
  timeline.replaceChildren(...[...slots].map(([time, list]) => {
    const slot = el('div', { className: 'timeline-slot' });
    slot.innerHTML = `<p class="timeline-time">${escapeHtml(time)}<small>${list.length} ${list.length === 1 ? 'show' : 'shows'}</small></p>`;
    const items = el('div', { className: 'timeline-items' });
    items.append(...list.map(anime => createWideCard(anime, { note: [anime.episodes ? `${anime.episodes} episodes` : '', anime.studio].filter(Boolean).join(' · ') })));
    slot.append(items);
    return slot;
  }));
}

async function loadWeek() {
  const timeline = $('dayTimeline');
  timeline.innerHTML = '<div class="home-loading-state"><span class="home-loading-line"></span><span class="home-loading-line"></span><span class="home-loading-line"></span></div>';
  const todayIndex = 0;
  renderTabs(todayIndex);
  $('tzNote').textContent = `Times in ${Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ')}, converted from Japan Standard Time.`;
  try {
    const { items, stale } = await getAllAnimeSchedules({ limit: 25, maxPages: 8 });
    tenraiCatalogue = safeList(items);
    schedule = tenraiCatalogue.map(anime => ({ anime, at: localSlot(anime.broadcast) })).filter(entry => entry.at);
    if (stale) $('tzNote').textContent += ' Showing cached data while the live schedule reconnects.';
    renderDay(todayIndex);
    if (episodeSchedulesLoaded) renderEpisodeCountdowns();
  } catch (error) {
    tenraiCatalogue = [];
    showError(timeline, null, loadWeek);
    if (episodeSchedulesLoaded) renderEpisodeCountdowns();
  }
}

function getEpisodeEntries(now = Date.now()) {
  const entries = episodeScheduleRecords.flatMap(anime => {
    if (!isValidReleaseSchedule(anime)) return [];
    const releaseInstant = getReleaseInstant(anime);
    const state = getEpisodeCountdownState(releaseInstant, anime.episodeReleaseStatus, now);
    const today = getCalendarDateKey(new Date(now), anime.episodeTimezone);
    if (anime.episodeReleaseDate < today) return [];
    return [{ anime, releaseInstant, state }];
  });

  return entries.sort((left, right) => {
    if (left.releaseInstant !== null && right.releaseInstant !== null) {
      return left.releaseInstant - right.releaseInstant ||
        String(left.anime.title || '').localeCompare(String(right.anime.title || ''));
    }
    if (left.releaseInstant !== null) return -1;
    if (right.releaseInstant !== null) return 1;
    return left.anime.episodeReleaseDate.localeCompare(right.anime.episodeReleaseDate) ||
      String(left.anime.title || '').localeCompare(String(right.anime.title || ''));
  });
}

function createTextElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function createPoster(anime, featured = false) {
  const poster = createTextElement('div', `episode-poster${featured ? ' is-featured' : ''}`);
  const fallback = () => createTextElement('span', 'episode-poster-fallback', anime.title || 'Anime poster');
  const imageUrl = getSafeImageUrl(anime.coverImage || anime.image || anime.poster, '');
  if (!imageUrl) {
    poster.append(fallback());
    return poster;
  }

  const image = document.createElement('img');
  image.src = imageUrl;
  image.alt = `${anime.title || 'Anime'} poster`;
  image.loading = featured ? 'eager' : 'lazy';
  image.addEventListener('error', () => poster.replaceChildren(fallback()), { once: true });
  poster.append(image);
  return poster;
}

function getEpisodeGenres(anime) {
  const genres = Array.isArray(anime.genres)
    ? anime.genres.filter(genre => typeof genre === 'string' && genre.trim())
    : [];
  if (!genres.length) return null;

  const list = createTextElement('ul', 'episode-genres');
  list.setAttribute('aria-label', 'Genres');
  list.append(...genres.map(genre => createTextElement('li', '', genre.trim())));
  return list;
}

function getEpisodeReleaseLabels(entry) {
  const { anime, releaseInstant } = entry;
  const viewerTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'your local timezone';

  if (releaseInstant !== null) {
    const instant = new Date(releaseInstant);
    return {
      date: formatCalendarDate(instant, viewerTimezone, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      time: formatCalendarDate(instant, viewerTimezone, {
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }),
    };
  }

  const publishedDate = formatCalendarDate(
    new Date(`${anime.episodeReleaseDate}T12:00:00.000Z`),
    'UTC',
    { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }
  );
  const time = anime.episodeReleaseTime
    ? `Exact time unavailable (${anime.episodeTimezone})`
    : `Not announced (${anime.episodeTimezone})`;
  return {
    date: `${publishedDate} (${anime.episodeTimezone})`,
    time,
  };
}

function createReleaseMetadata(entry) {
  const metadata = createTextElement('div', 'episode-release-metadata');
  const labels = getEpisodeReleaseLabels(entry);
  metadata.append(
    createTextElement('p', '', `Release date: ${labels.date}`),
    createTextElement('p', '', `Release time: ${labels.time}`)
  );
  return metadata;
}

function getCountdownStatusText(state) {
  return {
    upcoming: 'UPCOMING',
    releasing: 'LIVE · RELEASING NOW',
    released: 'RELEASED',
    unknown: 'RELEASE TIME UNAVAILABLE',
    cancelled: 'CANCELLED',
  }[state] || 'RELEASE TIME UNAVAILABLE';
}

function setCountdownState(countdown, state, now = Date.now()) {
  countdown.dataset.state = state;
  countdown.querySelector('.episode-countdown-status').textContent = getCountdownStatusText(state);
  const timer = countdown.querySelector('.episode-countdown-units');
  timer.hidden = state !== 'upcoming';
  if (state !== 'upcoming') return;

  const parts = getCountdownParts(Number(countdown.dataset.releaseInstant) - now);
  Object.entries(parts).forEach(([unit, value]) => {
    const number = countdown.querySelector(`[data-countdown-unit="${unit}"] .episode-countdown-value`);
    if (number) number.textContent = String(value).padStart(2, '0');
  });
}

function createCountdown(entry) {
  const countdown = createTextElement('div', 'episode-countdown');
  countdown.dataset.episodeCountdown = '';
  countdown.append(createTextElement('p', 'episode-countdown-status', ''));

  const units = createTextElement('div', 'episode-countdown-units');
  units.setAttribute('role', 'timer');
  units.setAttribute('aria-live', 'off');
  units.setAttribute('aria-label', 'Time remaining');
  for (const [unit, label] of [['days', 'DAYS'], ['hours', 'HOURS'], ['minutes', 'MINUTES'], ['seconds', 'SECONDS']]) {
    const box = createTextElement('div', 'episode-countdown-unit');
    box.dataset.countdownUnit = unit;
    box.append(
      createTextElement('span', 'episode-countdown-value', '00'),
      createTextElement('span', 'episode-countdown-label', label)
    );
    units.append(box);
  }
  countdown.append(units);

  if (entry.releaseInstant !== null) {
    countdown.dataset.releaseInstant = String(entry.releaseInstant);
    countdown.dataset.releaseStatus = entry.anime.episodeReleaseStatus;
  }
  setCountdownState(countdown, entry.state);
  return countdown;
}

function getStreamingDestination(anime) {
  const animeMalId = Number(anime.malId);
  const matches = Number.isInteger(animeMalId) && animeMalId > 0
    ? tenraiCatalogue.filter(item => Number(item.malId) === animeMalId)
    : tenraiCatalogue.filter(item =>
      String(item.title || '').trim().toLocaleLowerCase() ===
      String(anime.title || '').trim().toLocaleLowerCase()
    );
  if (matches.length !== 1 || !Array.isArray(matches[0].streaming)) return null;

  for (const destination of matches[0].streaming) {
    if (typeof destination?.url !== 'string') continue;
    try {
      const url = new URL(destination.url);
      if (url.protocol === 'https:' && url.hostname && !url.username && !url.password) {
        return { name: destination.name || 'Watch now', url: url.href };
      }
    } catch {
      continue;
    }
  }
  return null;
}

function createEpisodeCard(entry, featured = false) {
  const { anime } = entry;
  const card = createTextElement('article', featured ? 'episode-feature-card' : 'episode-schedule-card');
  const content = createTextElement('div', 'episode-card-content');
  const heading = createTextElement('h3', 'episode-card-title', anime.title || 'Untitled anime');
  const episode = anime.episodeNumber
    ? createTextElement('p', 'episode-card-number', `Episode ${anime.episodeNumber}${anime.episodeTitle ? ` · ${anime.episodeTitle}` : ''}`)
    : anime.episodeTitle
      ? createTextElement('p', 'episode-card-number', anime.episodeTitle)
      : null;
  const status = anime.episodeReleaseStatus === 'Delayed' || anime.episodeReleaseStatus === 'Cancelled'
    ? createTextElement('p', 'episode-source-status', anime.episodeReleaseStatus)
    : null;

  content.append(heading);
  if (episode) content.append(episode);
  if (status) content.append(status);
  const genres = getEpisodeGenres(anime);
  if (genres) content.append(genres);
  content.append(createReleaseMetadata(entry), createCountdown(entry));

  if (typeof anime.episodeReleaseNotes === 'string' && anime.episodeReleaseNotes.trim()) {
    content.append(createTextElement('p', 'episode-release-notes', anime.episodeReleaseNotes.trim()));
  }

  const actions = createTextElement('div', 'episode-card-actions');
  const detailsLink = createTextElement('a', 'btn-outline', 'See details');
  detailsLink.href = getAnimePath(anime);
  actions.append(detailsLink);
  if (featured) {
    const destination = getStreamingDestination(anime);
    if (destination) {
      const watchLink = createTextElement('a', 'btn-primary', 'Watch now');
      watchLink.href = destination.url;
      watchLink.target = '_blank';
      watchLink.rel = 'noopener noreferrer';
      watchLink.setAttribute('aria-label', `${destination.name}: ${anime.title || 'anime'}`);
      actions.append(watchLink);
    }
  }
  content.append(actions);
  card.append(createPoster(anime, featured), content);
  return card;
}

function updateEpisodeCountdowns(now = Date.now()) {
  if (document.hidden) return;
  let shouldRerender = false;
  document.querySelectorAll('[data-episode-countdown][data-release-instant]').forEach(countdown => {
    const releaseInstant = Number(countdown.dataset.releaseInstant);
    const state = getEpisodeCountdownState(releaseInstant, countdown.dataset.releaseStatus, now);
    if (countdown.dataset.state === 'releasing' && state === 'released') shouldRerender = true;
    setCountdownState(countdown, state, now);
  });
  if (shouldRerender) renderEpisodeCountdowns();
}

function renderEpisodeCountdowns() {
  if (!episodeSchedulesLoaded) return;
  if (episodeScheduleError && !episodeScheduleRecords.length) {
    renderEpisodeScheduleError();
    return;
  }
  const now = Date.now();
  episodeEntries = getEpisodeEntries(now);
  featuredEpisodes = episodeEntries.filter(({ state }) =>
    state === 'upcoming' || state === 'unknown' || state === 'releasing'
  );
  featuredIndex = featuredEpisodes.length ? featuredIndex % featuredEpisodes.length : 0;

  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'your local timezone';
  $('episodeCountdownNote').textContent =
    `Published Animoro episode dates are shown in ${timezone.replace(/_/g, ' ')} when an exact time is available. Recurring weekly broadcasts are not episode-specific.`;

  const feature = $('featuredEpisode');
  if (featuredEpisodes.length) {
    feature.replaceChildren(createEpisodeCard(featuredEpisodes[featuredIndex], true));
  } else {
    const message = episodeEntries.length
      ? 'No upcoming episode schedules are currently available.'
      : 'No published episode schedules are currently available.';
    feature.replaceChildren(createTextElement('p', 'episode-schedule-message', message));
  }

  const navigation = $('episodeFeatureNavigation');
  navigation.hidden = featuredEpisodes.length < 2;
  $('episodeFeaturePosition').textContent = featuredEpisodes.length
    ? `${featuredIndex + 1} of ${featuredEpisodes.length}`
    : '';

  const grid = $('episodeScheduleGrid');
  grid.replaceChildren(...episodeEntries.map(entry => createEpisodeCard(entry)));
  updateEpisodeCountdowns(now);
}

function renderEpisodeScheduleError() {
  const feature = $('featuredEpisode');
  const message = createTextElement(
    'p',
    'episode-schedule-message',
    'Published episode schedules could not be loaded. Please try again.'
  );
  message.setAttribute('role', 'alert');
  const retry = createTextElement('button', 'btn-outline', 'Retry');
  retry.type = 'button';
  retry.addEventListener('click', () => loadEpisodeSchedules(true), { once: true });
  feature.replaceChildren(message, retry);
  $('episodeFeatureNavigation').hidden = true;
  $('episodeScheduleGrid').replaceChildren();
}

async function loadEpisodeSchedules(showLoadingState = false) {
  const wasLoaded = episodeSchedulesLoaded;
  if (showLoadingState && !wasLoaded) {
    $('featuredEpisode').replaceChildren(
      createTextElement('p', 'episode-schedule-message', 'Loading published episode schedules...')
    );
  }
  try {
    episodeScheduleRecords = await getPublishedAnimeSchedules();
    episodeSchedulesLoaded = true;
    episodeScheduleError = false;
    renderEpisodeCountdowns();
  } catch (error) {
    handleFirestoreError(error, 'list', 'anime');
    episodeSchedulesLoaded = true;
    episodeScheduleError = true;
    if (wasLoaded && episodeScheduleRecords.length) {
      renderEpisodeCountdowns();
      const warning = createTextElement('p', 'episode-schedule-warning', 'Could not refresh published episode schedules; showing the last loaded data.');
      warning.setAttribute('role', 'status');
      $('featuredEpisode').prepend(warning);
    } else {
      renderEpisodeScheduleError();
    }
  }
}

function setupEpisodeControls() {
  $('episodeFeatureNavigation').addEventListener('click', event => {
    const button = event.target.closest('[data-feature-step]');
    if (!button || !featuredEpisodes.length) return;
    const step = Number(button.dataset.featureStep);
    featuredIndex = (featuredIndex + step + featuredEpisodes.length) % featuredEpisodes.length;
    renderEpisodeCountdowns();
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateEpisodeCountdowns();
  });
  const stopTimers = () => {
    window.clearInterval(countdownInterval);
    window.clearInterval(episodeRefreshInterval);
    countdownInterval = null;
    episodeRefreshInterval = null;
  };
  const startTimers = () => {
    stopTimers();
    countdownInterval = window.setInterval(updateEpisodeCountdowns, 1000);
    episodeRefreshInterval = window.setInterval(() => {
      if (!document.hidden) loadEpisodeSchedules();
    }, EPISODE_SCHEDULE_REFRESH_MS);
  };
  window.addEventListener('pagehide', stopTimers);
  window.addEventListener('pageshow', startTimers);
  startTimers();
}

function setupTabs() {
  const tabs = $('weekTabs');
  const select = index => {
    tabs.querySelectorAll('[role="tab"]').forEach(tab => tab.setAttribute('aria-selected', String(Number(tab.dataset.index) === index)));
    renderDay(index);
  };
  tabs.addEventListener('click', event => {
    const tab = event.target.closest('[role="tab"]');
    if (tab) select(Number(tab.dataset.index));
  });
  tabs.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const current = Number(document.activeElement?.dataset.index ?? 0);
    const next = (current + (event.key === 'ArrowRight' ? 1 : -1) + 7) % 7;
    tabs.querySelector(`[data-index="${next}"]`)?.focus();
    select(next);
  });
  $('scheduleType').addEventListener('change', () => {
    const selected = tabs.querySelector('[aria-selected="true"]');
    renderDay(Number(selected?.dataset.index || 0));
  });
}

async function loadSeason() {
  const grid = $('seasonNowGrid');
  showLoading(grid, 12);
  try {
    const { items } = await getCurrentSeasonAnime({ limit: 24, orderBy: 'score', sort: 'desc' });
    const list = fillPosters(grid, items, { limit: 18 });
    const sample = list.find(anime => anime.season && anime.releaseYear);
    if (sample) {
      $('seasonNowHeading').textContent = `${sample.season} ${sample.releaseYear}`;
      $('seasonNowLink').href = `/discover?season=${sample.season.toLowerCase()}&year=${sample.releaseYear}&sort=score`;
    }
  } catch (error) {
    showError(grid, null, loadSeason);
  }
}

async function loadUpcoming() {
  const list = $('upcomingSoon');
  list.innerHTML = '<div class="home-loading-state"><span class="home-loading-line"></span><span class="home-loading-line"></span></div>';
  try {
    const { items } = await getUpcomingAnime({ limit: 12 });
    const safe = safeList(items).slice(0, 8);
    if (!safe.length) { showState(list, { title: 'No upcoming releases listed', message: 'Check back soon.' }); return; }
    list.replaceChildren(...safe.map(anime => createWideCard(anime, {
      note: anime.releaseDate ? `Expected ${formatDate(anime.releaseDate)}` : (anime.season ? `${anime.season} ${anime.releaseYear}` : 'Release date not announced'),
    })));
  } catch (error) {
    showError(list, null, loadUpcoming);
  }
}

function init() {
  setupMobileNav();
  setupTabs();
  setupEpisodeControls();
  loadEpisodeSchedules();
  loadWeek().then(() => { loadSeason(); loadUpcoming(); });
}

init();
