import { createHash, randomUUID } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { canonicalNewsUrl, parseRssXml } from './news-discovery.js';
import { deriveLiveEventStatus as deriveStatus } from '../../js/live-event-status.js';
import { safeFetchOfficialSource } from './live-safe-fetch.js';

export { deriveLiveEventStatus } from '../../js/live-event-status.js';

export const LIVE_EVENT_STATUSES = ['upcoming', 'ongoing', 'completed', 'cancelled', 'rescheduled'];
export const LIVE_ITEM_CLASSIFICATIONS = [
  'upcoming_event',
  'happening_now',
  'trailer_premiere',
  'event_announcement',
  'event_report',
  'opportunity',
  'archive',
];
export const LIVE_EVENT_CATEGORIES = [
  'convention',
  'festival',
  'announcement',
  'trailer_premiere',
  'livestream',
  'screening',
  'stage_programme',
];

export const LIVE_DISCOVERY_SOURCES = [
  {
    id: 'jump-festa',
    name: 'Jump Festa',
    url: 'https://www.jumpfesta.com/topics/',
    officialWebsite: 'https://www.jumpfesta.com/',
    officialHosts: ['jumpfesta.com', 'www.jumpfesta.com'],
    itemPathPrefixes: ['/topics/'],
    defaultCategory: 'convention',
    timezone: 'Asia/Tokyo',
    verified: true,
    verificationStatus: 'verified',
    method: 'website',
    enabled: true,
  },
  {
    id: 'jump-festa-wordpress-api',
    name: 'Jump Festa',
    url: 'https://www.jumpfesta.com/wp-json/wp/v2/posts?per_page=20',
    officialWebsite: 'https://www.jumpfesta.com/',
    officialHosts: ['jumpfesta.com', 'www.jumpfesta.com'],
    defaultCategory: 'announcement',
    timezone: 'Asia/Tokyo',
    verified: true,
    verificationStatus: 'verified',
    method: 'api',
    enabled: true,
  },
  {
    id: 'anime-japan',
    name: 'AnimeJapan',
    url: 'https://www.anime-japan.jp/news/',
    officialWebsite: 'https://www.anime-japan.jp/',
    officialHosts: ['anime-japan.jp', 'www.anime-japan.jp'],
    itemPathPrefixes: ['/news/'],
    defaultCategory: 'convention',
    timezone: 'Asia/Tokyo',
    verified: true,
    verificationStatus: 'verified',
    method: 'website',
    enabled: true,
  },
  {
    id: 'naruto-official',
    name: 'Naruto Official',
    url: 'https://naruto-official.com/en/news',
    officialWebsite: 'https://naruto-official.com/',
    officialHosts: ['naruto-official.com', 'www.naruto-official.com'],
    itemPathPrefixes: ['/en/news/'],
    includeTitlePattern: 'anime|event|movie|film|premiere|stage|live|アニメ|映画|イベント|放送|配信',
    verified: true,
    verificationStatus: 'verified',
    method: 'website',
    enabled: true,
  },
  {
    id: 'dragon-ball-official-anime',
    name: 'Dragon Ball Official',
    url: 'https://en.dragon-ball-official.com/news/?subcategory=ANIME',
    officialWebsite: 'https://en.dragon-ball-official.com/',
    officialHosts: ['en.dragon-ball-official.com'],
    itemPathPrefixes: ['/news/'],
    defaultCategory: 'announcement',
    verified: true,
    verificationStatus: 'verified',
    method: 'website',
    enabled: true,
  },
  {
    id: 'dragon-ball-official-events',
    name: 'Dragon Ball Official',
    url: 'https://en.dragon-ball-official.com/news/?subcategory=EVENT',
    officialWebsite: 'https://en.dragon-ball-official.com/',
    officialHosts: ['en.dragon-ball-official.com'],
    itemPathPrefixes: ['/news/'],
    defaultCategory: 'convention',
    verified: true,
    verificationStatus: 'verified',
    method: 'website',
    enabled: true,
  },
  {
    id: 'shonen-jump',
    name: 'Shonen Jump',
    url: 'https://www.shonenjump.com/j/',
    officialWebsite: 'https://www.shonenjump.com/j/',
    officialHosts: ['www.shonenjump.com', 'shonenjump.com'],
    itemPathPrefixes: ['/j/'],
    includeTitlePattern: 'anime|event|movie|film|premiere|stage|live|trailer|アニメ|映画|イベント|放送|配信',
    verified: true,
    verificationStatus: 'verified',
    method: 'website',
    enabled: true,
  },
  {
    id: 'crunchyroll-news',
    name: 'Crunchyroll News',
    url: 'https://www.crunchyroll.com/news',
    officialWebsite: 'https://www.crunchyroll.com/news',
    officialHosts: ['www.crunchyroll.com', 'crunchyroll.com'],
    itemPathPrefixes: ['/news/'],
    includeTitlePattern: 'anime|event|movie|film|premiere|stage|live|trailer|festival|アニメ|映画|イベント|放送|配信',
    verified: true,
    verificationStatus: 'verified',
    method: 'website',
    enabled: true,
  },
];

const LIVE_EVENT_FIELDS = [
  'title', 'slug', 'description', 'timezone', 'originalTimezone', 'startAt', 'endAt',
  'businessStartAt', 'businessEndAt',
  'eventStartAt', 'eventEndAt', 'trailerPremiereAt',
  'sourcePublicationDate', 'sourcePublishedAt', 'dateDiscovered', 'dateAddedToAnimoro',
  'classification', 'classificationReason', 'dateStatus',
  'status', 'category', 'bannerUrl', 'location', 'officialWebsite', 'sourceName',
  'sourceUrl', 'discoveryMethod', 'verificationStatus', 'featured', 'createdAt',
  'updatedAt', 'statusUpdatedAt',
];
const LIVE_ANNOUNCEMENT_FIELDS = [
  'headline', 'content', 'category', 'sourceUrl', 'sourceName', 'officialWebsite',
  'eventStartAt', 'eventEndAt', 'trailerPremiereAt',
  'sourcePublicationDate', 'classification', 'classificationReason', 'dateStatus',
  'dateDiscovered', 'dateAddedToAnimoro',
  'discoveryMethod', 'verificationStatus', 'sourcePublishedAt', 'observedAt',
  'publishedAt', 'createdAt', 'updatedAt',
];
const MAX_SOURCE_BYTES = 2_000_000;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function safeText(value, maxLength = 4000) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gi, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)));
}

function plainText(value) {
  return decodeHtml(String(value || '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function hash(value, length = 32) {
  return createHash('sha256').update(String(value)).digest('hex').slice(0, length);
}

function normalizeTitle(value) {
  return safeText(value, 300).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function slugify(value) {
  return safeText(value, 300)
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

function trustedHost(hostname, hosts = []) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return hosts.some(item => {
    const allowed = String(item || '').toLowerCase().replace(/\.$/, '');
    return host === allowed || host.endsWith(`.${allowed}`);
  });
}

export function isVerifiedOfficialSource(source) {
  if (!source || source.verified !== true || source.verificationStatus !== 'verified' ||
      !Array.isArray(source.officialHosts) || !source.officialHosts.length) return false;
  try {
    const sourceUrl = new URL(source.url);
    const officialUrl = new URL(source.officialWebsite || source.url);
    const requestHosts = source.method === 'rss'
      ? source.feedHosts || source.officialHosts
      : source.method === 'api'
        ? source.apiHosts || source.officialHosts
        : source.officialHosts;
    return sourceUrl.protocol === 'https:' &&
      sourceUrl.username === '' && sourceUrl.password === '' &&
      officialUrl.protocol === 'https:' &&
      officialUrl.username === '' && officialUrl.password === '' &&
      trustedHost(sourceUrl.hostname, requestHosts) &&
      trustedHost(officialUrl.hostname, source.officialHosts);
  } catch {
    return false;
  }
}

function allowedSourceRequestUrl(source) {
  try {
    const url = new URL(source.url);
    if (url.protocol !== 'https:') return false;
    if (source.method === 'rss' && source.feedHosts?.length) {
      return trustedHost(url.hostname, source.feedHosts);
    }
    if (source.method === 'api' && source.apiHosts?.length) {
      return trustedHost(url.hostname, source.apiHosts);
    }
    return trustedHost(url.hostname, source.officialHosts);
  } catch {
    return false;
  }
}

function resolvedOfficialUrl(value, baseUrl, source) {
  try {
    const url = new URL(value, baseUrl);
    if (url.protocol !== 'https:' || url.username || url.password ||
        !trustedHost(url.hostname, source.officialHosts)) return '';
    return canonicalNewsUrl(url.href);
  } catch {
    return '';
  }
}

function parseLocalDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(value || ''));
  if (!match) return null;
  const parts = match.slice(1).map(item => item === undefined ? 0 : Number(item));
  const [year, month, day, hour, minute, second] = parts;
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day || date.getUTCHours() !== hour ||
      date.getUTCMinutes() !== minute || date.getUTCSeconds() !== second) return null;
  return { year, month, day, hour, minute, second };
}

function localDateTimeToInstant(value, timeZone) {
  const parts = parseLocalDate(value);
  if (!parts || typeof timeZone !== 'string' || !timeZone) return null;
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const utcGuess = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const formatted = formatter.formatToParts(new Date(utcGuess));
    const get = type => Number(formatted.find(item => item.type === type)?.value);
    const represented = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    const instant = new Date(utcGuess + utcGuess - represented);
    const verified = formatter.formatToParts(instant);
    const actual = type => Number(verified.find(item => item.type === type)?.value);
    if (actual('year') !== parts.year || actual('month') !== parts.month || actual('day') !== parts.day ||
        actual('hour') !== parts.hour || actual('minute') !== parts.minute || actual('second') !== parts.second) return null;
    return instant;
  } catch {
    return null;
  }
}

export function parseLiveDate(value, timeZone) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
  if (typeof value !== 'string' || !value.trim()) return null;
  const input = value.trim();
  if (/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))$/.test(input)) {
    const localInput = input.replace(/(?:Z|[+-]\d{2}:\d{2})$/, '').replace(/\.\d{1,3}$/, '');
    if (!parseLocalDate(localInput)) return null;
    const date = new Date(input);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} (?:GMT|UTC|[+-]\d{4})$/i.test(input)) {
    const date = new Date(input);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?)?$/.test(input)) {
    return localDateTimeToInstant(input, timeZone);
  }
  return null;
}

function eventStatusFromSource(value) {
  const status = String(value || '').split('/').pop().toLowerCase();
  if (status.includes('cancel')) return 'cancelled';
  if (status.includes('reschedul')) return 'rescheduled';
  return '';
}

function flattenJsonLd(value, output = []) {
  if (Array.isArray(value)) {
    value.forEach(item => flattenJsonLd(item, output));
  } else if (isObject(value)) {
    output.push(value);
    if (Array.isArray(value['@graph'])) flattenJsonLd(value['@graph'], output);
  }
  return output;
}

function schemaTypes(value) {
  const types = Array.isArray(value?.['@type']) ? value['@type'] : [value?.['@type']];
  return types.filter(type => typeof type === 'string').map(type => type.split('/').pop().toLowerCase());
}

export function extractJsonLdRecords(html) {
  const records = [];
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  for (const match of String(html || '').matchAll(scriptPattern)) {
    if (!/\btype\s*=\s*["']application\/ld\+json["']/i.test(match[1])) continue;
    const content = match[2].replace(/^\s*<!--|-->\s*$/g, '').trim();
    try {
      records.push(...flattenJsonLd(JSON.parse(content)));
    } catch {
      continue;
    }
  }
  return records;
}

function isContentLink(url, source) {
  const prefixes = Array.isArray(source.itemPathPrefixes) ? source.itemPathPrefixes : [];
  return prefixes.some(prefix => url.pathname.startsWith(prefix) && url.pathname.length > prefix.length);
}

function parseAnchorRecords(html, source) {
  const records = [];
  const pattern = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (const match of String(html || '').matchAll(pattern)) {
    const hrefMatch = /\bhref\s*=\s*["']([^"']+)["']/i.exec(match[1]);
    if (!hrefMatch) continue;
    const url = resolvedOfficialUrl(decodeHtml(hrefMatch[1]), source.url, source);
    if (!url) continue;
    const parsedUrl = new URL(url);
    if (!isContentLink(parsedUrl, source)) continue;
    let title = safeText(plainText(match[2]), 300);
    if (/^(?:read more|more details|view more|details|詳細を見る|もっと見る)$/i.test(title)) {
      const preceding = String(html || '').slice(Math.max(0, match.index - 1200), match.index);
      const headings = [...preceding.matchAll(/<h[2-4]\b[^>]*>([\s\S]*?)<\/h[2-4]\s*>/gi)];
      const contextualTitle = headings.length ? safeText(plainText(headings.at(-1)[1]), 300) : '';
      if (contextualTitle) title = contextualTitle;
    }
    if ([...title].length < 4 || !/[^\s]/.test(title)) continue;
    if (source.includeTitlePattern && !new RegExp(source.includeTitlePattern, 'iu').test(title)) continue;
    records.push({
      recordType: 'announcement',
      title,
      url,
      summary: '',
      category: 'announcement',
      sourcePublishedAt: '',
    });
  }
  return records;
}

function jsonLdRecords(html, source) {
  const output = [];
  for (const item of extractJsonLdRecords(html)) {
    const types = schemaTypes(item);
    if (types.some(type => ['event', 'broadcastevent', 'screeningevent'].includes(type))) {
      const eventUrl = typeof item.url === 'string'
        ? resolvedOfficialUrl(item.url, source.url, source)
        : resolvedOfficialUrl(source.url, source.url, source);
      if (!eventUrl) continue;
      const eventLocation = item.location?.name || item.location?.address?.name ||
        item.location?.address?.streetAddress || '';
      const category = types.includes('screeningevent')
        ? 'screening'
        : types.includes('broadcastevent')
          ? 'livestream'
          : source.defaultCategory || 'convention';
      output.push({
        recordType: 'event',
        title: item.name || item.headline || '',
        url: eventUrl,
        summary: item.description || '',
        startAt: item.startDate || '',
        endAt: item.endDate || '',
        timezone: item.eventTimeZone || item.timeZone || source.timezone || '',
        location: eventLocation,
        imageUrl: typeof item.image === 'string' ? item.image : item.image?.url || '',
        category,
        sourceStatus: eventStatusFromSource(item.eventStatus),
      });
    } else if (types.some(type => ['article', 'newsarticle', 'blogposting'].includes(type))) {
      const articleUrl = typeof item.url === 'string'
        ? resolvedOfficialUrl(item.url, source.url, source)
        : typeof item.mainEntityOfPage === 'string'
          ? resolvedOfficialUrl(item.mainEntityOfPage, source.url, source)
          : '';
      if (!articleUrl) continue;
      output.push({
        recordType: 'announcement',
        title: item.headline || item.name || '',
        url: articleUrl,
        summary: item.description || '',
        category: 'announcement',
        sourcePublishedAt: item.datePublished || '',
      });
    }
  }
  return output;
}

export function extractOfficialWebsiteRecords(html, source) {
  if (!isVerifiedOfficialSource(source)) throw new Error('Unverified official source.');
  return [
    ...jsonLdRecords(html, source),
    ...parseAnchorRecords(html, source),
  ];
}

export function validateDiscoveredRecord(record, source) {
  const errors = [];
  if (!isVerifiedOfficialSource(source)) errors.push('Official source is not verified.');
  const title = safeText(plainText(record?.title), 300);
  if (!title) errors.push('A title is required.');
  const canonicalUrl = canonicalNewsUrl(record?.url);
  if (!canonicalUrl) errors.push('A valid source URL is required.');
  else {
    try {
      const url = new URL(canonicalUrl);
      if (url.protocol !== 'https:') errors.push('Record URL must use HTTPS.');
      if (url.username || url.password) errors.push('Record URL cannot contain credentials.');
      if (!trustedHost(url.hostname, source.officialHosts)) errors.push('Record URL is outside the verified official hosts.');
    } catch {
      errors.push('A valid source URL is required.');
    }
  }
  if (!['event', 'announcement'].includes(record?.recordType)) errors.push('Record type is unsupported.');
  if (record?.recordType === 'event') {
    if (!LIVE_EVENT_CATEGORIES.includes(record.category)) errors.push('Event category is unsupported.');
    if (!record.startAt) errors.push('An official event start date is required.');
    if (!LIVE_EVENT_STATUSES.includes(record.sourceStatus || 'upcoming')) errors.push('Event status is unsupported.');
  }
  return { valid: errors.length === 0, errors };
}

export function classifyLiveItem(record, now = new Date()) {
  const text = normalizeTitle([
    record?.title,
    record?.headline,
    record?.summary,
    record?.content,
  ].filter(Boolean).join(' '));

  const opportunityPattern = /\b(application|applications|apply|submission|entrant|entry period|registration|registrations|casting|audition|job opening|opportunity|応募|募集|エントリー)\b/iu;
  if (opportunityPattern.test(text)) {
    return { classification: 'opportunity', reason: 'Source content describes an application, registration, casting, or other opportunity.', dateStatus: 'source-dates-not-event-dates' };
  }

  const trailerPattern = /\b(trailer|teaser|pv|promotional video|preview|premiere|先行上映|予告編)\b/iu;
  if (trailerPattern.test(text) && (record?.trailerPremiereAt || record?.premiereAt || /\b(premiere|premieres|premiering|release date|launch date|公開|放送開始)\b/iu.test(text))) {
    return { classification: 'trailer_premiere', reason: 'Source content identifies a trailer or promotional-video premiere.', dateStatus: record?.trailerPremiereAt || record?.premiereAt ? 'verified' : 'date-not-verified' };
  }

  if (record?.recordType === 'event') {
    const startAt = record.startAt ? parseLiveDate(record.startAt, record.timezone || 'UTC') : null;
    const endAt = record.endAt ? parseLiveDate(record.endAt, record.timezone || 'UTC') : null;
    if (startAt) {
      const startKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(startAt);
      const nowKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now);
      if (!endAt && startKey === nowKey) {
        return { classification: 'happening_now', reason: 'A verified event date is today and no end date is claimed.', dateStatus: 'verified-start-date-only' };
      }
      if (endAt ? endAt < now : startAt < now) {
        const reportPattern = /\b(report|recap|results|review|highlights|wrapped|concluded|held|completed|レポート|開催レポート|終了)\b/iu;
        const archive = now.getTime() - startAt.getTime() >= 365 * 86400000;
        return {
          classification: archive ? 'archive' : (reportPattern.test(text) ? 'event_report' : 'event_report'),
          reason: archive
            ? 'The official source describes an event that is more than one year completed.'
            : 'The official source explicitly describes or contains a verified completed event.',
          dateStatus: 'verified',
        };
      }
      if (startAt <= now && (!endAt || endAt >= now)) {
        return { classification: 'happening_now', reason: 'A verified event start and end window contains the current time.', dateStatus: 'verified' };
      }
      return { classification: 'upcoming_event', reason: 'A verified official event date is in the future.', dateStatus: 'verified' };
    }
  }

  const reportPattern = /\b(report|recap|results|highlights|wrapped|concluded|held|completed|レポート|開催レポート|終了)\b/iu;
  if (reportPattern.test(text)) {
    return { classification: 'event_report', reason: 'Source content reports on a completed event rather than announcing an upcoming event.', dateStatus: 'unknown-unless-source-date' };
  }
  return { classification: 'event_announcement', reason: 'Source content is an official announcement, but no verified future event date is present.', dateStatus: 'date-not-verified' };
}

export function normalizeDiscoveredRecord(record, source, now = new Date()) {
  const validation = validateDiscoveredRecord(record, source);
  if (!validation.valid) return { valid: false, errors: validation.errors };
  const url = canonicalNewsUrl(record.url);
  const sourcePublishedAt = record.sourcePublishedAt
    ? parseLiveDate(record.sourcePublishedAt, source.timezone)
    : null;
  const trailerPremiereAt = record.trailerPremiereAt || record.premiereAt
    ? parseLiveDate(record.trailerPremiereAt || record.premiereAt, record.timezone || source.timezone)
    : null;
  const normalized = {
    id: `auto_${hash(url)}`,
    sourceId: source.id,
    mutableSource: source.mutable === true,
    title: safeText(plainText(record.title), 300),
    slug: `${slugify(record.title) || 'official-event'}-${hash(url, 8)}`,
    description: safeText(record.summary, 3000),
    category: record.recordType === 'event' ? record.category : 'announcement',
    sourceUrl: url,
    sourceName: safeText(source.name, 200),
    officialWebsite: canonicalNewsUrl(source.officialWebsite || source.url),
    discoveryMethod: 'official',
    verificationStatus: 'verified',
    observedAt: now,
    dateDiscovered: now,
    dateAddedToAnimoro: now,
    sourcePublicationDate: sourcePublishedAt,
    sourcePublishedAt,
  };
  if (record.recordType === 'event') {
    const timezone = safeText(record.timezone || source.timezone, 100);
    const startAt = parseLiveDate(record.startAt, timezone);
    const endAt = record.endAt ? parseLiveDate(record.endAt, timezone) : null;
    if (!startAt) return { valid: false, errors: ['Event start date is invalid or has no verifiable timezone.'] };
    if (record.endAt && !endAt) return { valid: false, errors: ['Event end date is invalid or has no verifiable timezone.'] };
    if (endAt && endAt < startAt) return { valid: false, errors: ['Event end date precedes its start date.'] };
    const status = deriveStatus({
      startAt,
      endAt,
      status: record.sourceStatus,
    }, now);
    const classificationResult = classifyLiveItem({
      ...record,
      startAt: record.startAt,
      endAt: record.endAt,
      timezone,
      trailerPremiereAt: trailerPremiereAt?.toISOString(),
    }, now);
    if (classificationResult.classification === 'event_report' ||
        classificationResult.classification === 'archive') {
      return {
        valid: true,
        type: 'announcement',
        record: {
          ...normalized,
          headline: normalized.title,
          content: normalized.description,
          category: classificationResult.classification,
          classification: classificationResult.classification,
          classificationReason: classificationResult.reason,
          dateStatus: classificationResult.dateStatus,
          eventStartAt: startAt,
          eventEndAt: endAt,
          trailerPremiereAt,
        },
      };
    }
    return {
      valid: true,
      type: 'event',
      record: {
        ...normalized,
        startAt,
        endAt,
        eventStartAt: startAt,
        eventEndAt: endAt,
        trailerPremiereAt,
        timezone: 'Asia/Kolkata',
        originalTimezone: timezone,
        location: safeText(record.location, 500),
        bannerUrl: resolvedOfficialUrl(record.imageUrl, source.url, source) || '',
        status,
        statusUpdatedAt: now,
        classification: classificationResult.classification,
        classificationReason: classificationResult.reason,
        dateStatus: classificationResult.dateStatus,
        fingerprint: hash([
          normalizeTitle(record.title),
          record.category,
          startAt.toISOString(),
          normalizeTitle(record.location),
        ].join('|'), 64),
      },
    };
  }
  return {
    valid: true,
    type: 'announcement',
    record: {
      ...normalized,
      headline: normalized.title,
      content: normalized.description,
      sourcePublishedAt,
      trailerPremiereAt,
      eventStartAt: null,
      eventEndAt: null,
      ...(() => {
        const classification = classifyLiveItem({
          ...record,
          trailerPremiereAt: trailerPremiereAt?.toISOString(),
        }, now);
        return {
          classification: classification.classification,
          classificationReason: classification.reason,
          dateStatus: classification.dateStatus,
          category: classification.classification,
        };
      })(),
    },
  };
}

export function deduplicateLiveRecords(records) {
  const seenUrls = new Map();
  const seenContent = new Map();
  const unique = [];
  for (const record of (Array.isArray(records) ? records : [])) {
    const url = canonicalNewsUrl(record?.record?.sourceUrl);
    const item = record?.record || {};
    const contentKey = [
      record?.type,
      normalizeTitle(item.title || item.headline),
      item.startAt instanceof Date ? item.startAt.toISOString() : '',
    ].join('|');
    const duplicateIndex = seenUrls.get(url) ?? seenContent.get(contentKey);
    if (duplicateIndex !== undefined) {
      const current = unique[duplicateIndex];
      const mergedRecord = { ...current.record };
      for (const [field, value] of Object.entries(item)) {
        if ((mergedRecord[field] === undefined || mergedRecord[field] === null || mergedRecord[field] === '') &&
            value !== undefined && value !== null && value !== '') {
          mergedRecord[field] = value;
        }
      }
      unique[duplicateIndex] = { ...current, record: mergedRecord };
      continue;
    }
    if (!url) continue;
    const index = unique.push(record) - 1;
    seenUrls.set(url, index);
    seenContent.set(contentKey, index);
  }
  return unique;
}

function decodeResponseDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toTimestamp(value, timestampFromDate) {
  return timestampFromDate(value);
}

async function fetchWithRetry(url, {
  fetchImpl,
  headers,
  timeoutMs,
  retries,
}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, {
        signal: controller.signal,
        headers,
        redirect: 'follow',
      });
      if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel();
        throw new Error(`Source returned transient HTTP ${response.status}.`);
      }
      if (response.status !== 304) {
        const contentLength = Number(response.headers?.get?.('content-length') || 0);
        if (contentLength > MAX_SOURCE_BYTES) throw new Error('Official source response exceeds the size limit.');
      }
      const body = response.status === 304 ? '' : await response.text();
      clearTimeout(timeout);
      return { response, body };
    } catch (error) {
      clearTimeout(timeout);
      lastError = error;
      if (attempt < retries) await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
  throw lastError;
}

function responseIsOfficial(response, source) {
  const finalUrl = response.url || source.url;
  try {
    const url = new URL(finalUrl);
    return url.protocol === 'https:' && trustedHost(url.hostname, source.officialHosts);
  } catch {
    return false;
  }
}

function responseContentType(response) {
  return String(response.headers?.get?.('content-type') || '').toLowerCase();
}

function apiText(value) {
  if (typeof value === 'string') return value;
  return isObject(value) && typeof value.rendered === 'string' ? value.rendered : '';
}

function recordsFromApi(payload, source) {
  const items = Array.isArray(payload) ? payload : payload?.data || payload?.items || payload?.results;
  if (!Array.isArray(items)) throw new Error('Official API response did not contain a record list.');
  return items.map(item => {
    const datePublished = item.datePublished || item.date_gmt || item.publishedAt || item.date || '';
    const sourcePublishedAt = item.date_gmt === datePublished &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(datePublished)
      ? `${datePublished}Z`
      : datePublished;
    return {
      recordType: item.recordType === 'event' || item.startDate || item.startAt ? 'event' : 'announcement',
      title: plainText(apiText(item.title) || apiText(item.name) || apiText(item.headline)),
      url: apiText(item.url) || apiText(item.link),
      summary: plainText(apiText(item.description) || apiText(item.excerpt) || apiText(item.summary)),
      startAt: item.startDate || item.startAt || '',
      endAt: item.endDate || item.endAt || '',
      timezone: item.timezone || item.timeZone || source.timezone || '',
      trailerPremiereAt: item.trailerPremiereAt || item.premiereAt || '',
      location: apiText(item.location?.name) || apiText(item.location),
      imageUrl: apiText(item.image?.url) || apiText(item.image),
      category: LIVE_EVENT_CATEGORIES.includes(item.category) ? item.category : source.defaultCategory || 'announcement',
      sourceStatus: eventStatusFromSource(item.eventStatus || item.status),
      sourcePublishedAt,
    };
  });
}

async function discoverSource(source, { fetchImpl, firestore, now, timeoutMs, retries }) {
  if (!isVerifiedOfficialSource(source) || !allowedSourceRequestUrl(source)) {
    throw new Error('Source registry URL does not match its verified official host.');
  }
  const stateRef = firestore.collection('live_source_state').doc(source.id);
  const stateSnapshot = await stateRef.get();
  const state = stateSnapshot.exists ? stateSnapshot.data() || {} : {};
  const requestHeaders = {
    Accept: source.method === 'rss'
      ? 'application/rss+xml, application/atom+xml, application/xml, text/xml'
      : source.method === 'api'
        ? 'application/json'
        : 'text/html, application/xhtml+xml',
  };
  if (state.etag) requestHeaders['If-None-Match'] = state.etag;
  if (state.lastModified) requestHeaders['If-Modified-Since'] = state.lastModified;
  if (source.mutable === true) {
    const response = await safeFetchOfficialSource(source.url, {
      allowedHosts: source.allowedHosts || source.officialHosts,
      timeoutMs,
    });
    let records;
    if (source.method === 'website') {
      records = extractOfficialWebsiteRecords(response.body, source);
    } else if (source.method === 'rss') {
      records = parseRssXml(response.body, source).map(item => ({
        recordType: 'announcement',
        title: item.title,
        url: item.url,
        summary: item.summary,
        category: 'announcement',
        sourcePublishedAt: item.publishedAt,
      }));
    } else if (source.method === 'api') {
      if (!String(response.headers['content-type'] || '').includes('json')) throw new Error('Official API did not return JSON.');
      records = recordsFromApi(JSON.parse(response.body), source);
    } else {
      throw new Error('Unsupported official source discovery method.');
    }
    return {
      records,
      unchanged: false,
      contentHash: hash(response.body, 64),
      etag: '',
      lastModified: '',
    };
  }
  const { response, body } = await fetchWithRetry(source.url, {
    fetchImpl,
    headers: requestHeaders,
    timeoutMs,
    retries,
  });
  if (response.status === 304) {
    return { records: [], unchanged: true, etag: state.etag || '', lastModified: state.lastModified || '' };
  }
  if (!response.ok) throw new Error(`Official source returned HTTP ${response.status}.`);
  let allowedFinalHost = responseIsOfficial(response, source);
  if (source.method === 'rss' && source.feedHosts?.length) {
    const finalUrl = new URL(response.url || source.url);
    allowedFinalHost = finalUrl.protocol === 'https:' && trustedHost(finalUrl.hostname, source.feedHosts);
  } else if (source.method === 'api' && source.apiHosts?.length) {
    const finalUrl = new URL(response.url || source.url);
    allowedFinalHost = finalUrl.protocol === 'https:' && trustedHost(finalUrl.hostname, source.apiHosts);
  }
  if (!allowedFinalHost) throw new Error('Source redirected outside its verified host.');
  if (new TextEncoder().encode(body).length > MAX_SOURCE_BYTES) throw new Error('Official source response exceeds the size limit.');
  const contentHash = hash(body, 64);
  if (state.contentHash && state.contentHash === contentHash) {
    return {
      records: [],
      unchanged: true,
      contentHash,
      etag: response.headers?.get?.('etag') || state.etag || '',
      lastModified: response.headers?.get?.('last-modified') || state.lastModified || '',
    };
  }
  let records;
  if (source.method === 'website') {
    records = extractOfficialWebsiteRecords(body, source);
  } else if (source.method === 'rss') {
    records = parseRssXml(body, source).map(item => ({
      recordType: 'announcement',
      title: item.title,
      url: item.url,
      summary: item.summary,
      category: 'announcement',
      sourcePublishedAt: item.publishedAt,
    }));
  } else if (source.method === 'api') {
    if (!responseContentType(response).includes('json')) throw new Error('Official API did not return JSON.');
    records = recordsFromApi(JSON.parse(body), source);
  } else {
    throw new Error('Unsupported official source discovery method.');
  }
  return {
    records,
    unchanged: false,
    contentHash,
    etag: response.headers?.get?.('etag') || '',
    lastModified: response.headers?.get?.('last-modified') || '',
  };
}

function publicProjection(type, record, timestampFromDate, now) {
  const fields = type === 'event' ? LIVE_EVENT_FIELDS : LIVE_ANNOUNCEMENT_FIELDS;
  const projection = {};
  for (const field of fields) {
    const value = record[field];
    if (value !== undefined) projection[field] = value instanceof Date ? toTimestamp(value, timestampFromDate) : value;
  }
  projection.publicationStatus = 'published';
  projection.visibility = 'public';
  projection.updatedAt = toTimestamp(now, timestampFromDate);
  return projection;
}

async function publishRecord(firestore, item, { timestampFromDate, now }) {
  const type = item.type;
  const collectionName = type === 'event' ? 'live_events' : 'live_announcements';
  const publicCollection = type === 'event' ? 'live_public_events' : 'live_public_announcements';
  let record = item.record;
  if (record.mutableSource === true) {
    const pendingRef = firestore.collection('live_discovery_pending').doc(record.id);
    await pendingRef.set({
      ...record,
      type,
      reviewStatus: 'pending_review',
      discoveredAt: toTimestamp(now, timestampFromDate),
      updatedAt: toTimestamp(now, timestampFromDate),
    }, { merge: false });
    return { published: false, pendingReview: true, keptManual: false };
  }
  if (type === 'event') {
    const collection = firestore.collection(collectionName);
    const sourceMatch = await collection.where('sourceUrl', '==', record.sourceUrl).limit(1).get();
    const fingerprintMatch = sourceMatch.empty
      ? await collection.where('fingerprint', '==', record.fingerprint).limit(1).get()
      : sourceMatch;
    if (!fingerprintMatch.empty) {
      record = { ...record, id: fingerprintMatch.docs[0].id };
    }
  }
  const canonicalRef = firestore.collection(collectionName).doc(record.id);
  const publicRef = firestore.collection(publicCollection).doc(record.id);
  const previous = await canonicalRef.get();
  const previousData = previous.exists ? previous.data() || {} : null;
  if (previousData && previousData.discoveryMethod !== 'official') {
    return { published: false, keptManual: true };
  }
  const createdAt = previous.exists
    ? previous.data()?.createdAt || toTimestamp(now, timestampFromDate)
    : toTimestamp(now, timestampFromDate);
  const canonical = {
    ...record,
    createdAt,
    updatedAt: toTimestamp(now, timestampFromDate),
    publicationStatus: 'published',
    visibility: 'public',
  };
  const batch = firestore.batch();
  batch.set(canonicalRef, canonical, { merge: false });
  batch.set(publicRef, publicProjection(type, canonical, timestampFromDate, now), { merge: false });
  await batch.commit();
  return { published: true, keptManual: false };
}

async function updatePublishedStatuses(firestore, now, timestampFromDate) {
  const snapshot = await firestore.collection('live_events').where('discoveryMethod', '==', 'official').get();
  let updated = 0;
  for (const document of snapshot.docs) {
    const record = document.data() || {};
    const startAt = decodeResponseDate(record.startAt);
    const endAt = decodeResponseDate(record.endAt);
    const nextStatus = deriveStatus({ startAt, endAt, status: record.status }, now);
    if (nextStatus === record.status) continue;
    const patch = {
      status: nextStatus,
      statusUpdatedAt: toTimestamp(now, timestampFromDate),
      updatedAt: toTimestamp(now, timestampFromDate),
    };
    const batch = firestore.batch();
    batch.set(firestore.collection('live_events').doc(document.id), patch, { merge: true });
    batch.set(firestore.collection('live_public_events').doc(document.id), patch, { merge: true });
    await batch.commit();
    updated += 1;
  }
  return updated;
}

async function acquireLock(firestore, runId, now, timestampFromDate, leaseMs) {
  const lockRef = firestore.collection('live_discovery_state').doc('lock');
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(lockRef);
    const data = snapshot.exists ? snapshot.data() || {} : {};
    const leaseUntil = decodeResponseDate(data.leaseUntil);
    if (leaseUntil && leaseUntil.getTime() > now.getTime()) return false;
    transaction.set(lockRef, {
      runId,
      leaseUntil: toTimestamp(new Date(now.getTime() + leaseMs), timestampFromDate),
      updatedAt: toTimestamp(now, timestampFromDate),
    });
    return true;
  });
}

async function releaseLock(firestore, runId, now, timestampFromDate) {
  const lockRef = firestore.collection('live_discovery_state').doc('lock');
  await firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(lockRef);
    if (snapshot.exists && snapshot.data()?.runId === runId) {
      transaction.set(lockRef, { runId: null, leaseUntil: toTimestamp(now, timestampFromDate), updatedAt: toTimestamp(now, timestampFromDate) }, { merge: true });
    }
  });
}

function discoveryStatusSource(source, timestampFromDate) {
  const {
    sourceId, sourceName, status, discovered, valid, rejected, checkedAt,
    eventsDiscovered, announcementsDiscovered, eventsRejected, announcementsRejected,
    rejectionReasons, error,
  } = source;
  return {
    sourceId,
    sourceName,
    status,
    checkedAt: checkedAt ? toTimestamp(new Date(checkedAt), timestampFromDate) : null,
    discovered,
    valid,
    rejected,
    eventsDiscovered,
    announcementsDiscovered,
    eventsRejected,
    announcementsRejected,
    rejectionReasons,
    error,
  };
}

export async function runLiveDiscovery({
  firestore,
  fetchImpl = fetch,
  sources = LIVE_DISCOVERY_SOURCES,
  now: getNow = () => new Date(),
  timestampFromDate = Timestamp.fromDate,
  timeoutMs = 5000,
  retries = 1,
  lockLeaseMs = 60_000,
  logger = console,
} = {}) {
  if (!firestore) throw new Error('Firestore is required for Live discovery.');
  if (typeof firestore.runTransaction !== 'function') throw new Error('Firestore transactions are required for Live discovery locking.');
  const startedAt = getNow();
  const runId = `live-${randomUUID()}`;
  if (!await acquireLock(firestore, runId, startedAt, timestampFromDate, lockLeaseMs)) {
    return { runId, skipped: true, reason: 'A Live discovery run is already active.', discovered: 0, published: 0, errors: [] };
  }
  const runRef = firestore.collection('live_discovery_runs').doc(runId);
  const latestStatusRef = firestore.collection('live_discovery_state').doc('latest');
  let mutableSources = [];
  try {
    const snapshot = await firestore.collection('live_official_sources').get();
    for (const document of snapshot.docs || []) {
      const record = document.data() || {};
      if (record.lifecycle !== 'verified' || record.enabled !== true ||
          record.verified !== true || record.verificationStatus !== 'verified') continue;
      mutableSources.push({
        ...record,
        id: document.id,
        url: record.url,
        officialWebsite: record.officialWebsite,
        officialHosts: record.allowedHosts || record.officialHosts,
        allowedHosts: record.allowedHosts || record.officialHosts,
        verified: true,
        verificationStatus: 'verified',
        mutable: true,
      });
    }
  } catch {}
  const enabledSources = [
    ...sources.filter(source => source.enabled !== false),
    ...mutableSources,
  ];
  const counts = {
    eventsDiscovered: 0,
    announcementsDiscovered: 0,
    eventsRejected: 0,
    announcementsRejected: 0,
    eventsSaved: 0,
    announcementsSaved: 0,
    eventsPublished: 0,
    announcementsPublished: 0,
  };
  let sourceSummaries = enabledSources.map(source => ({
    sourceId: source.id,
    sourceName: safeText(source.name, 200),
    status: 'pending',
    discovered: 0,
    valid: 0,
    rejected: 0,
    rejectionReasons: [],
    error: null,
  }));
  let sourcesChecked = 0;
  let sourcesPending = enabledSources.length;
  let sourcesFailed = 0;
  try {
    await runRef.set({
      runId,
      status: 'running',
      startedAt: toTimestamp(startedAt, timestampFromDate),
      sourceCount: enabledSources.length,
    });
    await latestStatusRef.set({
      status: 'running',
      lastAttemptAt: toTimestamp(startedAt, timestampFromDate),
      sourcesChecked: 0,
      sourcesPending: enabledSources.length,
      sourcesFailed: 0,
      ...counts,
      sources: sourceSummaries,
    }, { merge: true });
    const sourceRuns = await Promise.allSettled(enabledSources.map(async source => {
      try {
        const result = await discoverSource(source, { fetchImpl, firestore, now: startedAt, timeoutMs, retries });
        const completedAt = getNow();
        await firestore.collection('live_source_state').doc(source.id).set({
          sourceId: source.id,
          sourceName: source.name,
          lastCheckedAt: toTimestamp(completedAt, timestampFromDate),
          lastSuccessfulAt: toTimestamp(completedAt, timestampFromDate),
          contentHash: result.contentHash || '',
          etag: result.etag || '',
          lastModified: result.lastModified || '',
          status: result.unchanged ? 'unchanged' : 'success',
          error: null,
        }, { merge: true });
        const records = result.records.map(candidate => normalizeDiscoveredRecord(candidate, source, completedAt));
        const rejectionReasons = [];
        const rejectionCounts = { eventsRejected: 0, announcementsRejected: 0 };
        const accepted = records.filter((item, index) => {
          if (item.valid) return true;
          const recordType = result.records[index]?.recordType === 'event' ? 'event' : 'announcement';
          rejectionCounts[recordType === 'event' ? 'eventsRejected' : 'announcementsRejected'] += 1;
          logger.warn?.('Live record rejected by validation.', { sourceId: source.id, errors: item.errors });
          if (rejectionReasons.length < 20) rejectionReasons.push({
            recordType,
            errors: item.errors,
          });
          return false;
        });
        const eventsDiscovered = result.records.filter(record => record.recordType === 'event').length;
        const announcementsDiscovered = result.records.length - eventsDiscovered;
        return {
          sourceId: source.id,
          sourceName: safeText(source.name, 200),
          status: result.unchanged ? 'unchanged' : 'success',
          checkedAt: completedAt.toISOString(),
          discovered: result.records.length,
          valid: accepted.length,
          rejected: records.length - accepted.length,
          eventsDiscovered,
          announcementsDiscovered,
          ...rejectionCounts,
          rejectionReasons,
          records: accepted,
          error: null,
        };
      } catch (error) {
        const message = safeText(error?.message || String(error), 500);
        const completedAt = getNow();
        await firestore.collection('live_source_state').doc(source.id).set({
          sourceId: source.id,
          sourceName: source.name,
          lastCheckedAt: toTimestamp(completedAt, timestampFromDate),
          status: 'error',
          error: message,
        }, { merge: true });
        return {
          sourceId: source.id,
          sourceName: safeText(source.name, 200),
          status: 'error',
          checkedAt: completedAt.toISOString(),
          discovered: 0,
          valid: 0,
          rejected: 0,
          eventsDiscovered: 0,
          announcementsDiscovered: 0,
          eventsRejected: 0,
          announcementsRejected: 0,
          rejectionReasons: [],
          records: [],
          error: message,
        };
      }
    }));
    const fatalSourceFailures = sourceRuns
      .map((result, index) => ({ result, source: enabledSources[index] }))
      .filter(item => item.result.status === 'rejected')
      .map(({ result, source }) => new Error(`${source.id}: ${result.reason?.message || String(result.reason)}`));
    const results = sourceRuns.map((result, index) => {
      if (result.status === 'fulfilled') return result.value;
      const source = enabledSources[index];
      return {
        sourceId: source.id,
        sourceName: safeText(source.name, 200),
        status: 'error',
        checkedAt: getNow().toISOString(),
        discovered: 0,
        valid: 0,
        rejected: 0,
        eventsDiscovered: 0,
        announcementsDiscovered: 0,
        eventsRejected: 0,
        announcementsRejected: 0,
        rejectionReasons: [],
        records: [],
        error: safeText(result.reason?.message || String(result.reason), 500),
      };
    });
    sourceSummaries = results;
    sourcesChecked = results.length;
    sourcesPending = Math.max(0, enabledSources.length - sourcesChecked);
    sourcesFailed = results.filter(result => result.status === 'error').length;
    if (fatalSourceFailures.length) {
      throw new AggregateError(fatalSourceFailures, 'Live source state could not be persisted.');
    }
    const records = deduplicateLiveRecords(results.flatMap(result => result.records));
    counts.eventsDiscovered = results.reduce((total, result) => total + result.eventsDiscovered, 0);
    counts.announcementsDiscovered = results.reduce((total, result) => total + result.announcementsDiscovered, 0);
    counts.eventsRejected = results.reduce((total, result) => total + result.eventsRejected, 0);
    counts.announcementsRejected = results.reduce((total, result) => total + result.announcementsRejected, 0);
    for (const item of records) {
      const publication = await publishRecord(firestore, item, { timestampFromDate, now: getNow() });
      if (!publication.published) continue;
      const type = item.type === 'event' ? 'events' : 'announcements';
      counts[`${type}Saved`] += 1;
      counts[`${type}Published`] += 1;
    }
    const statusUpdates = await updatePublishedStatuses(firestore, getNow(), timestampFromDate);
    const errors = results.filter(result => result.error).map(({ sourceId, error }) => ({ sourceId, error }));
    const finishedAt = getNow();
    const summary = {
      runId,
      status: errors.length ? 'partial' : 'completed',
      discovered: results.reduce((total, result) => total + result.discovered, 0),
      published: records.length,
      rejected: results.reduce((total, result) => total + result.rejected, 0),
      sourcesChecked,
      sourcesPending,
      sourcesFailed,
      ...counts,
      statusUpdates,
      sources: results.map(({ records: _records, ...result }) => result),
      errors,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
    };
    if (!errors.length) summary.lastSuccessfulAt = finishedAt.toISOString();
    await runRef.set({
      ...summary,
      startedAt: toTimestamp(startedAt, timestampFromDate),
      finishedAt: toTimestamp(finishedAt, timestampFromDate),
    }, { merge: true });
    const statusSummary = {
      ...summary,
      lastAttemptAt: toTimestamp(startedAt, timestampFromDate),
      finishedAt: toTimestamp(finishedAt, timestampFromDate),
      sources: summary.sources.map(source => discoveryStatusSource(source, timestampFromDate)),
    };
    if (summary.lastSuccessfulAt) {
      statusSummary.lastSuccessfulAt = toTimestamp(finishedAt, timestampFromDate);
    } else {
      delete statusSummary.lastSuccessfulAt;
    }
    await latestStatusRef.set(statusSummary, { merge: true });
    return summary;
  } catch (error) {
    const finishedAt = getNow();
    try {
      await runRef.set({
        status: 'failed',
        error: safeText(error?.message || String(error), 500),
        finishedAt: toTimestamp(finishedAt, timestampFromDate),
        sourcesChecked,
        sourcesPending,
        sourcesFailed,
        ...counts,
      }, { merge: true });
      await latestStatusRef.set({
        status: 'failed',
        lastAttemptAt: toTimestamp(startedAt, timestampFromDate),
        finishedAt: toTimestamp(finishedAt, timestampFromDate),
        sourcesChecked,
        sourcesPending,
        sourcesFailed,
        ...counts,
        sources: sourceSummaries.map(source => discoveryStatusSource(source, timestampFromDate)),
        error: safeText(error?.message || String(error), 500),
      }, { merge: true });
    } catch (logError) {
      logger.error?.('Could not persist Live discovery failure status.', logError?.message || String(logError));
    }
    throw error;
  } finally {
    await releaseLock(firestore, runId, getNow(), timestampFromDate);
  }
}
