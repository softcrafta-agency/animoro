import { collection, getDocs, onSnapshot, query, orderBy } from 'firebase/firestore';
import { db, isConfigured } from './firebase-init.js';
import { initShell } from './shell.js';
import { escapeHtml } from './html-utils.js';

initShell();

const $ = (selector) => document.querySelector(selector);
const pathParts = window.location.pathname.split('/').filter(Boolean);
const eventSlug = pathParts[0] === 'live' ? pathParts[1] : null;

function timestampValue(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function youtubeId(url = '') {
  const match = String(url).match(/(?:youtube\.com\/(?:watch\?v=|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  return match?.[1] || null;
}

function countdown(date) {
  if (!date) return '';
  const diff = date.getTime() - Date.now();
  if (diff <= 0) return 'Started';
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  return `${days}d ${hours}h ${minutes}m`;
}

function videoEmbed(video) {
  const id = youtubeId(video.url);
  if (!id) return '<div class="live-empty">No authorized YouTube source has been configured.</div>';
  return `<div class="youtube-lazy" data-youtube-id="${escapeHtml(id)}">
    <img src="https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg" alt="" loading="lazy" />
    <button type="button" aria-label="Play video">▶</button>
  </div>`;
}

function bindLazyPlayers(root = document) {
  root.querySelectorAll('.youtube-lazy').forEach(player => {
    player.querySelector('button')?.addEventListener('click', () => {
      const id = player.dataset.youtubeId;
      player.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1" title="YouTube video player" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
    }, { once: true });
  });
}

function empty(message) {
  return `<div class="live-empty">${escapeHtml(message)}</div>`;
}

function eventCard(event) {
  const date = timestampValue(event.startAt);
  const status = event.status || 'scheduled';
  return `<article class="event-card">
    ${event.bannerUrl ? `<img src="${escapeHtml(event.bannerUrl)}" alt="" loading="lazy" />` : ''}
    <div class="event-card-body">
      <span class="status status-${escapeHtml(status)}">${status === 'live' ? '● LIVE NOW' : escapeHtml(status)}</span>
      <h3><a href="/live/${encodeURIComponent(event.slug)}">${escapeHtml(event.title || 'Untitled event')}</a></h3>
      ${date ? `<time datetime="${date.toISOString()}">${date.toLocaleString()}</time>` : ''}
      ${status === 'scheduled' ? `<strong class="countdown" data-countdown="${date?.toISOString() || ''}">${countdown(date)}</strong>` : ''}
    </div>
  </article>`;
}

function videoCard(video) {
  const premiere = timestampValue(video.premiereAt);
  return `<article class="video-card">
    ${videoEmbed(video)}
    <div><span class="status">${escapeHtml(video.type || 'trailer')}</span><h3>${escapeHtml(video.title || 'Official video')}</h3>${premiere ? `<strong class="countdown" data-countdown="${premiere.toISOString()}">${countdown(premiere)}</strong>` : ''}</div>
  </article>`;
}

function renderDashboard(events, videos) {
  const now = Date.now();
  const live = events.filter(e => e.status === 'live');
  const upcoming = events.filter(e => e.status === 'scheduled' || (!e.status && timestampValue(e.startAt)?.getTime() > now));
  const completed = events.filter(e => e.status === 'completed');
  const premieres = videos.filter(v => v.type === 'premiere');
  const trailers = videos.filter(v => v.type === 'trailer');
  const archive = videos.filter(v => v.type === 'archive' || v.status === 'ended');
  const featured = events.find(e => e.featured) || live[0] || upcoming[0];

  $('#liveNowCount').textContent = live.length;
  $('#liveNowGrid').innerHTML = live.length ? live.map(eventCard).join('') : empty('No live events right now.');
  $('#upcomingGrid').innerHTML = upcoming.length ? upcoming.map(eventCard).join('') : empty('No upcoming events announced.');
  $('#premiereGrid').innerHTML = premieres.length ? premieres.map(videoCard).join('') : empty('No trailer premieres announced.');
  $('#trailerGrid').innerHTML = trailers.length ? trailers.map(videoCard).join('') : empty('No official trailers announced.');
  $('#completedGrid').innerHTML = completed.length ? completed.map(eventCard).join('') : empty('No completed events yet.');
  $('#archiveGrid').innerHTML = archive.length ? archive.map(videoCard).join('') : empty('No archived videos yet.');

  $('#featuredEvent').innerHTML = featured ? `
    ${featured.bannerUrl ? `<img class="featured-banner" src="${escapeHtml(featured.bannerUrl)}" alt="" />` : ''}
    <div class="featured-copy"><span class="status status-${escapeHtml(featured.status || 'scheduled')}">${featured.status === 'live' ? '● LIVE NOW' : 'FEATURED EVENT'}</span>
      <h2>${escapeHtml(featured.title || 'Featured event')}</h2><p>${escapeHtml(featured.description || '')}</p>
      <a class="live-button" href="/live/${encodeURIComponent(featured.slug)}">View event</a>
    </div>` : '';
  bindLazyPlayers();
}

function renderDetail(event, events, videos, announcements) {
  if (!event) {
    $('#liveDashboard').innerHTML = `<section class="live-detail"><h1>Event not found</h1><p>This live event may no longer be available.</p><a href="/live">Back to LIVE</a></section>`;
    return;
  }
  document.title = `${event.title} — Animoro LIVE`;
  const canonical = `https://www.animoro.in/live/${encodeURIComponent(event.slug)}`;
  document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical);
  document.querySelector('meta[property="og:url"]')?.setAttribute('content', canonical);
  document.querySelector('meta[property="og:title"]')?.setAttribute('content', `${event.title} — Animoro LIVE`);
  if (event.bannerUrl) document.querySelector('meta[property="og:image"]')?.setAttribute('content', event.bannerUrl);
  const start = timestampValue(event.startAt);
  const structured = {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.title,
    description: event.description || '',
    startDate: start?.toISOString(),
    eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
    eventStatus: event.status === 'completed' ? 'https://schema.org/EventScheduled' : 'https://schema.org/EventScheduled',
    location: { '@type': 'VirtualLocation', url: canonical },
    ...(event.bannerUrl ? { image: [event.bannerUrl] } : {}),
  };
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(structured);
  document.head.append(script);
  $('#livePageTitle').textContent = event.title || 'Animoro LIVE';
  $('#livePageIntro').textContent = event.description || '';
  const eventVideos = videos.filter(v => v.eventId === event.id || v.eventSlug === event.slug);
  const eventAnnouncements = announcements.filter(a => a.eventId === event.id || a.eventSlug === event.slug);
  const primary = eventVideos.find(v => v.primary) || eventVideos[0];
  $('#liveDashboard').innerHTML = `<section class="live-detail">
    ${event.bannerUrl ? `<img class="detail-banner" src="${escapeHtml(event.bannerUrl)}" alt="" />` : ''}
    <div class="detail-meta"><span class="status status-${escapeHtml(event.status || 'scheduled')}">${escapeHtml(event.status || 'scheduled')}</span><h2>${escapeHtml(event.description || '')}</h2></div>
    ${primary ? videoEmbed(primary) : empty('No live or replay video has been authorized yet.')}
    <div class="detail-columns">
      <section><h2>Latest announcements</h2><div class="announcement-list">${eventAnnouncements.length ? eventAnnouncements.map(a => `<article>${a.pinned ? '<strong>PINNED</strong>' : ''}<p>${escapeHtml(a.text || '')}</p>${a.linkUrl ? `<a href="${escapeHtml(a.linkUrl)}" target="_blank" rel="noopener noreferrer">Open link</a>` : ''}<time>${timestampValue(a.publishedAt)?.toLocaleString() || ''}</time></article>`).join('') : empty('No announcements published.')}</div></section>
      <section><h2>Videos</h2><div class="video-grid">${eventVideos.length ? eventVideos.map(videoCard).join('') : empty('No videos listed.')}</div></section>
    </div>
  </section>`;
  bindLazyPlayers($('#liveDashboard'));
}

function updateCountdowns() {
  document.querySelectorAll('[data-countdown]').forEach(el => {
    const date = new Date(el.dataset.countdown);
    if (!Number.isNaN(date.getTime())) el.textContent = countdown(date);
  });
}

async function fetchLiveData(resource) {
  const response = await fetch(`/api/live-data/${encodeURIComponent(resource)}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Live data request failed (${response.status}).`);
  const payload = await response.json();
  if (!payload || !Array.isArray(payload.items)) throw new Error('Live data returned an invalid response.');
  return payload;
}

function kolkataToday() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date()).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
}

function scheduleDates(offset = 0) {
  const today = kolkataToday();
  const start = new Date(today);
  start.setUTCDate(today.getUTCDate() + (offset * 7));
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return date;
  });
}

function sourceWeekday(value) {
  const match = String(value || '').match(/(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i);
  return match ? `${match[1][0].toUpperCase()}${match[1].slice(1).toLowerCase()}` : '';
}

function renderAnimeCard(anime) {
  return `<article class="anime-card">${anime.poster ? `<img src="${escapeHtml(anime.poster)}" alt="" loading="lazy" />` : ''}<div><h3>${escapeHtml(anime.title)}</h3>${anime.episodes ? `<small>${escapeHtml(String(anime.episodes))} episodes</small>` : ''}${anime.url ? `<a href="${escapeHtml(anime.url)}" target="_blank" rel="noopener noreferrer">Anime information</a>` : ''}</div></article>`;
}

let scheduleItems = [];
let scheduleWeekOffset = 0;

function renderScheduleDay(index) {
  const date = scheduleDates(scheduleWeekOffset)[index];
  document.querySelectorAll('#scheduleDays [role="tab"]').forEach((tab, tabIndex) => tab.setAttribute('aria-selected', String(tabIndex === index)));
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' }).format(date);
  const entries = scheduleItems.filter(anime => sourceWeekday(anime.weekday) === weekday).sort((a, b) => String(a.japanTime || '').localeCompare(String(b.japanTime || '')));
  if (!entries.length) {
    $('#scheduleGrid').innerHTML = empty(`No verified schedule is available for ${weekday}.`);
    return;
  }
  $('#scheduleGrid').innerHTML = entries.map(anime => {
    let instant = null;
    if (anime.japanTime && /^\d{1,2}:\d{2}$/.test(anime.japanTime)) {
      const [hour, minute] = anime.japanTime.split(':').map(Number);
      instant = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour - 9, minute));
    }
    const japan = anime.japanTime ? `${anime.japanTime} JST` : 'Japan time not announced';
    const india = instant ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(instant) : 'India time not announced';
    return `<article class="schedule-card">${anime.poster ? `<img src="${escapeHtml(anime.poster)}" alt="" loading="lazy" />` : ''}<div><h3>${escapeHtml(anime.title)}</h3><p>${escapeHtml(japan)} · ${escapeHtml(india)} IST</p>${instant ? `<strong class="countdown" data-countdown="${instant.toISOString()}">${escapeHtml(countdown(instant))}</strong>` : ''}${anime.url ? `<a href="${escapeHtml(anime.url)}" target="_blank" rel="noopener noreferrer">Anime information</a>` : ''}</div></article>`;
  }).join('');
  updateCountdowns();
}

function renderSchedule(payload) {
  scheduleItems = payload.items || [];
  const today = kolkataToday();
  const labels = ['Today', 'Tomorrow', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7'];
  $('#scheduleDays').innerHTML = scheduleDates(scheduleWeekOffset).map((date, index) => {
    const relative = Math.round((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86400000);
    const label = scheduleWeekOffset === 0 && relative >= 0 && relative < 7 ? labels[relative] : date.toLocaleDateString('en-IN', { weekday: 'short' });
    return `<button type="button" role="tab" aria-selected="${scheduleWeekOffset === 0 && index === 0}" data-index="${index}"><small>${escapeHtml(label)}</small><strong>${date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</strong></button>`;
  }).join('');
  document.querySelectorAll('#scheduleDays [role="tab"]').forEach(tab => tab.addEventListener('click', () => renderScheduleDay(Number(tab.dataset.index))));
  renderScheduleDay(0);
  $('#scheduleMeta').textContent = `Asia/Kolkata · Source: ${payload.provider || 'unknown'}${payload.updatedAt ? ` · Updated ${new Date(payload.updatedAt).toLocaleString('en-IN')}` : ''}`;
}

async function loadAnimeData() {
  const results = await Promise.allSettled([
    fetchLiveData('schedule'),
    fetchLiveData('now'),
    fetchLiveData('upcoming'),
  ]);
  const [scheduleResult, nowResult, upcomingResult] = results;

  if (scheduleResult.status === 'fulfilled') {
    renderSchedule(scheduleResult.value);
  } else {
    console.error('Live schedule data failed.', scheduleResult.reason);
    $('#scheduleGrid').innerHTML = empty('Schedule data is temporarily unavailable.');
  }

  if (upcomingResult.status === 'fulfilled') {
    $('#upcomingAnimeGrid').innerHTML = (upcomingResult.value.items || []).length
      ? upcomingResult.value.items.slice(0, 12).map(renderAnimeCard).join('')
      : empty('No upcoming anime listed.');
  } else {
    console.error('Upcoming anime data failed.', upcomingResult.reason);
    $('#upcomingAnimeGrid').innerHTML = empty('Upcoming anime data is temporarily unavailable.');
  }

  const todayWeekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' }).format(new Date());
  const tomorrow = new Date(kolkataToday());
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowWeekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' }).format(tomorrow);

  if (nowResult.status === 'fulfilled') {
    const nowItems = (nowResult.value.items || []).filter(anime =>
      !sourceWeekday(anime.weekday) || sourceWeekday(anime.weekday) === todayWeekday
    ).slice(0, 12);
    $('#todayAnimeGrid').innerHTML = nowItems.length
      ? nowItems.map(renderAnimeCard).join('')
      : empty('No verified anime for today.');
  } else {
    console.error('Current anime data failed.', nowResult.reason);
    $('#todayAnimeGrid').innerHTML = empty('Today anime data is temporarily unavailable.');
  }

  if (scheduleResult.status === 'fulfilled') {
    const tomorrowItems = (scheduleResult.value.items || [])
      .filter(anime => sourceWeekday(anime.weekday) === tomorrowWeekday)
      .slice(0, 12);
    $('#tomorrowAnimeGrid').innerHTML = tomorrowItems.length
      ? tomorrowItems.map(renderAnimeCard).join('')
      : empty('No verified anime for tomorrow.');
  } else {
    $('#tomorrowAnimeGrid').innerHTML = empty('Tomorrow anime data is temporarily unavailable.');
  }
}

async function start() {
  if (!eventSlug) loadAnimeData();
  const refreshScheduleWeek = () => fetchLiveData('schedule').then(renderSchedule).catch(error => console.error(error));
  if (!eventSlug) {
    $('#previousWeek').onclick = () => { scheduleWeekOffset -= 1; refreshScheduleWeek(); };
    $('#nextWeek').onclick = () => { scheduleWeekOffset += 1; refreshScheduleWeek(); };
  }
  if (!isConfigured || !db) {
    if (eventSlug) $('#liveDashboard').innerHTML = empty('Live event data is unavailable because Firebase is not configured.');
    else {
      ['#liveNowGrid', '#upcomingGrid', '#premiereGrid', '#trailerGrid', '#completedGrid', '#archiveGrid'].forEach(sel => { $(sel).innerHTML = empty('Live data is unavailable because Firebase is not configured.'); });
    }
    return;
  }
  const [eventsSnap, videosSnap, announcementsSnap] = await Promise.all([
    getDocs(collection(db, 'liveEvents')),
    getDocs(collection(db, 'liveVideos')),
    getDocs(collection(db, 'liveAnnouncements')),
  ]);
  const events = eventsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  const videos = videosSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  let announcements = announcementsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
  announcements.sort((a, b) => (timestampValue(b.publishedAt)?.getTime() || 0) - (timestampValue(a.publishedAt)?.getTime() || 0));
  if (eventSlug) {
    const event = events.find(item => item.slug === eventSlug);
    renderDetail(event, events, videos, announcements);
  } else {
    renderDashboard(events, videos);
  }
  onSnapshot(query(collection(db, 'liveAnnouncements'), orderBy('publishedAt', 'desc')), snap => {
    announcements = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    if (eventSlug) renderDetail(events.find(item => item.slug === eventSlug), events, videos, announcements);
  });
  setInterval(updateCountdowns, 30000);
  updateCountdowns();
}

start().catch(error => {
  console.error('Live dashboard failed to load.', error);
  $('#liveDashboard').innerHTML = empty('Live content could not be loaded right now.');
});
