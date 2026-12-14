/** /schedule — weekly broadcast timeline, this season and upcoming releases. */
import { setupMobileNav, formatDate } from './ui.js';
import { getAllAnimeSchedules, getCurrentSeasonAnime, getUpcomingAnime } from './anime-api.js';
import { el, createWideCard, fillPosters, showError, showLoading, showState, safeList } from './components.js';
import { escapeHtml } from './html-utils.js';
import { handleFirestoreError } from './firebase-init.js';
import { getPublishedAnimeSchedules } from './anime-schedule-data.js';
import {
  createEpisodeCountdown,
  findEpisodeScheduleForAnime,
  updateEpisodeCountdowns,
} from './episode-countdown.js';

const $ = id => document.getElementById(id);
const DAYS = ['sundays', 'mondays', 'tuesdays', 'wednesdays', 'thursdays', 'fridays', 'saturdays'];
const EPISODE_SCHEDULE_REFRESH_MS = 15 * 60 * 1000;
let schedule = [];
let episodeScheduleRecords = [];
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
    items.append(...list.map(anime => {
      const card = createWideCard(anime, {
        note: [anime.episodes ? `${anime.episodes} episodes` : '', anime.studio].filter(Boolean).join(' · '),
      });
      card.classList.add('schedule-wide-card');
      card.querySelector('.wide-card-body').append(
        createEpisodeCountdown(
          anime,
          findEpisodeScheduleForAnime(anime, episodeScheduleRecords)
        )
      );
      return card;
    }));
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
    schedule = safeList(items).map(anime => ({ anime, at: localSlot(anime.broadcast) })).filter(entry => entry.at);
    if (stale) $('tzNote').textContent += ' Showing cached data while the live schedule reconnects.';
    renderDay(todayIndex);
  } catch (error) {
    showError(timeline, null, loadWeek);
  }
}

function refreshVisibleCountdowns() {
  if (!document.hidden) updateEpisodeCountdowns(document.getElementById('dayTimeline'));
}

async function loadEpisodeSchedules() {
  try {
    episodeScheduleRecords = await getPublishedAnimeSchedules();
    const selected = $('weekTabs').querySelector('[aria-selected="true"]');
    renderDay(Number(selected?.dataset.index || 0));
  } catch (error) {
    handleFirestoreError(error, 'list', 'anime');
  }
}

function setupEpisodeTimers() {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshVisibleCountdowns();
  });
  const stopTimers = () => {
    window.clearInterval(countdownInterval);
    window.clearInterval(episodeRefreshInterval);
    countdownInterval = null;
    episodeRefreshInterval = null;
  };
  const startTimers = () => {
    stopTimers();
    countdownInterval = window.setInterval(refreshVisibleCountdowns, 1000);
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
  setupEpisodeTimers();
  loadEpisodeSchedules();
  loadWeek().then(() => { loadSeason(); loadUpcoming(); });
}

init();
