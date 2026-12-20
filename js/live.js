import { initShell } from './shell.js';
import { escapeHtml } from './html-utils.js';

initShell();

const $ = selector => document.querySelector(selector);
const TIME_ZONE = 'Asia/Kolkata';
const pathParts = window.location.pathname.split('/').filter(Boolean);
const eventSlug = pathParts[0] === 'live' ? pathParts[1] : null;
let pendingLoad = null;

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

function safeHttpUrl(value) {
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

function eventStatus(event, now = new Date()) {
  if (event.status === 'cancelled' || event.status === 'rescheduled') return event.status;
  const start = timestampValue(event.startAt);
  const end = timestampValue(event.endAt);
  if (start && start.getTime() > now.getTime()) return 'upcoming';
  if (start && end && end.getTime() < now.getTime()) return 'completed';
  if (start && start.getTime() <= now.getTime()) return 'ongoing';
  if (event.status === 'live' || event.status === 'ongoing') return 'ongoing';
  if (event.status === 'scheduled') return 'upcoming';
  return event.status || 'upcoming';
}

function statusLabel(status) {
  return ({
    upcoming: 'UPCOMING',
    ongoing: 'HAPPENING NOW',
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
  const status = eventStatus(event);
  const isUpcoming = ['upcoming', 'rescheduled'].includes(status);
  const bannerUrl = safeHttpUrl(event.bannerUrl);
  return `<article class="event-card">
    ${bannerUrl ? `<img src="${escapeHtml(bannerUrl)}" alt="" loading="lazy" />` : ''}
    <div class="event-card-body">
      <span class="status ${status === 'ongoing' ? 'status-live' : ''}">${escapeHtml(statusLabel(status))}</span>
      ${event.category ? `<span class="status">${escapeHtml(event.category.replaceAll('_', ' '))}</span>` : ''}
      <h3><a href="/live/${encodeURIComponent(event.slug)}">${escapeHtml(event.title || 'Untitled event')}</a></h3>
      ${start ? `<time datetime="${start.toISOString()}">${escapeHtml(formatInIndia(start))} (India time)</time>` : ''}
      ${event.location ? `<p class="event-location">${escapeHtml(event.location)}</p>` : ''}
      ${isUpcoming && start ? `<strong class="countdown" data-countdown="${start.toISOString()}">${escapeHtml(countdown(start))}</strong>` : ''}
      ${sourceAttribution(event)}
      <a class="live-button compact" href="/live/${encodeURIComponent(event.slug)}">Event details</a>
    </div>
  </article>`;
}

function announcementCard(item) {
  const publishedAt = timestampValue(item.sourcePublishedAt || item.publishedAt);
  const observedAt = timestampValue(item.observedAt);
  const date = publishedAt || observedAt;
  const dateLabel = publishedAt ? 'Source published' : 'Added to Animoro';
  const sourceUrl = safeHttpUrl(item.sourceUrl);
  return `<article class="event-card announcement-card">
    <div class="event-card-body">
      <span class="status">OFFICIAL ANNOUNCEMENT</span>
      <h3>${escapeHtml(item.headline || 'Official update')}</h3>
      ${item.content ? `<p>${escapeHtml(item.content)}</p>` : ''}
      ${date ? `<time datetime="${date.toISOString()}">${dateLabel}: ${escapeHtml(formatInIndia(date))} (India time)</time>` : ''}
      ${sourceAttribution(item)}
      ${sourceUrl ? `<a class="live-button compact" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">Read at source</a>` : ''}
    </div>
  </article>`;
}

function renderDashboard({ events = [], announcements = [] }) {
  const now = new Date();
  const statuses = events.map(event => ({ ...event, currentStatus: eventStatus(event, now) }));
  const happening = statuses.filter(event => event.currentStatus === 'ongoing');
  const upcoming = statuses.filter(event =>
    ['upcoming', 'rescheduled', 'cancelled'].includes(event.currentStatus));
  const tomorrowKey = addDays(dateKey(now), 1);
  const weekStart = getWeekStart(now);
  const weekEnd = addDays(weekStart, 6);
  const tomorrow = statuses.filter(event => dateKey(event.startAt) === tomorrowKey);
  const week = statuses.filter(event => {
    const key = dateKey(event.startAt);
    return key >= dateKey(now) && key <= weekEnd;
  });
  const premieres = statuses.filter(event =>
    event.category === 'trailer_premiere' && ['upcoming', 'rescheduled'].includes(event.currentStatus));
  const featured = statuses.find(event => event.featured) || happening[0] || upcoming.find(event => event.currentStatus !== 'cancelled');
  const featuredBanner = safeHttpUrl(featured?.bannerUrl);

  $('#liveNowCount').textContent = String(happening.length);
  $('#liveNowGrid').innerHTML = happening.length ? happening.map(eventCard).join('') : empty('No official anime events are happening right now.');
  $('#upcomingGrid').innerHTML = upcoming.length ? upcoming.map(eventCard).join('') : empty('No upcoming official events have been announced.');
  $('#tomorrowGrid').innerHTML = tomorrow.length ? tomorrow.map(eventCard).join('') : empty('No official events are listed for tomorrow.');
  $('#weekGrid').innerHTML = week.length ? week.map(eventCard).join('') : empty('No official events are listed for the rest of this week.');
  $('#premiereGrid').innerHTML = premieres.length ? premieres.map(eventCard).join('') : empty('No upcoming trailer premieres have been officially announced.');
  const sortedAnnouncements = [...announcements].sort((left, right) =>
    (timestampValue(right.sourcePublishedAt || right.publishedAt || right.observedAt)?.getTime() || 0) -
    (timestampValue(left.sourcePublishedAt || left.publishedAt || left.observedAt)?.getTime() || 0));
  $('#announcementGrid').innerHTML = sortedAnnouncements.length
    ? sortedAnnouncements.slice(0, 12).map(announcementCard).join('')
    : empty('No official announcements are available yet.');

  $('#featuredEvent').innerHTML = featured ? `
    ${featuredBanner ? `<img class="featured-banner" src="${escapeHtml(featuredBanner)}" alt="" />` : ''}
    <div class="featured-copy">
      <span class="status ${featured.currentStatus === 'ongoing' ? 'status-live' : ''}">${escapeHtml(statusLabel(featured.currentStatus))}</span>
      <h2>${escapeHtml(featured.title || 'Featured event')}</h2>
      ${featured.description ? `<p>${escapeHtml(featured.description)}</p>` : ''}
      ${sourceAttribution(featured)}
      <a class="live-button" href="/live/${encodeURIComponent(featured.slug)}">Event details</a>
    </div>` : empty('No verified official events have been announced yet.');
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
  let activeDay = sortedDays[0];
  const renderEventDetail = () => {
    const dayStages = eventStages
      .filter(stage => stage.eventId === event.id || stage.eventSlug === event.slug)
      .filter(stage => !activeDay || stage.dayId === activeDay.id)
      .sort((left, right) => (left.order || 0) - (right.order || 0));
    const eventAnnouncements = announcements
      .filter(item => item.eventId === event.id || item.eventSlug === event.slug);
    const status = eventStatus(event);
    $('#liveDashboard').innerHTML = `<section class="live-detail">
      ${bannerUrl ? `<img class="detail-banner" src="${escapeHtml(bannerUrl)}" alt="" />` : ''}
      <div class="detail-meta">
        <span class="status ${status === 'ongoing' ? 'status-live' : ''}">${escapeHtml(statusLabel(status))}</span>
        ${start ? `<time datetime="${start.toISOString()}">${escapeHtml(formatInIndia(start))} (India time)</time>` : ''}
        ${event.location ? `<p>${escapeHtml(event.location)}</p>` : ''}
        ${officialWebsite ? `<p><a href="${escapeHtml(officialWebsite)}" target="_blank" rel="noopener noreferrer">Official event website</a></p>` : ''}
        ${sourceAttribution(event)}
      </div>
      ${primaryStream && safeHttpUrl(primaryStream.url) ? `<div class="livestream-links"><a href="${escapeHtml(safeHttpUrl(primaryStream.url))}" target="_blank" rel="noopener noreferrer">Watch verified official livestream</a></div>${videoEmbed(primaryStream)}` : empty('No verified official livestream has been announced for this event.')}
      ${verifiedStreams.length > 1 ? `<div class="livestream-links">${verifiedStreams.filter(item => item !== primaryStream && safeHttpUrl(item.url)).map(item => `<a href="${escapeHtml(safeHttpUrl(item.url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title || 'Official livestream')}</a>`).join('')}</div>` : ''}
      ${sortedDays.length ? `<div class="coverage-tabs" role="tablist">${sortedDays.map((day, index) => `<button type="button" data-detail-day="${escapeHtml(day.id)}" class="${day.id === activeDay?.id ? 'active' : ''}">${escapeHtml(day.title || `Day ${index + 1}`)}</button>`).join('')}</div>` : ''}
      ${dayStages.length ? `<div class="stage-tabs" aria-label="Stages">${dayStages.map(stage => `<button type="button" data-stage-target="${escapeHtml(stage.id)}">${escapeHtml(stage.name || 'Stage')}</button>`).join('')}</div>` : ''}
      <div class="detail-columns">
        <section><h2>Official stage programme</h2>${dayStages.length ? dayStages.map(stage => {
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
                ${programmeStart ? `<time>${escapeHtml(formatInIndia(programmeStart))} — ${escapeHtml(formatInIndia(programmeEnd))} (India time)</time>` : ''}
              </div>`;
            }).join('') : empty('No stage programmes have been listed.')}</article>`;
        }).join('') : empty('No official stage programme has been announced.')}</section>
        <section><h2>Official announcements</h2><div class="announcement-list">
          ${eventAnnouncements.length ? eventAnnouncements.map(announcementCard).join('') : empty('No official event announcements are available.')}
        </div></section>
      </div>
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

async function loadLiveData() {
  if (pendingLoad) return pendingLoad;
  pendingLoad = (async () => {
    setLoadingState('loading', 'Loading verified official anime events…');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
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
      if (!response.ok) throw new Error(payload?.error || `Live service returned HTTP ${response.status}.`);
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('Live service returned an invalid response. Please retry.');
      }
      if (eventSlug
        ? !payload.event || typeof payload.event !== 'object' || Array.isArray(payload.event)
        : !Array.isArray(payload.events) || !Array.isArray(payload.announcements)) {
        throw new Error('Live service returned incomplete event data. Please retry.');
      }
      setLoadingState('', '');
      if (eventSlug) renderDetail(payload);
      else renderDashboard(payload);
    } catch (error) {
      const message = error?.name === 'AbortError'
        ? 'Live data took too long to load. Please try again.'
        : error?.message || 'Live data could not be loaded.';
      setLoadingState('error', message, true);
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
}, 30_000);
