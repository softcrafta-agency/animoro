import { initShell } from './shell.js';
import { escapeHtml } from './html-utils.js';
import { deriveLiveEventStatus } from './live-event-status.js';
import { setLiveDataContainerVisibility } from './live-section-core.js';
import { getLiveEventDetailUrl, shouldNavigateFromLiveCard } from './live-card-navigation-core.js';

initShell();

const $ = selector => document.querySelector(selector);
const TIME_ZONE = 'Asia/Kolkata';
const pathParts = window.location.pathname.split('/').filter(Boolean);
const eventSlug = pathParts[0] === 'live' ? pathParts[1] : null;
let pendingLoad = null;
let selectedArchiveYear = 'all';
let archiveRecords = [];
let dashboardState = { events: [], announcements: [], streams: [] };
let pastVisibleCount = 12;
let archiveVisibleCount = 12;

function timestampValue(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatInIndia(date) {
  if (!date) return '';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: TIME_ZONE,
  }).format(date);
}

function formatArchiveDate(date) {
  if (!date) return '';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: TIME_ZONE,
  }).format(date);
}

function safeHttpUrl(value) {
  if (typeof value === 'string' && /^\/(?!\/)/.test(value)) return value;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function dateKey(value) {
  const date = timestampValue(value);
  return date ? new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date) : '';
}

function addDays(key, count) {
  const date = new Date(`${key}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function getWeekStart(now) {
  const today = dateKey(now);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, weekday: 'short' }).format(now);
  const daysSinceMonday = ({ Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 })[weekday] ?? 0;
  return addDays(today, -daysSinceMonday);
}

function statusLabel(status) {
  return ({
    upcoming: 'UPCOMING',
    ongoing: 'LIVE',
    completed: 'COMPLETED',
    cancelled: 'CANCELLED',
    rescheduled: 'RESCHEDULED',
  })[status] || String(status || 'upcoming').toUpperCase();
}

function countdown(date) {
  if (!date) return '';
  const diff = date.getTime() - Date.now();
  if (diff <= 0) return '';
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  return `${days}d ${hours}h ${minutes}m`;
}

function sourceAttribution(record) {
  const sourceUrl = safeHttpUrl(record.sourceUrl || record.officialWebsite);
  if (!sourceUrl || !record.sourceName) return '';
  return `<span class="source-attribution">Official source:
    <a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(record.sourceName)}</a>
  </span>`;
}

function empty(message) {
  return `<div class="live-empty">${escapeHtml(message)}</div>`;
}

function eventCard(event) {
  const start = timestampValue(event.startAt);
  const sourcePublishedAt = timestampValue(event.sourcePublishedAt || event.sourcePublicationDate);
  const addedAt = timestampValue(event.dateAddedToAnimoro || event.createdAt);
  const status = deriveLiveEventStatus(event);
  const isUpcoming = ['upcoming', 'rescheduled'].includes(status);
  const bannerUrl = safeHttpUrl(event.bannerUrl || event.coverImageUrl) || '/animoro-logo-circle.png';
  const detailUrl = getLiveEventDetailUrl(event);
  if (!detailUrl) return '';
  return `<article class="event-card" data-event-card="${escapeHtml(detailUrl)}">
    <img src="${escapeHtml(bannerUrl)}" alt="${escapeHtml(`${event.title || 'Event'} thumbnail`)}" loading="lazy" />
    <div class="event-card-body">
      <span class="status ${status === 'ongoing' ? 'status-live' : ''}">${escapeHtml(statusLabel(status))}</span>
      ${event.category ? `<span class="status">${escapeHtml(event.category.replaceAll('_', ' '))}</span>` : ''}
      <h3><a class="event-card-title" href="${escapeHtml(detailUrl)}">${escapeHtml(event.title || 'Untitled event')}</a></h3>
      ${start ? `<time datetime="${start.toISOString()}">${escapeHtml(formatInIndia(start))} (India time)</time>` : ''}
      ${event.location ? `<p class="event-location">${escapeHtml(event.location)}</p>` : ''}
      ${isUpcoming && start ? `<strong class="countdown" data-countdown="${start.toISOString()}">${escapeHtml(countdown(start))}</strong>` : ''}
      ${sourceAttribution(event)}
      ${sourcePublishedAt ? `<time>Source published: ${escapeHtml(formatInIndia(sourcePublishedAt))} (India time)</time>` : ''}
      ${addedAt ? `<time>Added to Animoro: ${escapeHtml(formatInIndia(addedAt))} (India time)</time>` : ''}
      <a class="live-button compact event-card-action" href="${escapeHtml(detailUrl)}">Event details</a>
    </div>
  </article>`;
}

function historicalEventCard(event) {
  const start = timestampValue(event.startAt);
  const end = timestampValue(event.endAt);
  const businessStart = timestampValue(event.businessStartAt);
  const businessEnd = timestampValue(event.businessEndAt);
  const sourcePublishedAt = timestampValue(event.sourcePublishedAt || event.sourcePublicationDate);
  const addedAt = timestampValue(event.dateAddedToAnimoro || event.createdAt);
  const bannerUrl = safeHttpUrl(event.bannerUrl || event.coverImageUrl) || '/animoro-logo-circle.png';
  const sourceUrl = safeHttpUrl(event.sourceUrl);
  const dateRange = start && end
    ? `${escapeHtml(formatArchiveDate(start))} — ${escapeHtml(formatArchiveDate(end))}`
    : start ? escapeHtml(formatArchiveDate(start)) : '';
  const detailUrl = getLiveEventDetailUrl(event);
  return `<article class="event-card historical-event-card"${detailUrl ? ` data-event-card="${escapeHtml(detailUrl)}"` : ''}>
    <img src="${escapeHtml(bannerUrl)}" alt="${escapeHtml(`${event.title || 'Historical event'} thumbnail`)}" loading="lazy" />
    <div class="event-card-body">
      <span class="status status-completed">COMPLETED</span>
      ${event.category ? `<span class="status">${escapeHtml(event.category.replaceAll('_', ' '))}</span>` : ''}
      <h3>${detailUrl ? `<a href="${escapeHtml(detailUrl)}">${escapeHtml(event.title || 'Historical event')}</a>` : escapeHtml(event.title || 'Historical event')}</h3>
      ${dateRange ? `<time>${dateRange} (India time)</time>` : ''}
      ${businessStart && businessEnd ? `<time>Business days: ${escapeHtml(formatArchiveDate(businessStart))} — ${escapeHtml(formatArchiveDate(businessEnd))}</time>` : ''}
      ${event.venue || event.location ? `<p class="event-location">${escapeHtml([event.venue, event.location].filter(Boolean).join(' · '))}</p>` : ''}
      ${event.organizer ? `<p class="event-organizer">Organizer: ${escapeHtml(event.organizer)}</p>` : ''}
      ${event.description ? `<p>${escapeHtml(event.description)}</p>` : ''}
      ${sourceUrl ? `<span class="source-attribution">Official source: <a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(event.sourceName || 'Official source')}</a></span>` : ''}
      ${sourcePublishedAt ? `<time>Source published: ${escapeHtml(formatInIndia(sourcePublishedAt))} (India time)</time>` : ''}
      ${addedAt ? `<time>Added to Animoro: ${escapeHtml(formatInIndia(addedAt))} (India time)</time>` : ''}
      ${detailUrl ? `<a class="live-button compact" href="${escapeHtml(detailUrl)}">Event details</a>` : sourceUrl ? `<a class="live-button compact" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">Open official source</a>` : ''}
    </div>
  </article>`;
}

function announcementCard(item) {
  const publishedAt = timestampValue(item.sourcePublishedAt || item.publishedAt);
  const observedAt = timestampValue(item.dateAddedToAnimoro || item.observedAt || item.createdAt);
  const dateStatus = item.dateStatus ? item.dateStatus.replaceAll('-', ' ') : '';
  const sourceUrl = safeHttpUrl(item.sourceUrl);
  return `<article class="event-card announcement-card">
    <div class="event-card-body">
      <span class="status">${escapeHtml((item.classification || item.category || 'event_announcement').replaceAll('_', ' '))}</span>
      <h3>${escapeHtml(item.headline || 'Official update')}</h3>
      ${item.content ? `<p>${escapeHtml(item.content)}</p>` : ''}
      ${publishedAt ? `<time datetime="${publishedAt.toISOString()}">Source published: ${escapeHtml(formatInIndia(publishedAt))} (India time)</time>` : ''}
      ${observedAt ? `<time datetime="${observedAt.toISOString()}">Added to Animoro: ${escapeHtml(formatInIndia(observedAt))} (India time)</time>` : ''}
      ${dateStatus ? `<p class="date-status">Date status: ${escapeHtml(dateStatus)}</p>` : ''}
      ${sourceAttribution(item)}
      ${sourceUrl ? `<a class="live-button compact" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">Read at source</a>` : ''}
    </div>
  </article>`;
}

function renderArchive(records) {
  const now = new Date();
  archiveRecords = records.filter(record => {
    const start = timestampValue(record.startAt || record.eventStartAt);
    const end = timestampValue(record.endAt || record.eventEndAt);
    const completed = (end && end.getTime() < now.getTime()) ||
      (start && start.getTime() < now.getTime() && !end);
    return completed && ['event_report', 'archive'].includes(record.classification) &&
      safeHttpUrl(record.sourceUrl);
  }).sort((left, right) =>
    (timestampValue(right.endAt || right.eventEndAt || right.startAt)?.getTime() || 0) -
    (timestampValue(left.endAt || left.eventEndAt || left.startAt)?.getTime() || 0));

  const years = [...new Set(archiveRecords.map(record => {
    const date = timestampValue(record.endAt || record.eventEndAt || record.startAt || record.eventStartAt);
    return date ? String(date.getUTCFullYear()) : '';
  }).filter(Boolean))].sort((left, right) => Number(right) - Number(left));

  if (selectedArchiveYear !== 'all' && !years.includes(selectedArchiveYear)) selectedArchiveYear = 'all';
  const filters = $('#archiveYearFilters');
  if (filters) {
    filters.innerHTML = [
      `<button type="button" class="${selectedArchiveYear === 'all' ? 'active' : ''}" data-archive-year="all">All years</button>`,
      ...years.map(year => `<button type="button" class="${selectedArchiveYear === year ? 'active' : ''}" data-archive-year="${escapeHtml(year)}">${escapeHtml(year)}</button>`),
    ].join('');
    filters.querySelectorAll('[data-archive-year]').forEach(button => {
      button.addEventListener('click', () => {
        selectedArchiveYear = button.dataset.archiveYear;
        archiveVisibleCount = 12;
        renderArchive(archiveRecords);
      });
    });
  }

  const visible = selectedArchiveYear === 'all'
    ? archiveRecords
    : archiveRecords.filter(record => {
      const date = timestampValue(record.endAt || record.eventEndAt || record.startAt || record.eventStartAt);
      return date && date.getUTCFullYear() === Number(selectedArchiveYear);
    });
  const reportGrid = $('#reportGrid');
  if (setLiveDataContainerVisibility(reportGrid, visible)) {
    reportGrid.innerHTML = visible.slice(0, archiveVisibleCount).map(historicalEventCard).join('');
    bindLiveCardImageFallbacks(reportGrid);
    bindEventCardNavigation(reportGrid);
  }
  const archiveLoadMore = $('#archiveLoadMore');
  if (archiveLoadMore) {
    archiveLoadMore.hidden = !visible.length || visible.length <= archiveVisibleCount;
    archiveLoadMore.onclick = () => {
      archiveVisibleCount += 12;
      renderArchive(archiveRecords);
    };
  }
}

function renderOptionalGrid(selector, records, render) {
  const grid = $(selector);
  if (!grid) return;
  if (!setLiveDataContainerVisibility(grid, records)) return;
  grid.innerHTML = records.map(render).filter(Boolean).join('');
  bindLiveCardImageFallbacks(grid);
  bindEventCardNavigation(grid);
}

function bindLiveCardImageFallbacks(root) {
  root?.querySelectorAll('.event-card > img').forEach(image => {
    const applyFallback = () => {
      if (image.dataset.fallbackApplied === 'true') return;
      image.dataset.fallbackApplied = 'true';
      image.src = '/animoro-logo-circle.png';
    };
    image.addEventListener('error', applyFallback);
    if (image.complete && image.naturalWidth === 0) applyFallback();
  });
}

function bindEventCardNavigation(root) {
  root?.querySelectorAll('[data-event-card]').forEach(card => {
    card.setAttribute('tabindex', '0');
    card.setAttribute('role', 'link');
    card.addEventListener('click', event => {
      if (!shouldNavigateFromLiveCard(event.target)) return;
      window.location.assign(card.dataset.eventCard);
    });
    card.addEventListener('keydown', event => {
      if (event.target !== card) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        window.location.assign(card.dataset.eventCard);
      }
    });
  });
}

function deduplicateLiveRecords(records) {
  const seen = new Set();
  return (Array.isArray(records) ? records : []).filter(record => {
    if (!record) return false;
    const key = String(record.id || record.slug || record.sourceUrl || '');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function renderDashboard({ events = [], announcements = [], streams = [] }) {
  events = deduplicateLiveRecords(events);
  announcements = deduplicateLiveRecords(announcements);
  streams = deduplicateLiveRecords(streams);
  dashboardState = { events, announcements, streams };
  const now = new Date();
  const statuses = events.map(event => ({ ...event, currentStatus: deriveLiveEventStatus(event, now) }));
  const happening = statuses.filter(event =>
    event.classification !== 'trailer_premiere' && event.currentStatus === 'ongoing');
  const past = statuses
    .filter(event => event.currentStatus === 'completed')
    .sort((left, right) =>
      (timestampValue(right.endAt || right.startAt)?.getTime() || 0) -
      (timestampValue(left.endAt || left.startAt)?.getTime() || 0));
  const upcoming = statuses.filter(event =>
    event.startAt && event.classification !== 'trailer_premiere' &&
    ['upcoming', 'rescheduled'].includes(event.currentStatus) &&
    timestampValue(event.startAt)?.getTime() > now.getTime());
  const tomorrowKey = addDays(dateKey(now), 1);
  const todayKey = dateKey(now);
  const weekStart = getWeekStart(now);
  const weekEnd = addDays(weekStart, 6);
  const today = statuses.filter(event =>
    dateKey(event.startAt) === todayKey &&
    !happening.includes(event) &&
    ['upcoming', 'rescheduled'].includes(event.currentStatus));
  const tomorrow = upcoming.filter(event => dateKey(event.startAt) === tomorrowKey);
  const week = statuses.filter(event => {
    const key = dateKey(event.startAt);
    return key > tomorrowKey && key <= weekEnd &&
      upcoming.includes(event) && dateKey(event.startAt) !== tomorrowKey;
  });
  const upcomingBeyondWeek = upcoming.filter(event =>
    dateKey(event.startAt) > weekEnd &&
    dateKey(event.startAt) !== tomorrowKey);
  const allPremiereItems = [
    ...statuses.filter(event => event.classification === 'trailer_premiere' ||
      event.category === 'trailer_premiere'),
    ...announcements.filter(item => item.classification === 'trailer_premiere'),
  ];
  const premieres = allPremiereItems.filter(item =>
    timestampValue(item.trailerPremiereAt || item.startAt)?.getTime() > now.getTime() ||
    item.dateStatus === 'date-not-verified');
  const featured = statuses.find(event => event.featured) || happening[0] || upcoming.find(event => event.currentStatus !== 'cancelled');
  const featuredBanner = safeHttpUrl(featured?.bannerUrl);

  const featuredRecent = happening;
  const liveNowCount = $('#liveNowCount');
  if (liveNowCount) {
    liveNowCount.textContent = String(featuredRecent.length);
    liveNowCount.hidden = !featuredRecent.length;
  }
  renderOptionalGrid('#liveNowGrid', featuredRecent, eventCard);
  renderOptionalGrid('#pastGrid', past.slice(0, pastVisibleCount), eventCard);
  const pastLoadMore = $('#pastLoadMore');
  if (pastLoadMore) {
    pastLoadMore.hidden = past.length <= pastVisibleCount;
    pastLoadMore.onclick = () => {
      pastVisibleCount += 12;
      renderDashboard(dashboardState);
    };
  }
  renderOptionalGrid('#upcomingGrid', upcomingBeyondWeek, eventCard);
  renderOptionalGrid('#todayGrid', today, eventCard);
  renderOptionalGrid('#tomorrowGrid', tomorrow, eventCard);
  renderOptionalGrid('#weekGrid', week, eventCard);
  renderOptionalGrid('#premiereGrid', premieres, item => item.startAt ? eventCard(item) : announcementCard(item));
  const eventById = new Map(events.map(event => [event.id, event]));
  const eventBySlug = new Map(events.map(event => [event.slug, event]));
  const publicStreams = streams.filter(stream => safeHttpUrl(stream.url));
  renderOptionalGrid('#streamGrid', publicStreams, stream => {
      const event = eventById.get(stream.eventId) || eventBySlug.get(stream.eventSlug);
      const title = stream.title || event?.title || 'Official livestream';
      const source = safeHttpUrl(stream.url);
      return `<article class="event-card"><div class="event-card-body">
        <span class="status">${escapeHtml(stream.type || (stream.url?.includes('youtu') ? 'livestream' : 'official video'))}</span>
        <h3>${escapeHtml(title)}</h3>
        ${event?.slug ? `<p><a href="/live/${encodeURIComponent(event.slug)}">Event details</a></p>` : ''}
        <a class="live-button compact" href="${escapeHtml(source)}" target="_blank" rel="noopener noreferrer">Watch / replay</a>
      </div></article>`;
    });
  const sortedAnnouncements = [...announcements]
    .filter(item => ['event_announcement', 'opportunity'].includes(item.classification || item.category))
    .sort((left, right) =>
    (timestampValue(right.sourcePublishedAt || right.publishedAt || right.observedAt)?.getTime() || 0) -
    (timestampValue(left.sourcePublishedAt || left.publishedAt || left.observedAt)?.getTime() || 0));
  renderOptionalGrid('#announcementGrid', sortedAnnouncements.slice(0, 12), announcementCard);
  renderArchive([
    ...statuses.filter(event =>
      ['event_report', 'archive'].includes(event.classification) ||
      event.status === 'completed'),
    ...announcements.filter(item =>
      ['event_report', 'archive'].includes(item.classification || item.category)),
  ]);

  const featuredContainer = $('#featuredEvent');
  if (setLiveDataContainerVisibility(featuredContainer, featured ? [featured] : [])) {
    featuredContainer.innerHTML = `
    ${featuredBanner ? `<img class="featured-banner" src="${escapeHtml(featuredBanner)}" alt="" />` : ''}
    <div class="featured-copy">
      <span class="status ${featured.currentStatus === 'ongoing' ? 'status-live' : ''}">${escapeHtml(statusLabel(featured.currentStatus))}</span>
      <h2>${escapeHtml(featured.title || 'Featured event')}</h2>
      ${featured.description ? `<p>${escapeHtml(featured.description)}</p>` : ''}
      ${sourceAttribution(featured)}
      <a class="live-button" href="/live/${encodeURIComponent(featured.slug)}">Event details</a>
    </div>`;
  }
  setupLiveBrowserControls();
}

function setupLiveBrowserControls() {
  const search = $('#liveSearch');
  const category = $('#liveCategory');
  const date = $('#liveDate');
  const sort = $('#liveSort');
  if (!search || !category || !date || !sort) return;

  const categories = [...new Set(dashboardState.events.map(event => event.category).filter(Boolean))]
    .sort((left, right) => left.localeCompare(right));
  const currentCategory = category.value || 'all';
  category.innerHTML = `<option value="all">All categories</option>${categories.map(value =>
    `<option value="${escapeHtml(value)}">${escapeHtml(value.replaceAll('_', ' '))}</option>`).join('')}`;
  if (categories.includes(currentCategory)) category.value = currentCategory;

  if (category.dataset.liveBound === 'true') return;
  category.dataset.liveBound = 'true';
  const apply = () => {
    const query = search.value.trim().toLowerCase();
    const categoryValue = category.value;
    const dateValue = date.value;
    let filtered = dashboardState.events.filter(event => {
      const searchable = `${event.title || ''} ${event.category || ''} ${event.description || ''}`.toLowerCase();
      if (query && !searchable.includes(query)) return false;
      if (categoryValue !== 'all' && event.category !== categoryValue) return false;
      if (dateValue) {
        const start = timestampValue(event.startAt);
        if (!start || dateKey(start) !== dateValue) return false;
      }
      return true;
    });
    filtered = [...filtered].sort((left, right) => {
      if (sort.value === 'title') return String(left.title || '').localeCompare(String(right.title || ''));
      const leftTime = timestampValue(left.startAt)?.getTime() || 0;
      const rightTime = timestampValue(right.startAt)?.getTime() || 0;
      return sort.value === 'latest' ? rightTime - leftTime : leftTime - rightTime;
    });
    renderDashboard({ events: filtered, announcements: dashboardState.announcements, streams: dashboardState.streams });
  };
  search.addEventListener('input', apply);
  category.addEventListener('change', apply);
  date.addEventListener('change', apply);
  sort.addEventListener('change', apply);
}

function youtubeId(url = '') {
  try {
    const parsed = new URL(url);
    if (!['youtube.com', 'www.youtube.com', 'youtu.be', 'www.youtu.be'].includes(parsed.hostname)) return null;
    const id = parsed.hostname.includes('youtu.be')
      ? parsed.pathname.slice(1)
      : parsed.searchParams.get('v') || parsed.pathname.split('/').filter(Boolean).at(-1);
    return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
  } catch {
    return null;
  }
}

function videoEmbed(video) {
  const id = youtubeId(safeHttpUrl(video.url));
  if (!id) return '';
  return `<div class="youtube-lazy" data-youtube-id="${escapeHtml(id)}">
    <img src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="" loading="lazy" />
    <button type="button" aria-label="Play video">▶</button>
  </div>`;
}

function bindLazyPlayers(root = document) {
  root.querySelectorAll('.youtube-lazy').forEach(player => {
    player.querySelector('button')?.addEventListener('click', () => {
      const id = player.dataset.youtubeId;
      player.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1" title="Official event video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    }, { once: true });
  });
}

function programmeStatus(programme, eventTimezone) {
  const start = timestampValue(programme.startAt) || localWallTime(programme.startLocal, programme.timezone || eventTimezone);
  const end = timestampValue(programme.endAt) || localWallTime(programme.endLocal, programme.timezone || eventTimezone);
  const now = Date.now();
  if (programme.status === 'completed' || (end && end.getTime() < now)) return 'COMPLETED';
  if (start && start.getTime() <= now && (!end || end.getTime() >= now)) return 'IN PROGRESS';
  return 'UPCOMING';
}

function localWallTime(value, timeZone) {
  if (!value || !timeZone) return null;
  const normalized = String(value).includes('T') ? String(value) : `${value}T00:00`;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(normalized);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  try {
    const utcGuess = Date.UTC(+year, +month - 1, +day, +hour, +minute);
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(utcGuess));
    const get = type => parts.find(part => part.type === type)?.value;
    const represented = Date.UTC(+get('year'), +get('month') - 1, +get('day'), +get('hour'), +get('minute'));
    return new Date(utcGuess + utcGuess - represented);
  } catch {
    return null;
  }
}

function renderDetail(data) {
  const { event, announcements = [], eventDays = [], eventStages = [], programmes = [], streams = [] } = data;
  if (!event) {
    $('#liveDashboard').innerHTML = `<section class="live-detail"><h1>Event not found</h1><p>This live event may no longer be available.</p><a href="/live">Back to LIVE</a></section>`;
    return;
  }
  const title = `${event.title} — Animoro LIVE`;
  const canonical = `https://www.animoro.in/live/${encodeURIComponent(event.slug)}`;
  const start = timestampValue(event.startAt);
  const end = timestampValue(event.endAt);
  document.title = title;
  document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical);
  document.querySelector('meta[property="og:url"]')?.setAttribute('content', canonical);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
  document.querySelector('meta[name="description"]')?.setAttribute('content',
    event.description || `Official details and announcements for ${event.title}.`);
  document.querySelector('meta[property="og:description"]')?.setAttribute('content',
    event.description || `Official details and announcements for ${event.title}.`);
  const bannerUrl = safeHttpUrl(event.bannerUrl);
  const officialWebsite = safeHttpUrl(event.officialWebsite);
  if (bannerUrl) document.querySelector('meta[property="og:image"]')?.setAttribute('content', bannerUrl);
  document.querySelector('script[data-live-event]')?.remove();
  if (start && event.verificationStatus === 'verified') {
    const structuredData = {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: event.title,
      startDate: start.toISOString(),
      eventStatus: event.status === 'cancelled'
        ? 'https://schema.org/EventCancelled'
        : event.status === 'rescheduled'
          ? 'https://schema.org/EventRescheduled'
          : 'https://schema.org/EventScheduled',
      ...(end ? { endDate: end.toISOString() } : {}),
      ...(event.description ? { description: event.description } : {}),
      ...(event.location ? { location: { '@type': 'Place', name: event.location } } : {}),
      ...(bannerUrl ? { image: [bannerUrl] } : {}),
      ...(officialWebsite ? { url: officialWebsite } : {}),
    };
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.dataset.liveEvent = 'true';
    script.textContent = JSON.stringify(structuredData);
    document.head.append(script);
  }
  $('#livePageTitle').textContent = event.title || 'Animoro LIVE';
  $('#livePageIntro').textContent = event.description || '';

  const eventStreams = streams.filter(item => item.eventId === event.id || item.eventSlug === event.slug);
  const verifiedStreams = eventStreams.filter(item =>
    item.publicationStatus === 'published' || item.verificationStatus === 'verified' || item.verified === true);
  const primaryStream = verifiedStreams.find(item => item.primary) || verifiedStreams[0];
  const sortedDays = eventDays
    .filter(day => day.eventId === event.id || day.eventSlug === event.slug)
    .sort((left, right) => (left.order || 0) - (right.order || 0));
  const trailerUrl = [
    event.trailerUrl,
    event.youtubeTrailerUrl,
    event.youtubeUrl,
  ].map(safeHttpUrl).find(url => youtubeId(url))
    || streams.find(item =>
      youtubeId(safeHttpUrl(item.url)) &&
      /trailer/i.test(`${item.title || ''} ${item.kind || ''} ${item.type || ''}`)
    )?.url;
  const trailerEmbed = trailerUrl ? videoEmbed({ url: trailerUrl }) : '';
  let activeDay = sortedDays[0];
  const renderEventDetail = () => {
    const dayStages = eventStages
      .filter(stage => stage.eventId === event.id || stage.eventSlug === event.slug)
      .filter(stage => !activeDay || stage.dayId === activeDay.id)
      .sort((left, right) => (left.order || 0) - (right.order || 0));
    const eventAnnouncements = announcements
      .filter(item => item.eventId === event.id || item.eventSlug === event.slug);
    const status = deriveLiveEventStatus(event);
    $('#liveDashboard').innerHTML = `<section class="live-detail">
      ${bannerUrl ? `<img class="detail-banner" src="${escapeHtml(bannerUrl)}" alt="" />` : ''}
      <section class="detail-meta">
        <h2>Event information</h2>
        ${event.description ? `<p class="detail-description">${escapeHtml(event.description)}</p>` : '<p class="information-unavailable">Event description information is not available.</p>'}
        <span class="status ${status === 'ongoing' ? 'status-live' : ''}">${escapeHtml(statusLabel(status))}</span>
        ${start ? `<p><strong>Date:</strong> <time datetime="${start.toISOString()}">${escapeHtml(formatInIndia(start))}${end ? ` — ${escapeHtml(formatInIndia(end))}` : ''} (India time)</time></p>` : '<p><strong>Date:</strong> <span class="information-unavailable">Date information is not available.</span></p>'}
        ${event.location ? `<p><strong>Location:</strong> ${escapeHtml([event.venue, event.location].filter(Boolean).join(' · '))}</p>` : '<p><strong>Location:</strong> <span class="information-unavailable">Location information is not available.</span></p>'}
        ${officialWebsite ? `<p><a href="${escapeHtml(officialWebsite)}" target="_blank" rel="noopener noreferrer">Official event website</a></p>` : ''}
        ${sourceAttribution(event)}
      </section>
      <section class="detail-section">
        <h2>Schedule</h2>
        ${sortedDays.length || dayStages.length || programmes.length
          ? `${sortedDays.length ? `<div class="coverage-tabs" role="tablist">${sortedDays.map((day, index) => `<button type="button" data-detail-day="${escapeHtml(day.id)}" class="${day.id === activeDay?.id ? 'active' : ''}">${escapeHtml(day.title || `Day ${index + 1}`)}</button>`).join('')}</div>` : ''}
             ${dayStages.length ? `<div class="stage-tabs" aria-label="Stages">${dayStages.map(stage => `<button type="button" data-stage-target="${escapeHtml(stage.id)}">${escapeHtml(stage.name || 'Stage')}</button>`).join('')}</div>` : ''}
             ${dayStages.length ? dayStages.map(stage => {
               const stageProgrammes = programmes
                 .filter(item => item.stageId === stage.id)
                 .sort((left, right) => (timestampValue(left.startAt)?.getTime() || 0) - (timestampValue(right.startAt)?.getTime() || 0));
               return `<article class="stage-block" data-stage-block="${escapeHtml(stage.id)}">
                 <h3>${escapeHtml(stage.name || 'Stage')}</h3>
                 ${stageProgrammes.length ? stageProgrammes.map(programme => {
                   const programmeStart = timestampValue(programme.startAt) || localWallTime(programme.startLocal, programme.timezone || event.originalTimezone || event.timezone);
                   const programmeEnd = timestampValue(programme.endAt) || localWallTime(programme.endLocal, programme.timezone || event.originalTimezone || event.timezone);
                   return `<div class="programme">
                     <strong>${escapeHtml(programme.animeTitle || programme.title || 'Programme')}</strong>
                     <span>${escapeHtml(programmeStatus(programme, event.originalTimezone || event.timezone))}</span>
                     ${programme.description ? `<p>${escapeHtml(programme.description)}</p>` : ''}
                     ${programmeStart ? `<time>${escapeHtml(formatInIndia(programmeStart))}${programmeEnd ? ` — ${escapeHtml(formatInIndia(programmeEnd))}` : ''} (India time)</time>` : ''}
                   </div>`;
                 }).join('') : '<p class="information-unavailable">Schedule information is not available for this stage.</p>'}
               </article>`;
             }).join('') : '<p class="information-unavailable">Schedule information is not available.</p>'}`
          : '<p class="information-unavailable">Schedule information is not available.</p>'}
      </section>
      <section class="detail-section">
        <h2>Official YouTube trailer</h2>
        ${trailerEmbed || '<p class="information-unavailable">Official YouTube trailer information is not available.</p>'}
      </section>
      ${primaryStream && safeHttpUrl(primaryStream.url) ? `<div class="livestream-links"><a href="${escapeHtml(safeHttpUrl(primaryStream.url))}" target="_blank" rel="noopener noreferrer">Watch verified official livestream</a></div>${videoEmbed(primaryStream)}` : ''}
      ${verifiedStreams.length > 1 ? `<div class="livestream-links">${verifiedStreams.filter(item => item !== primaryStream && safeHttpUrl(item.url)).map(item => `<a href="${escapeHtml(safeHttpUrl(item.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title || 'Official livestream')}</a>`).join('')}</div>` : ''}
      ${dayStages.length || eventAnnouncements.length ? `<div class="detail-columns">
        ${eventAnnouncements.length ? `<section><h2>Official announcements</h2><div class="announcement-list">${eventAnnouncements.map(announcementCard).join('')}</div></section>` : ''}
      </div>` : ''}
    </section>`;
    bindLazyPlayers($('#liveDashboard'));
    document.querySelectorAll('[data-detail-day]').forEach(button => button.addEventListener('click', () => {
      activeDay = sortedDays.find(day => day.id === button.dataset.detailDay) || activeDay;
      renderEventDetail();
    }));
    document.querySelectorAll('[data-stage-target]').forEach(button => button.addEventListener('click', () => {
      document.querySelector(`[data-stage-block="${CSS.escape(button.dataset.stageTarget)}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  };
  renderEventDetail();
}

function setLoadingState(state, message, retry = false) {
  const liveState = $('#liveState');
  if (!liveState) return;
  liveState.dataset.state = state;
  liveState.innerHTML = `${escapeHtml(message)}${retry ? ' <button type="button" data-live-retry>Retry</button>' : ''}`;
  $('#liveDashboard')?.setAttribute('aria-busy', state === 'loading' ? 'true' : 'false');
}

async function loadHistoricalSeed() {
  try {
    const response = await fetch('/live-historical-events.json', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return [];
    const seed = await response.json();
    return Array.isArray(seed) ? seed.filter(item =>
      item.publicationStatus === 'published' &&
      item.visibility === 'public' &&
      ['verified', 'admin_verified'].includes(item.verificationStatus)) : [];
  } catch {
    return [];
  }
}

async function loadLiveData() {
  if (pendingLoad) return pendingLoad;
  pendingLoad = (async () => {
    setLoadingState('loading', 'Loading verified official anime events…');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    const seed = eventSlug ? await loadHistoricalSeed() : [];
    const seedEvent = eventSlug ? seed.find(item => item.slug === eventSlug) : null;
    try {
      const params = new URLSearchParams({ operation: 'live-public' });
      if (eventSlug) params.set('slug', eventSlug);
      const response = await fetch(`/api/analytics?${params}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        if (eventSlug && response.status === 404) {
          let robots = document.querySelector('meta[name="robots"]');
          if (!robots) {
            robots = document.createElement('meta');
            robots.name = 'robots';
            document.head.append(robots);
          }
          robots.content = 'noindex, nofollow';
          document.title = 'Live Event Not Found | Animoro';
          $('#liveDashboard').innerHTML = `<section class="live-detail"><h1>Event not found</h1><p>This live event may no longer be available or may not be published.</p><a href="/live">Back to LIVE</a></section>`;
          return;
        }
        throw new Error(payload?.error || `Live service returned HTTP ${response.status}.`);
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('Live service returned an invalid response. Please retry.');
      }
      if (!eventSlug && (!Array.isArray(payload.events) || !Array.isArray(payload.announcements))) {
        throw new Error('Live service returned incomplete event data. Please retry.');
      }
      if (!eventSlug && !Array.isArray(payload.streams)) payload.streams = [];
      if (!eventSlug) {
        const seenUrls = new Set(payload.events.map(item => safeHttpUrl(item.sourceUrl)).filter(Boolean));
        const seenIds = new Set(payload.events.map(item => item.id).filter(Boolean));
        payload.events = [
          ...payload.events,
          ...seed.filter(item => !seenUrls.has(safeHttpUrl(item.sourceUrl)) && !seenIds.has(item.id)),
        ];
      }
      setLoadingState('', '');
      if (eventSlug) {
        const apiEvent = payload.event && typeof payload.event === 'object' && !Array.isArray(payload.event)
          ? payload.event
          : null;
        if (!apiEvent && !seedEvent) {
          $('#liveDashboard').innerHTML = `<section class="live-detail"><h1>Event information not available</h1><p>We could not find current or archived information for this event.</p><a href="/live">Back to LIVE</a></section>`;
          return;
        }
        const mergedEvent = { ...seedEvent, ...apiEvent };
        renderDetail({
          ...payload,
          event: {
            ...mergedEvent,
            bannerUrl: mergedEvent.bannerUrl || mergedEvent.coverImageUrl || '',
            officialWebsite: mergedEvent.officialWebsite || mergedEvent.sourceUrl || '',
          },
        });
      } else {
        renderDashboard(payload);
      }
    } catch (error) {
      if (eventSlug && seedEvent) {
        setLoadingState('', '');
        renderDetail({
          event: {
            ...seedEvent,
            bannerUrl: seedEvent.bannerUrl || seedEvent.coverImageUrl || '',
            officialWebsite: seedEvent.officialWebsite || seedEvent.sourceUrl || '',
          },
          announcements: [],
          eventDays: [],
          eventStages: [],
          programmes: [],
          streams: [],
        });
        return;
      }
      const message = error?.name === 'AbortError'
        ? 'Live data took too long to load. Please try again.'
        : error?.message || 'Live data could not be loaded.';
      setLoadingState('error', message, true);
      if (!eventSlug) renderDashboard({ events: seed, announcements: [] });
      if (eventSlug) $('#liveDashboard').innerHTML = `<section class="live-detail"><h1>Event information not available</h1><p>Current event data could not be loaded. Please try again later.</p><a href="/live">Back to LIVE</a></section>`;
    } finally {
      clearTimeout(timeout);
      pendingLoad = null;
    }
  })();
  return pendingLoad;
}

$('#liveState')?.addEventListener('click', event => {
  if (event.target.closest('[data-live-retry]')) loadLiveData();
});

loadLiveData();
setInterval(() => {
  document.querySelectorAll('[data-countdown]').forEach(element => {
    const date = new Date(element.dataset.countdown);
    if (!Number.isNaN(date.getTime())) element.textContent = countdown(date);
  });
  if (!eventSlug && dashboardState.events.length) {
    renderDashboard(dashboardState);
  }
}, 30_000);
setInterval(() => {
  if (!eventSlug) loadLiveData();
}, 60_000);
