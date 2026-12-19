import { collection, getDocs, onSnapshot, where, query } from 'firebase/firestore';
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

function eventStatus(event) {
  const start = timestampValue(event.startAt);
  const end = timestampValue(event.endAt);
  const now = Date.now();
  if (end && end.getTime() < now) return 'COMPLETED';
  if (start && start.getTime() <= now && (!end || end.getTime() >= now)) return 'LIVE NOW';
  if (start && start.getTime() - now <= 24 * 60 * 60 * 1000) return 'STARTING SOON';
  if (start && start.getTime() > now) return 'UPCOMING';
  if (event.status === 'completed') return 'COMPLETED';
  if (event.status === 'live') return 'LIVE NOW';
  return 'UPCOMING';
}

function eventCard(event) {
  const date = timestampValue(event.startAt);
  const status = eventStatus(event);
  return `<article class="event-card">
    ${event.bannerUrl ? `<img src="${escapeHtml(event.bannerUrl)}" alt="" loading="lazy" />` : ''}
    <div class="event-card-body">
      <span class="status ${status === 'LIVE NOW' ? 'status-live' : ''}">${status}</span>
      <h3><a href="/live/${encodeURIComponent(event.slug)}">${escapeHtml(event.title || 'Untitled event')}</a></h3>
      ${date ? `<time datetime="${date.toISOString()}">${date.toLocaleString()}</time>` : ''}
      ${event.location ? `<p class="event-location">${escapeHtml(event.location)}</p>` : ''}
      ${status !== 'COMPLETED' ? `<strong class="countdown" data-countdown="${date?.toISOString() || ''}">${countdown(date)}</strong>` : ''}
      <a class="live-button compact" href="/live/${encodeURIComponent(event.slug)}">View Live Coverage</a>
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
  const live = events.filter(e => ['LIVE NOW', 'STARTING SOON'].includes(eventStatus(e)));
  const upcoming = events.filter(e => eventStatus(e) === 'UPCOMING');
  const completed = events.filter(e => eventStatus(e) === 'COMPLETED');
  const premieres = videos.filter(v => v.type === 'premiere');
  const trailers = videos.filter(v => v.type === 'trailer');
  const archive = videos.filter(v => v.type === 'archive' || v.status === 'ended');
  const featured = events.find(e => e.featured) || live[0] || upcoming[0];

  $('#liveNowCount').textContent = events.filter(e => eventStatus(e) === 'LIVE NOW').length;
  $('#liveNowGrid').innerHTML = live.length ? live.map(eventCard).join('') : empty('No live events right now.');
  $('#upcomingGrid').innerHTML = upcoming.length ? upcoming.map(eventCard).join('') : empty('No upcoming events announced.');
  $('#premiereGrid').innerHTML = premieres.length ? premieres.map(videoCard).join('') : empty('No trailer premieres announced.');
  $('#trailerGrid').innerHTML = trailers.length ? trailers.map(videoCard).join('') : empty('No official trailers announced.');
  $('#completedGrid').innerHTML = completed.length ? completed.map(eventCard).join('') : empty('No completed events yet.');
  $('#archiveGrid').innerHTML = archive.length ? archive.map(videoCard).join('') : empty('No archived videos yet.');

  $('#featuredEvent').innerHTML = featured ? `
    ${featured.bannerUrl ? `<img class="featured-banner" src="${escapeHtml(featured.bannerUrl)}" alt="" />` : ''}
    <div class="featured-copy"><span class="status ${eventStatus(featured) === 'LIVE NOW' ? 'status-live' : ''}">${escapeHtml(eventStatus(featured))}</span>
      <h2>${escapeHtml(featured.title || 'Featured event')}</h2><p>${escapeHtml(featured.description || '')}</p>
      <a class="live-button" href="/live/${encodeURIComponent(featured.slug)}">View Live Coverage</a>
    </div>` : '';
  bindLazyPlayers();
}

function wallTimeToDate(value, timeZone) {
  if (!value) return null;
  const normalized = String(value).includes('T') ? String(value) : `${value}T00:00`;
  const local = new Date(normalized);
  if (Number.isNaN(local.getTime())) return null;
  if (/Z$|[+-]\d\d:\d\d$/.test(normalized)) return local;
  if (!timeZone) return local;
  const utcGuess = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate(), local.getHours(), local.getMinutes());
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).formatToParts(new Date(utcGuess));
  const get = (type) => parts.find(p => p.type === type)?.value;
  const represented = Date.UTC(+get('year'), +get('month') - 1, +get('day'), +get('hour'), +get('minute'));
  return new Date(utcGuess + (utcGuess - represented));
}

function programmeStatus(programme, eventTimezone) {
  const start = timestampValue(programme.startAt) || wallTimeToDate(programme.startLocal, programme.timezone || eventTimezone);
  const end = timestampValue(programme.endAt) || wallTimeToDate(programme.endLocal, programme.timezone || eventTimezone);
  const now = Date.now();
  if (programme.status === 'completed' || (end && end.getTime() < now)) return 'COMPLETED';
  if (start && start.getTime() <= now && (!end || end.getTime() >= now)) return 'IN PROGRESS';
  return 'UPCOMING';
}

function formatInZone(date, timeZone) {
  if (!date || !timeZone) return '';
  try { return new Intl.DateTimeFormat('en-IN', { dateStyle:'medium', timeStyle:'short', timeZone }).format(date); }
  catch { return date.toLocaleString(); }
}

function renderDetail(event, events, videos, announcements, days, stages, programmes, streams, activeDayId, timezoneMode = 'event') {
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
  const script = document.createElement('script');
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify({ '@context':'https://schema.org', '@type':'Event', name:event.title, description:event.description || '', startDate:start?.toISOString(), eventAttendanceMode:'https://schema.org/OnlineEventAttendanceMode', eventStatus:'https://schema.org/EventScheduled', location:{ '@type':'VirtualLocation', url: canonical }, ...(event.bannerUrl ? { image:[event.bannerUrl] } : {}) });
  document.head.append(script);

  $('#livePageTitle').textContent = event.title || 'Animoro LIVE';
  $('#livePageIntro').textContent = event.description || '';
  const eventStreams = streams.filter(v => v.eventId === event.id || v.eventSlug === event.slug);
  const eventVideos = videos.filter(v => v.eventId === event.id || v.eventSlug === event.slug);
  const primary = eventStreams.find(v => v.primary) || eventStreams[0] || eventVideos.find(v => v.primary) || eventVideos[0];
  const eventAnnouncements = announcements.filter(a => a.eventId === event.id || a.eventSlug === event.slug);
  const sortedDays = [...days].filter(d => d.eventId === event.id || d.eventSlug === event.slug).sort((a,b) => (a.order || 0)-(b.order || 0));
  const activeDay = sortedDays.find(d => d.id === activeDayId) || sortedDays[0];
  const dayStages = stages.filter(s => s.eventId === event.id || s.eventSlug === event.slug).filter(s => !activeDay || s.dayId === activeDay.id);
  $('#liveDashboard').innerHTML = `<section class="live-detail">
    ${event.bannerUrl ? `<img class="detail-banner" src="${escapeHtml(event.bannerUrl)}" alt="" />` : ''}
    <div class="detail-meta"><span class="status ${eventStatus(event) === 'LIVE NOW' ? 'status-live' : ''}">${escapeHtml(eventStatus(event))}</span>
      ${start ? `<time datetime="${start.toISOString()}">${formatInZone(start, event.timezone || 'Asia/Kolkata')}</time>` : ''}
      ${event.location ? `<p>${escapeHtml(event.location)}</p>` : ''}
      ${event.officialWebsite ? `<a href="${escapeHtml(event.officialWebsite)}" target="_blank" rel="noopener noreferrer">Official event website</a>` : ''}
    </div>
    ${primary ? videoEmbed(primary) : empty('No official livestream or replay has been configured.')}
    <div class="livestream-links">${eventStreams.filter(v => v.url).map(v => `<a href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(v.title || 'Official livestream')}</a>`).join('')}</div>
    ${sortedDays.length ? `<div class="coverage-tabs" role="tablist">${sortedDays.map((d,i) => `<button type="button" data-detail-day="${escapeHtml(d.id)}" class="${d.id === activeDay?.id?'active':''}">${escapeHtml(d.title || `Day ${i+1}`)}</button>`).join('')}</div>` : ''}
    ${dayStages.length ? `<div class="stage-tabs" aria-label="Stages">${dayStages.map(s => `<button type="button" data-stage-target="${escapeHtml(s.id)}">${escapeHtml(s.name || 'Stage')}</button>`).join('')}</div>` : ''}
    <div class="timezone-switch" aria-label="Programme timezone">
      <button type="button" data-timezone-mode="event" class="${timezoneMode === 'event' ? 'active' : ''}">Event timezone</button>
      <button type="button" data-timezone-mode="india" class="${timezoneMode === 'india' ? 'active' : ''}">Asia/Kolkata</button>
    </div>
    <div class="detail-columns schedule-columns">
      <section><h2>Programme & stages</h2>${dayStages.length ? dayStages.map(stage => {
        const stagePrograms = programmes.filter(p => p.stageId === stage.id).sort((a,b) => (timestampValue(a.startAt)?.getTime() || 0)-(timestampValue(b.startAt)?.getTime() || 0));
        return `<article class="stage-block" data-stage-block="${escapeHtml(stage.id)}"><h3>${escapeHtml(stage.name || 'Stage')}</h3>${stagePrograms.length ? stagePrograms.map(p => {
          const ps = programmeStatus(p, event.timezone);
          const startDate = timestampValue(p.startAt) || wallTimeToDate(p.startLocal, p.timezone || event.timezone);
          const endDate = timestampValue(p.endAt) || wallTimeToDate(p.endLocal, p.timezone || event.timezone);
          return `<div class="programme"><strong>${escapeHtml(p.animeTitle || p.title || 'Programme')}</strong><span>${escapeHtml(ps)}</span><p>${escapeHtml(p.description || '')}</p>
            ${timezoneMode === 'india'
              ? `<time>India: ${formatInZone(startDate, 'Asia/Kolkata')} — ${formatInZone(endDate, 'Asia/Kolkata')}</time>`
              : `<time>${formatInZone(startDate, p.timezone || event.timezone)} — ${formatInZone(endDate, p.timezone || event.timezone)} (${escapeHtml(p.timezone || event.timezone || 'Timezone not provided')})</time>`}
          </div>`;
        }).join('') : empty('No programmes listed for this stage.')}</article>`;
      }).join('') : empty('No stages listed for this day.')}</section>
      <section><h2>Live announcements</h2><div class="announcement-list">${eventAnnouncements.length ? eventAnnouncements.map(a => `<article>${a.pinned ? '<strong class="pinned-label">PINNED</strong>' : ''}${a.category ? `<span>${escapeHtml(a.category)}</span>`:''}<h3>${escapeHtml(a.headline || a.title || '')}</h3>${a.content ? `<p>${escapeHtml(a.content)}</p>` : ''}${a.text ? `<p>${escapeHtml(a.text)}</p>` : ''}${a.imageUrl ? `<img src="${escapeHtml(a.imageUrl)}" alt="" />` : ''}${a.youtubeUrl ? videoEmbed({url:a.youtubeUrl}) : ''}${a.linkUrl || a.sourceUrl ? `<a href="${escapeHtml(a.linkUrl || a.sourceUrl)}" target="_blank" rel="noopener noreferrer">Official source</a>` : ''}<time>${timestampValue(a.publishedAt)?.toLocaleString() || ''}</time></article>`).join('') : empty('No announcements published.')}</div></section>
    </div>
  </section>`;
  bindLazyPlayers($('#liveDashboard'));
  document.querySelectorAll('[data-detail-day]').forEach(button => button.addEventListener('click', () => {
    renderDetail(event, events, videos, announcements, days, stages, programmes, streams, button.dataset.detailDay, timezoneMode);
  }));
  document.querySelectorAll('[data-timezone-mode]').forEach(button => button.addEventListener('click', () => {
    renderDetail(event, events, videos, announcements, days, stages, programmes, streams, activeDay?.id, button.dataset.timezoneMode);
  }));
  document.querySelectorAll('[data-stage-target]').forEach(button => button.addEventListener('click', () => {
    document.querySelector(`[data-stage-block="${CSS.escape(button.dataset.stageTarget)}"]`)?.scrollIntoView({ behavior:'smooth', block:'start' });
  }));
}

async function loadCollection(names) {
  const results = new Map();
  for (const name of names) {
    try {
      const snap = await getDocs(collection(db, name));
      snap.docs.forEach(d => results.set(d.id, { id:d.id, ...d.data() }));
    } catch (error) { console.warn(`Could not read ${name}`, error); }
  }
  return [...results.values()];
}

async function loadDiscoveryCache() {
  try {
    const response = await fetch('/live-discovery.json', { cache: 'no-store' });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.warn('Automatic Live discovery cache is unavailable.', error);
    return null;
  }
}

function renderDiscoveryCache(cache) {
  const grid = $('#discoveryGrid');
  if (!grid) return;
  const announcements = Array.isArray(cache?.announcements) ? cache.announcements : [];
  grid.innerHTML = announcements.length ? announcements.slice(0, 12).map(item => `
    <article class="event-card">
      <div class="event-card-body">
        <span class="status">PENDING VERIFICATION</span>
        <h3>${escapeHtml(item.headline || 'Discovered announcement')}</h3>
        ${item.summary ? `<p>${escapeHtml(item.summary)}</p>` : ''}
        ${item.sourceUrl ? `<a class="live-button compact" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source: ${escapeHtml(item.sourceName || 'Publisher')}</a>` : ''}
      </div>
    </article>`).join('') : empty('No verified discovery cache is available yet.');
}

async function start() {
  const discovery = await loadDiscoveryCache();
  renderDiscoveryCache(discovery);
  if (!isConfigured || !db) {
    renderDashboard([], []);
    return;
  }
  const [events, videos, announcements, days, stages, programmes, streams] = await Promise.all([
    loadCollection(['live_events','liveEvents']),
    loadCollection(['live_videos','liveVideos']),
    loadCollection(['live_announcements','liveAnnouncements']),
    loadCollection(['live_event_days','liveEventDays']),
    loadCollection(['live_event_stages','liveEventStages']),
    loadCollection(['live_event_programmes','liveEventProgrammes']),
    loadCollection(['live_event_streams','liveEventStreams']),
  ]);
  if (!events.length) renderDashboard([], []);
  else if (!eventSlug) renderDashboard(events, [...videos, ...streams]);
  const published = announcements.filter(a => a.status ? a.status === 'published' : true).sort((a,b) => (timestampValue(b.publishedAt)?.getTime() || 0)-(timestampValue(a.publishedAt)?.getTime() || 0));
  if (eventSlug) renderDetail(events.find(item => item.slug === eventSlug), events, videos, published, days, stages, programmes, streams);

  if (eventSlug) {
    let initialSnapshots = 0;
    const refreshAnnouncements = (fresh) => {
      const eventData = events.find(item => item.slug === eventSlug);
      renderDetail(eventData, events, videos, fresh, days, stages, programmes, streams);
      initialSnapshots += 1;
      if (initialSnapshots > 2 && document.querySelector('.announcement-list')) {
        const toast = document.createElement('div');
        toast.className = 'live-update-toast';
        toast.textContent = 'NEW update';
        document.querySelector('#liveDashboard')?.append(toast);
        setTimeout(() => toast.remove(), 3500);
      }
    };
    onSnapshot(query(collection(db, 'live_announcements'), where('status', '==', 'published')), snap => {
      const fresh = snap.docs.map(d => ({ id:d.id, ...d.data() }));
      refreshAnnouncements(fresh);
    }, error => console.warn('Live announcement listener unavailable.', error));
    onSnapshot(collection(db, 'liveAnnouncements'), snap => {
      const fresh = snap.docs.map(d => ({ id:d.id, ...d.data() })).filter(a => !a.status || a.status === 'published');
      if (fresh.length) refreshAnnouncements(fresh);
    }, error => console.warn('Legacy announcement listener unavailable.', error));
  }
  setInterval(() => document.querySelectorAll('[data-countdown]').forEach(el => {
    const date = new Date(el.dataset.countdown);
    if (!Number.isNaN(date.getTime())) el.textContent = countdown(date);
  }), 30000);
}

start().catch(error => {
  console.error('Live dashboard failed to load.', error);
  $('#liveDashboard').innerHTML = empty('Live content could not be loaded right now.');
});
