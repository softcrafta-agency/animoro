/** /schedule — weekly broadcast timeline, this season and upcoming releases. */
import { setupMobileNav, formatDate } from './ui.js';
import { attachSuggestions } from './shell.js';
import { getAllAnimeSchedules, getCurrentSeasonAnime, getUpcomingAnime } from './anime-api.js';
import { el, createWideCard, fillPosters, showError, showLoading, showState, safeList } from './components.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';
import { getCurrentBroadcastInstant } from './anime-release-calendar.js';
import { createBroadcastCountdown, updateBroadcastCountdowns } from './broadcast-countdown.js';

const $ = id => document.getElementById(id);
let schedule = [];
let countdownInterval = null;
let scheduleCardObserver = null;
let activePeriod = 'today';
let selectedDateIndex = 0;

/** Convert this week's broadcast slot from its source timezone into a Date. */
export function localSlot(broadcast, reference = new Date()) {
  const viewerTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const instant = getCurrentBroadcastInstant(broadcast, reference, viewerTimezone);
  return instant === null ? null : new Date(instant);
}

function weekDates(reference = new Date()) {
  const start = new Date(reference);
  start.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return date;
  });
}

function dateInputValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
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

function makeTimelineSlot(time, list) {
  const slot = el('div', { className: 'timeline-slot' });
  slot.innerHTML = `<p class="timeline-time">${escapeHtml(time)}<small>${list.length} ${list.length === 1 ? 'show' : 'shows'}</small></p>`;
  const items = el('div', { className: 'timeline-items' });
  items.append(...list.map(anime => {
    const card = createWideCard(anime, {
      note: [anime.episodes ? `${anime.episodes} episodes` : '', anime.studio].filter(Boolean).join(' · '),
    });
    card.classList.add('schedule-wide-card');
    const poster = card.querySelector('.wide-card img');
    if (poster) {
      const artwork = poster.cloneNode();
      artwork.className = 'schedule-card-art';
      artwork.alt = '';
      artwork.setAttribute('aria-hidden', 'true');
      artwork.loading = 'lazy';
      artwork.decoding = 'async';
      artwork.width = 640;
      artwork.height = 360;
      artwork.src = getSafeImageUrl(
        anime.bannerImage || anime.backgroundImage || anime.coverImage || anime.poster,
        poster.src
      );
      card.prepend(artwork);
    }

    const titleLink = card.querySelector('.wide-card-body h3 a');
    if (titleLink) {
      const details = el('a', {
        className: 'schedule-card-details',
        href: titleLink.getAttribute('href'),
        'aria-label': `View ${anime.title || 'anime'} details`,
      });
      details.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"></path></svg>';
      card.append(details);
    }
    card.querySelector('.wide-card-body').append(createBroadcastCountdown(anime.broadcast));
    return card;
  }));
  slot.append(items);
  return slot;
}

function renderDay(index) {
  const timeline = $('dayTimeline');
  const dates = weekDates();
  const type = $('scheduleType').value;
  const entries = schedule
    .filter(entry => entry.at && (index === null || entry.at.toDateString() === dates[index].toDateString()))
    .filter(entry => !type || entry.anime.type === type)
    .sort((a, b) => a.at - b.at);
  if (!entries.length) {
    showState(timeline, { title: 'No broadcasts listed', message: 'Nothing in the catalogue airs on this day for the selected format.' });
    return;
  }
  const dateGroups = new Map();
  entries.forEach(entry => {
    const dateKey = entry.at.toDateString();
    if (!dateGroups.has(dateKey)) dateGroups.set(dateKey, { date: entry.at, entries: [] });
    dateGroups.get(dateKey).entries.push(entry);
  });
  const dayGroups = [...dateGroups.values()].map(({ date, entries: dayEntries }) => {
    const slots = new Map();
    dayEntries.forEach(entry => {
      const time = entry.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      if (!slots.has(time)) slots.set(time, []);
      slots.get(time).push(entry.anime);
    });
    const group = el('div', { className: `timeline-date-group${index === null ? ' is-week-view' : ''}` });
    if (index === null) {
      group.append(el('h3', {
        className: 'timeline-date-heading',
        text: date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }),
      }));
    }
    group.append(...[...slots].map(([time, list]) => makeTimelineSlot(time, list)));
    return group;
  });
  timeline.replaceChildren(...dayGroups);
  observeScheduleCards(timeline);
}

function observeScheduleCards(root) {
  scheduleCardObserver?.disconnect();
  const cards = root.querySelectorAll('.schedule-wide-card');
  if (!('IntersectionObserver' in window)) {
    cards.forEach(card => card.classList.add('is-visible'));
    return;
  }
  scheduleCardObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      scheduleCardObserver.unobserve(entry.target);
    });
  }, { rootMargin: '0px 0px -30px 0px', threshold: 0.06 });
  cards.forEach(card => scheduleCardObserver.observe(card));
}

function setSelectedTab(index) {
  selectedDateIndex = index;
  $('weekTabs').querySelectorAll('[role="tab"]').forEach(tab => {
    tab.setAttribute('aria-selected', String(Number(tab.dataset.index) === index));
  });
}

function setActivePeriod(period) {
  activePeriod = period;
  document.querySelectorAll('[data-schedule-period]').forEach(button => {
    const selected = button.dataset.schedulePeriod === period;
    button.classList.toggle('is-active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });

  const dates = weekDates();
  const datePicker = $('scheduleDate');
  if (period === 'week') {
    datePicker.value = dateInputValue(dates[0]);
    setSelectedTab(0);
    $('weekHeading').textContent = 'This week';
    renderDay(null);
    return;
  }

  const index = period === 'tomorrow' ? 1 : 0;
  datePicker.value = dateInputValue(dates[index]);
  $('weekHeading').textContent = dates[index].toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  setSelectedTab(index);
  renderDay(index);
}

async function loadWeek() {
  const timeline = $('dayTimeline');
  timeline.innerHTML = '<div class="home-loading-state"><span class="home-loading-line"></span><span class="home-loading-line"></span><span class="home-loading-line"></span></div>';
  const todayIndex = 0;
  renderTabs(todayIndex);
  const dates = weekDates();
  $('scheduleDate').min = dateInputValue(dates[0]);
  $('scheduleDate').max = dateInputValue(dates[dates.length - 1]);
  $('scheduleDate').value = dateInputValue(dates[0]);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  $('tzNote').textContent = `Times in ${timezone.replace(/_/g, ' ')}, converted from each anime's listed broadcast timezone.`;
  try {
    const { items, stale } = await getAllAnimeSchedules({ limit: 25, maxPages: 8 });
    const seen = new Set();
    schedule = safeList(items)
      .filter(anime => {
        const key = anime.malId ? `mal:${anime.malId}` : `title:${String(anime.title || '').trim().toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map(anime => ({ anime, at: localSlot(anime.broadcast) }))
      .filter(entry => entry.at);
    if (stale) $('tzNote').textContent += ' Showing cached data while the live schedule reconnects.';
    setActivePeriod(activePeriod);
  } catch (error) {
    showError(timeline, null, loadWeek);
  }
}

function refreshVisibleCountdowns() {
  if (!document.hidden) updateBroadcastCountdowns(document.getElementById('dayTimeline'));
}

function setupBroadcastTimer() {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshVisibleCountdowns();
  });
  const stopTimers = () => {
    window.clearInterval(countdownInterval);
    countdownInterval = null;
  };
  const startTimers = () => {
    stopTimers();
    countdownInterval = window.setInterval(refreshVisibleCountdowns, 1000);
  };
  window.addEventListener('pagehide', stopTimers);
  window.addEventListener('pageshow', startTimers);
  startTimers();
}

function setupTabs() {
  const tabs = $('weekTabs');
  const select = index => {
    activePeriod = 'date';
    document.querySelectorAll('[data-schedule-period]').forEach(button => {
      button.classList.remove('is-active');
      button.setAttribute('aria-pressed', 'false');
    });
    const date = weekDates()[index];
    $('scheduleDate').value = dateInputValue(date);
    $('weekHeading').textContent = date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    setSelectedTab(index);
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
  document.querySelector('.schedule-period-filters').addEventListener('click', event => {
    const button = event.target.closest('[data-schedule-period]');
    if (button) setActivePeriod(button.dataset.schedulePeriod);
  });
  $('scheduleDate').addEventListener('change', event => {
    const dateValue = event.currentTarget.value;
    const index = weekDates().findIndex(date => dateInputValue(date) === dateValue);
    if (index < 0) return;
    activePeriod = 'date';
    document.querySelectorAll('[data-schedule-period]').forEach(button => {
      button.classList.remove('is-active');
      button.setAttribute('aria-pressed', 'false');
    });
    $('weekHeading').textContent = weekDates()[index].toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    setSelectedTab(index);
    renderDay(index);
  });
  $('scheduleType').addEventListener('change', () => {
    renderDay(activePeriod === 'week' ? null : selectedDateIndex);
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
  attachSuggestions($('scheduleSearch'), {
    onSubmit: query => window.location.assign(query ? `/search.html?q=${encodeURIComponent(query)}` : '/search.html'),
  });
  setupBroadcastTimer();
  loadWeek().then(() => { loadSeason(); loadUpcoming(); });
}

init();
