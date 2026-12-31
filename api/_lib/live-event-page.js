import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getAdminServices } from './firebase-admin.js';
import { isPublishedLiveRecord } from './live-public-api.js';

const LIVE_TEMPLATE = resolve(process.cwd(), 'dist', 'live.html');
const NOT_FOUND_TEMPLATE = resolve(process.cwd(), 'dist', '404.html');
const HISTORICAL_EVENTS = resolve(process.cwd(), 'dist', 'live-historical-events.json');
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function setTagAttribute(tag, name, value) {
  const escaped = escapeHtml(value);
  const attribute = new RegExp(`\\b${name}\\s*=\\s*(["'])(.*?)\\1`, 'i');
  return attribute.test(tag)
    ? tag.replace(attribute, () => `${name}="${escaped}"`)
    : tag.replace(/\/?>$/, match => ` ${name}="${escaped}"${match}`);
}

function safeHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : '';
  } catch {
    return '';
  }
}

function renderEventPage(template, event) {
  const title = `${event.title} — Animoro LIVE`;
  const description = event.description || `Official details and announcements for ${event.title}.`;
  const canonical = `https://www.animoro.in/live/${encodeURIComponent(event.slug)}`;
  let html = template.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(title)}</title>`);
  html = html.replace(/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*>/i, tag =>
    setTagAttribute(tag, 'href', canonical));
  html = html.replace(/<meta\b(?=[^>]*\bproperty=["']og:url["'])[^>]*>/i, tag =>
    setTagAttribute(tag, 'content', canonical));
  html = html.replace(/<meta\b(?=[^>]*\bproperty=["']og:title["'])[^>]*>/i, tag =>
    setTagAttribute(tag, 'content', title));
  html = html.replace(/<meta\b(?=[^>]*\bproperty=["']og:description["'])[^>]*>/i, tag =>
    setTagAttribute(tag, 'content', description));
  html = html.replace(/<meta\b(?=[^>]*\bname=["']description["'])[^>]*>/i, tag =>
    setTagAttribute(tag, 'content', description));
  html = html.replace(/<meta\b(?=[^>]*\bname=["']twitter:title["'])[^>]*>/i, tag =>
    setTagAttribute(tag, 'content', title));
  html = html.replace(/<meta\b(?=[^>]*\bname=["']twitter:description["'])[^>]*>/i, tag =>
    setTagAttribute(tag, 'content', description));
  const bannerUrl = safeHttpsUrl(event.bannerUrl);
  if (bannerUrl) {
    html = html.replace(/<meta\b(?=[^>]*\bproperty=["']og:image["'])[^>]*>/i, tag =>
      setTagAttribute(tag, 'content', bannerUrl));
  }
  html = html.replace(/(<h1\b[^>]*\bid=["']livePageTitle["'][^>]*>)[\s\S]*?(<\/h1>)/i,
    (_match, open, close) => `${open}${escapeHtml(event.title)}${close}`);
  html = html.replace(/(<p\b[^>]*\bid=["']livePageIntro["'][^>]*>)[\s\S]*?(<\/p>)/i,
    (_match, open, close) => `${open}${escapeHtml(event.description || '')}${close}`);
  return html;
}

function getSlug(request) {
  const value = request.query?.slug;
  return String(Array.isArray(value) ? value[0] || '' : value || '');
}

async function findHistoricalEvent(slug, loadHistoricalEvents) {
  const events = await loadHistoricalEvents();
  if (!Array.isArray(events)) throw new Error('Historical Live event data is invalid.');
  const matches = events.filter(event => event?.slug === slug && isPublishedLiveRecord(event));
  if (matches.length > 1) throw new Error(`Duplicate historical Live event slug: ${slug}`);
  return matches[0] || null;
}

function sendHtml(response, status, html, { noindex = false, head = false } = {}) {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', 'no-store');
  if (noindex) response.setHeader('X-Robots-Tag', 'noindex, follow');
  response.status(status);
  if (head) response.end();
  else response.send(html);
}

export function createLiveEventPageHandler({
  getServices = getAdminServices,
  loadTemplate = () => readFile(LIVE_TEMPLATE, 'utf8'),
  loadNotFoundTemplate = () => readFile(NOT_FOUND_TEMPLATE, 'utf8'),
  loadHistoricalEvents = async () => JSON.parse(await readFile(HISTORICAL_EVENTS, 'utf8')),
  logger = console,
} = {}) {
  return async function liveEventPageHandler(request, response) {
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.setHeader('Allow', 'GET, HEAD');
      response.status(405).send('Method Not Allowed');
      return;
    }

    const slug = getSlug(request);
    if (!SLUG_PATTERN.test(slug)) {
      sendHtml(response, 404, await loadNotFoundTemplate(), {
        noindex: true,
        head: request.method === 'HEAD',
      });
      return;
    }

    let event = null;
    let firestoreError = null;
    let duplicateEvent = false;
    try {
      const { firestore } = getServices();
      const snapshot = await firestore.collection('live_public_events')
        .where('slug', '==', slug)
        .limit(2)
        .get();
      const matches = snapshot.docs
        .map(document => ({ id: document.id, ...document.data() }))
        .filter(isPublishedLiveRecord);
      if (matches.length > 1) {
        duplicateEvent = true;
        firestoreError = new Error(`Duplicate published Live event slug: ${slug}`);
      } else {
        event = matches[0] || null;
      }
    } catch (error) {
      firestoreError = error;
    }

    if (!event && !duplicateEvent) {
      try {
        event = await findHistoricalEvent(slug, loadHistoricalEvents);
      } catch (error) {
        logger.error?.('Live event page data could not be verified.', error?.message || String(error));
        sendHtml(response, 503, 'Live events are temporarily unavailable.', {
          noindex: true,
          head: request.method === 'HEAD',
        });
        return;
      }
    }

    if (!event && firestoreError) {
      logger.error?.('Live event page Firestore lookup failed.', firestoreError?.message || String(firestoreError));
      sendHtml(response, 503, 'Live events are temporarily unavailable.', {
        noindex: true,
        head: request.method === 'HEAD',
      });
      return;
    }

    if (!event) {
      sendHtml(response, 404, await loadNotFoundTemplate(), {
        noindex: true,
        head: request.method === 'HEAD',
      });
      return;
    }

    const template = await loadTemplate();
    sendHtml(response, 200, renderEventPage(template, event), {
      head: request.method === 'HEAD',
    });
  };
}
