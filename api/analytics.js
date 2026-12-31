import { Timestamp } from 'firebase-admin/firestore';
import { authorizeAdminRequest } from './_lib/admin-auth.js';
import { isMissingFirestoreIndexError } from './_lib/firestore-errors.js';
import { createSeoCopilotHandler } from './_lib/seo-copilot.js';
import { createNewsAutomationHandler } from './_lib/news-automation-handler.js';
import { runNewsAutomation } from './_lib/news-automation.js';
import { createLiveDiscoveryHandler, createScheduledAutomationHandler } from './_lib/live-discovery-handler.js';
import { runLiveDiscovery } from './_lib/live-discovery.js';
import { createLivePublicApiHandler } from './_lib/live-public-api.js';
import { createLiveEventPageHandler } from './_lib/live-event-page.js';
import { createLiveDiscoveryStatusHandler } from './_lib/live-discovery-status.js';
import { createAdminStatusHandler } from './_lib/admin-status.js';
import { createLivePublicationHandler } from './_lib/live-publication-handler.js';
import { createLiveSourceManagementHandler } from './_lib/live-source-management-handler.js';
import { createLiveReviewHandler } from './_lib/live-review-handler.js';
import { createMangaDexHandler } from './_lib/mangadex-handler.js';
import { getAdminServices } from './_lib/firebase-admin.js';
import { getUtcRankingWindow, RANKING_PERIODS } from './_lib/anime-rankings.js';
import {
  getDateInTimeZone,
  getIndiaDayBounds,
  parseDate,
  parseDateRange,
  isValidAnalyticsId,
  sanitizeLabel,
} from './_lib/analytics.js';

const PAGE_SIZE = 50;
export const RANKING_READ_CEILING = 1000;
const SCAN_SIZE = 150;
const MAX_SCANNED_EVENTS = 3000;
const DAY_MS = 86400000;
const PERFORMANCE_BATCH_SIZE = 500;
const PERFORMANCE_RETENTION_DAYS = 90;

function sendJson(response, statusCode, payload) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.statusCode = statusCode;
  return response.end(JSON.stringify(payload));
}

function dateString(date) {
  return date.toISOString().slice(0, 10);
}

function countQuery(query) {
  return query.count().get().then(snapshot => snapshot.data().count);
}

function mergeCounts(target, incoming = {}) {
  for (const [key, value] of Object.entries(incoming)) {
    if (Number.isFinite(value)) target[key] = (target[key] || 0) + value;
  }
}

function getDateParams(query, now) {
  const today = dateString(now);
  const startDate = typeof query.startDate === 'string' ? query.startDate : today;
  const endDate = typeof query.endDate === 'string' ? query.endDate : today;
  const range = parseDateRange({ startDate, endDate }, now);
  return range.error ? { error: range.error } : { ...range, startDate, endDate };
}

function formatPerformanceArticle(article, articleId, pageViews) {
  return {
    id: articleId,
    slug: typeof article.slug === 'string' ? article.slug : '',
    title: sanitizeLabel(article.title, 200) || 'Deleted or unavailable article',
    category: sanitizeLabel(article.category, 100) || 'Uncategorized',
    pageViews,
  };
}

function getPerformanceChange(current, previous) {
  if (previous === 0) {
    return {
      change: current,
      changePercent: current === 0 ? 0 : null,
      trend: current === 0 ? 'unchanged' : 'new',
    };
  }
  const change = current - previous;
  return {
    change,
    changePercent: Math.round((change / previous) * 1000) / 10,
    trend: change > 0 ? 'up' : change < 0 ? 'down' : 'unchanged',
  };
}

export function buildPerformanceReport({ reportDate, previousDate, events, publishedArticles }) {
  const dayStats = new Map([
    [reportDate, { pageViews: 0, articleViews: 0, visitors: new Set(), articleCounts: new Map() }],
    [previousDate, { pageViews: 0, articleViews: 0, visitors: new Set(), articleCounts: new Map() }],
  ]);
  const eventArticles = new Map();
  const articleById = new Map(publishedArticles.map(article => [article.id, article]));

  for (const event of events) {
    if (event.eventType !== 'page_view') continue;
    const timestamp = event.timestamp?.toDate?.() || event.timestamp;
    if (!(timestamp instanceof Date) || Number.isNaN(timestamp.getTime())) continue;
    const date = getDateInTimeZone(timestamp);
    const day = dayStats.get(date);
    if (!day) continue;

    day.pageViews += 1;
    if (typeof event.visitorId === 'string' && event.visitorId) day.visitors.add(event.visitorId);
    if (typeof event.articleId !== 'string' || !event.articleId) continue;

    day.articleViews += 1;
    day.articleCounts.set(event.articleId, (day.articleCounts.get(event.articleId) || 0) + 1);
    if (!eventArticles.has(event.articleId)) {
      eventArticles.set(event.articleId, {
        id: event.articleId,
        title: sanitizeLabel(event.articleTitle, 200) || 'Deleted or unavailable article',
        slug: typeof event.articleSlug === 'string' ? event.articleSlug : '',
        category: articleById.get(event.articleId)?.category || 'Uncategorized',
      });
    }
  }

  const selectedDay = dayStats.get(reportDate);
  const previousDay = dayStats.get(previousDate);
  const articles = publishedArticles.map(article => {
    const yesterdayViews = selectedDay.articleCounts.get(article.id) || 0;
    const previousDayViews = previousDay.articleCounts.get(article.id) || 0;
    return {
      ...article,
      yesterdayViews,
      previousDayViews,
      ...getPerformanceChange(yesterdayViews, previousDayViews),
    };
  }).sort((left, right) =>
    right.yesterdayViews - left.yesterdayViews || left.title.localeCompare(right.title)
  );
  const trafficChange = getPerformanceChange(selectedDay.pageViews, previousDay.pageViews);
  const topArticles = [...selectedDay.articleCounts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 5)
    .map(([id, pageViews]) => formatPerformanceArticle(
      articleById.get(id) || eventArticles.get(id) || {},
      id,
      pageViews,
    ));
  const categoryCounts = new Map();
  for (const article of articles) {
    if (article.yesterdayViews) {
      categoryCounts.set(article.category, (categoryCounts.get(article.category) || 0) + article.yesterdayViews);
    }
  }
  const categories = [...categoryCounts.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([category, pageViews]) => ({ category, pageViews }));

  return {
    date: reportDate,
    previousDate,
    timeZone: 'Asia/Kolkata',
    summary: {
      pageViews: selectedDay.pageViews,
      uniqueVisitors: selectedDay.visitors.size,
      articleViews: selectedDay.articleViews,
      publishedArticles: publishedArticles.length,
      previousDayPageViews: previousDay.pageViews,
      ...trafficChange,
    },
    chart: [
      { date: previousDate, pageViews: previousDay.pageViews },
      { date: reportDate, pageViews: selectedDay.pageViews },
    ],
    topArticles,
    lowestArticles: [...articles].sort((left, right) =>
      left.yesterdayViews - right.yesterdayViews || left.title.localeCompare(right.title)
    ).slice(0, 5),
    articles,
    categories,
  };
}

async function loadPerformance(firestore, reportDate) {
  const selectedBounds = getIndiaDayBounds(reportDate);
  const previousDate = new Date(parseDate(reportDate).getTime() - DAY_MS).toISOString().slice(0, 10);
  const previousBounds = getIndiaDayBounds(previousDate);
  let eventQuery = firestore.collection('analytics_events')
    .where('timestamp', '>=', Timestamp.fromDate(previousBounds.start))
    .where('timestamp', '<', Timestamp.fromDate(selectedBounds.end))
    .orderBy('timestamp', 'asc');
  const events = [];
  let batch = await eventQuery.limit(PERFORMANCE_BATCH_SIZE).get();
  while (batch.docs.length) {
    events.push(...batch.docs.map(document => document.data()));
    if (batch.docs.length < PERFORMANCE_BATCH_SIZE) break;
    eventQuery = eventQuery.startAfter(batch.docs[batch.docs.length - 1]);
    batch = await eventQuery.limit(PERFORMANCE_BATCH_SIZE).get();
  }

  const articleSnapshot = await firestore.collection('posts')
    .where('status', '==', 'published')
    .get();
  const publishedArticles = articleSnapshot.docs.map(document => {
    const article = document.data();
    return {
      id: document.id,
      title: sanitizeLabel(article.title, 200) || 'Untitled article',
      slug: typeof article.slug === 'string' ? article.slug : '',
      category: sanitizeLabel(article.category, 100) || 'Uncategorized',
    };
  });
  return buildPerformanceReport({ reportDate, previousDate, events, publishedArticles });
}

async function loadSummary(firestore, range, now) {
  const summaryRefs = [];
  for (let day = range.start.getTime(); day < range.end.getTime(); day += DAY_MS) {
    summaryRefs.push(firestore.collection('analytics_daily_summaries').doc(dateString(new Date(day))).get());
  }
  const snapshots = await Promise.all(summaryRefs);
  const days = snapshots.map((snapshot, index) => {
    const date = dateString(new Date(range.start.getTime() + index * DAY_MS));
    const data = snapshot.exists ? snapshot.data() : {};
    return {
      date,
      pageViews: Number(data.pageViews || 0),
      uniqueVisitors: Number(data.uniqueVisitors || 0),
      engagementTotalSeconds: Number(data.engagementTotalSeconds || 0),
      engagementEvents: Number(data.engagementEvents || 0),
    };
  });

  const from = Timestamp.fromDate(range.start);
  const to = Timestamp.fromDate(range.end);
  const visitors = firestore.collection('analytics_visitors')
    .where('lastSeenAt', '>=', from)
    .where('lastSeenAt', '<', to);
  const [uniqueVisitors, returningVisitors, todayVisitors, activeVisitors] = await Promise.all([
    countQuery(visitors),
    countQuery(visitors.where('firstSeenAt', '<', from)),
    countQuery(firestore.collection('analytics_visitors')
      .where('lastSeenAt', '>=', Timestamp.fromDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))))
      .where('lastSeenAt', '<', Timestamp.fromDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))))),
    countQuery(firestore.collection('analytics_visitors')
      .where('lastSeenAt', '>=', Timestamp.fromDate(new Date(now.getTime() - 5 * 60 * 1000)))),
  ]);

  const deviceCounts = {};
  const browserCounts = {};
  const operatingSystemCounts = {};
  const trafficSourceCounts = {};
  const articleCounts = {};
  snapshots.forEach(snapshot => {
    if (!snapshot.exists) return;
    const data = snapshot.data();
    mergeCounts(deviceCounts, data.deviceCounts);
    mergeCounts(browserCounts, data.browserCounts);
    mergeCounts(operatingSystemCounts, data.operatingSystemCounts);
    mergeCounts(trafficSourceCounts, data.trafficSourceCounts);
    mergeCounts(articleCounts, data.topArticles);
  });

  const topArticleIds = Object.entries(articleCounts)
    .sort((left, right) => right[1] - left[1])
    .slice(0, 10);
  const articleSnapshots = await Promise.all(topArticleIds.map(([id]) =>
    firestore.collection('posts').doc(id).get()
  ));
  const topArticles = topArticleIds.map(([id, pageViews], index) => {
    const snapshot = articleSnapshots[index];
    const article = snapshot.exists ? snapshot.data() : {};
    return {
      id,
      slug: typeof article.slug === 'string' ? article.slug : '',
      title: sanitizeLabel(article.title, 200) || 'Deleted or unavailable article',
      pageViews,
    };
  });

  const articleSnapshot = await firestore.collection('posts')
    .where('status', '==', 'published')
    .orderBy('views', 'desc')
    .limit(200)
    .get();
  const articles = articleSnapshot.docs.map(document => ({
    id: document.id,
    title: sanitizeLabel(document.data().title, 200) || 'Untitled article',
    slug: typeof document.data().slug === 'string' ? document.data().slug : '',
  }));
  const pageViews = days.reduce((total, day) => total + day.pageViews, 0);
  const engagementTotalSeconds = days.reduce((total, day) => total + day.engagementTotalSeconds, 0);
  const engagementEvents = days.reduce((total, day) => total + day.engagementEvents, 0);
  return {
    range: { startDate: range.startDate, endDate: range.endDate },
    pageViews,
    uniqueVisitors,
    todayVisitors,
    activeVisitors,
    returningVisitors,
    averageEngagementSeconds: engagementEvents ? Math.round(engagementTotalSeconds / engagementEvents) : 0,
    days,
    deviceCounts,
    browserCounts,
    operatingSystemCounts,
    trafficSourceCounts,
    topArticles,
    articles,
    activeVisitorsAsOf: now.toISOString(),
    activeWindowSeconds: 300,
    timeZone: 'UTC',
  };
}

function decodeCursor(cursor) {
  if (typeof cursor !== 'string' || cursor.length > 500) return null;
  try {
    const id = Buffer.from(cursor, 'base64url').toString('utf8');
    return /^[a-zA-Z0-9_-]{1,150}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function encodeCursor(id) {
  return Buffer.from(id).toString('base64url');
}

function eventMatches(event, filters) {
  if (filters.device && event.deviceCategory !== filters.device) return false;
  if (filters.articleId && event.articleId !== filters.articleId) return false;
  if (filters.source && event.trafficSource !== filters.source) return false;
  if (filters.query) {
    const query = filters.query.toLowerCase();
    const searchable = [event.visitorId, event.articleTitle, event.pagePath, event.referrer]
      .filter(Boolean).join(' ').toLowerCase();
    if (!searchable.includes(query)) return false;
  }
  return true;
}

function serializeEvent(document) {
  const event = document.data();
  return {
    id: document.id,
    eventType: event.eventType,
    visitorId: event.visitorId,
    sessionId: event.sessionId,
    articleId: event.articleId || '',
    articleSlug: event.articleSlug || '',
    articleTitle: event.articleTitle || '',
    pagePath: event.pagePath,
    pageTitle: event.pageTitle,
    deviceCategory: event.deviceCategory,
    browser: event.browser,
    operatingSystem: event.operatingSystem,
    country: event.country || null,
    city: event.city || null,
    referrer: event.referrer || '',
    trafficSource: event.trafficSource,
    timestamp: event.timestamp?.toDate?.().toISOString() || null,
    engagementSeconds: Number(event.engagementSeconds || 0),
  };
}

async function readEventPage(firestore, range, queryParams, visitorId = '') {
  let baseQuery = firestore.collection('analytics_events')
    .where('timestamp', '>=', Timestamp.fromDate(range.start))
    .where('timestamp', '<', Timestamp.fromDate(range.end));
  if (visitorId) baseQuery = baseQuery.where('visitorId', '==', visitorId);
  baseQuery = baseQuery.orderBy('timestamp', 'desc');

  const cursorId = decodeCursor(queryParams.cursor);
  if (queryParams.cursor && !cursorId) return { error: 'Invalid event page cursor.' };
  if (cursorId) {
    const cursorSnapshot = await firestore.collection('analytics_events').doc(cursorId).get();
    if (!cursorSnapshot.exists) return { error: 'Event page cursor has expired. Refresh the activity list.' };
    baseQuery = baseQuery.startAfter(cursorSnapshot);
  }

  const filters = {
    device: ['mobile', 'desktop', 'tablet'].includes(queryParams.device) ? queryParams.device : '',
    articleId: typeof queryParams.articleId === 'string' ? queryParams.articleId.slice(0, 150) : '',
    source: ['organic_search', 'direct', 'referral', 'social', 'campaign', 'unknown'].includes(queryParams.source)
      ? queryParams.source
      : '',
    query: sanitizeLabel(queryParams.q, 100),
  };
  const events = [];
  let scanned = 0;
  let lastScanned = '';
  let moreAvailable = false;
  let pageQuery = baseQuery;
  while (scanned < MAX_SCANNED_EVENTS && events.length < PAGE_SIZE) {
    const batch = await pageQuery.limit(SCAN_SIZE).get();
    if (!batch.docs.length) break;
    for (const document of batch.docs) {
      scanned += 1;
      lastScanned = document.id;
      const event = document.data();
      if ((!visitorId || event.visitorId === visitorId) && eventMatches(event, filters)) {
        events.push(serializeEvent(document));
        if (events.length === PAGE_SIZE) {
          moreAvailable = scanned < MAX_SCANNED_EVENTS || batch.docs.length === SCAN_SIZE;
          break;
        }
      }
    }
    if (events.length === PAGE_SIZE || batch.docs.length < SCAN_SIZE || scanned >= MAX_SCANNED_EVENTS) break;
    const lastDocument = batch.docs[batch.docs.length - 1];
    pageQuery = baseQuery.startAfter(lastDocument);
  }

  if (scanned >= MAX_SCANNED_EVENTS && lastScanned) moreAvailable = true;
  return {
    events,
    nextCursor: moreAvailable && lastScanned ? encodeCursor(lastScanned) : '',
    partial: scanned >= MAX_SCANNED_EVENTS,
  };
}

export async function readPreaggregatedRanking(firestore, period, now, {
  maxReads = RANKING_READ_CEILING,
} = {}) {
  const counts = new Map();
  const metadata = new Map();
  let latestUpdatedAt = null;
  let reads = 0;
  let incomplete = false;

  function cursorIdentity(document) {
    if (typeof document?.ref?.path === 'string') return document.ref.path;
    if (typeof document?.id === 'string') return document.id;
    const data = document?.data?.();
    return data?.animeId && data?.bucket
      ? `${data.bucket}:${data.animeId}`
      : data?.animeId
        ? String(data.animeId)
        : '';
  }

  async function readAllPages(query) {
    const documents = [];
    let cursorId = '';
    let cursorDocument = null;
    while (true) {
      const remainingReads = maxReads - reads;
      if (remainingReads <= 0) {
        incomplete = true;
        break;
      }
      const queryAllowance = Math.min(PAGE_SIZE, remainingReads);
      let pageQuery = query.limit(queryAllowance);
      if (cursorId) {
        if (typeof pageQuery.startAfter !== 'function') {
          incomplete = true;
          break;
        }
        pageQuery = pageQuery.startAfter(cursorDocument);
      }
      const snapshot = await pageQuery.get();
      let page = snapshot.docs || [];
      if (page.length > queryAllowance) page = page.slice(0, queryAllowance);
      reads += page.length;
      documents.push(...page);
      if (page.length === 0) break;

      const lastDocument = page[page.length - 1];
      const nextCursorId = cursorIdentity(lastDocument);
      if (!nextCursorId) {
        incomplete = true;
        break;
      }
      if (nextCursorId === cursorId) {
        incomplete = true;
        break;
      }
      cursorId = nextCursorId;
      cursorDocument = lastDocument;

      if (page.length < queryAllowance) break;
      if (reads >= maxReads) {
        incomplete = true;
        break;
      }
    }
    return documents;
  }
  let buckets = [];
  if (period === 'today') {
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    for (let hour = todayStart; hour <= now; hour = new Date(hour.getTime() + 3600000)) {
      buckets.push(hour.toISOString().slice(0, 13));
    }
  } else if (period === 'week') {
    const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    for (let day = monday; day <= now; day = new Date(day.getTime() + 86400000)) {
      buckets.push(day.toISOString().slice(0, 10));
    }
  } else if (period === 'month') {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    for (let day = monthStart; day <= now; day = new Date(day.getTime() + 86400000)) {
      buckets.push(day.toISOString().slice(0, 10));
    }
  }

  if (period === 'all') {
    const query = firestore.collection('anime_ranking_totals')
      .orderBy('views', 'desc');
    const documents = await readAllPages(query);
    for (const document of documents) {
      const data = document.data();
      if (!data?.animeId || !data?.slug) continue;
      counts.set(data.animeId, Number(data.views || 0));
      metadata.set(data.animeId, { animeId: data.animeId, slug: data.slug });
      const updated = data.updatedAt?.toMillis?.() || data.updatedAt?.getTime?.() ||
        (typeof data.updatedAt === 'number' ? data.updatedAt : null);
      if (Number.isFinite(updated) && (!latestUpdatedAt || updated > latestUpdatedAt)) latestUpdatedAt = updated;
    }
  } else {
    const collectionName = period === 'today' ? 'anime_ranking_hourly' : 'anime_ranking_daily';
    for (const bucket of buckets) {
      const query = firestore.collectionGroup('anime')
        .where('bucket', '==', bucket)
        .orderBy('views', 'desc');
      const documents = await readAllPages(query);
      for (const document of documents) {
        const data = document.data();
        if (!data?.animeId || !data?.slug) continue;
        counts.set(data.animeId, (counts.get(data.animeId) || 0) + Number(data.views || 0));
        if (!metadata.has(data.animeId)) {
          metadata.set(data.animeId, { animeId: data.animeId, slug: data.slug });
        }
        const updated = data.updatedAt?.toMillis?.() || data.updatedAt?.getTime?.() ||
          (typeof data.updatedAt === 'number' ? data.updatedAt : null);
        if (Number.isFinite(updated) && (!latestUpdatedAt || updated > latestUpdatedAt)) latestUpdatedAt = updated;
      }
    }
  }

  const items = [...counts.entries()]
    .map(([animeId, views]) => ({ ...metadata.get(animeId), views }))
    .filter(item => Number.isFinite(item.views) && item.views > 0)
    .sort((left, right) =>
      right.views - left.views ||
      left.slug.localeCompare(right.slug)
    );
  return {
    items,
    lastUpdatedAt: latestUpdatedAt ? new Date(latestUpdatedAt).toISOString() : null,
    complete: !incomplete,
    readCount: reads,
    readCeiling: maxReads,
  };
}

export function createAnalyticsHandler({
  authorize = authorizeAdminRequest,
  getServices = getAdminServices,
  clock = () => new Date(),
  logger = console,
  fetchImpl = fetch,
} = {}) {
  return async function analyticsHandler(request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendJson(response, 405, { error: 'Method Not Allowed' });
    }
    const now = clock();
    const params = request.query || {};
    const mode = typeof params.mode === 'string' ? params.mode : 'summary';
    if (mode === 'rankings') {
      const period = typeof params.period === 'string' ? params.period : 'week';
      if (!RANKING_PERIODS.has(period)) {
        return sendJson(response, 400, { error: 'period must be today, week, month, or all.' });
      }
      const window = getUtcRankingWindow(period, now);
      try {
        const { firestore } = getServices();
        const configuredCeiling = Number.parseInt(process.env.ANIME_RANKING_MAX_READS || '', 10);
        const rankingReadCeiling = Number.isInteger(configuredCeiling) && configuredCeiling >= 50
          ? configuredCeiling
          : RANKING_READ_CEILING;
        const ranking = await readPreaggregatedRanking(firestore, period, now, {
          maxReads: rankingReadCeiling,
        });
        response.statusCode = 200;
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30');
        response.setHeader('X-Content-Type-Options', 'nosniff');
        return         response.end(JSON.stringify({
          period,
          timeZone: 'UTC',
          start: window.start.toISOString(),
          end: window.end.toISOString(),
          lastUpdatedAt: ranking.lastUpdatedAt,
          items: ranking.items,
          complete: ranking.complete,
          partial: !ranking.complete,
          readCount: ranking.readCount,
          readCeiling: ranking.readCeiling,
          source: period === 'all'
            ? 'Animoro consented detail-page analytics; all-time totals cover the post-ranking-aggregation period'
            : 'Animoro consented detail-page analytics',
        }));
      } catch (error) {
        logger.error('Anime ranking query failed.', error);
        if (process.env.VERCEL_ENV === 'preview') {
          try {
            const productionUrl = new URL('/api/ranking', 'https://www.animoro.in');
            productionUrl.searchParams.set('period', period);
            const upstream = await fetchImpl(productionUrl, {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.timeout(8000),
            });
            if (upstream.ok) {
              const payload = await upstream.json();
              if (payload && Array.isArray(payload.items) && typeof payload.period === 'string') {
                response.statusCode = 200;
                response.setHeader('Content-Type', 'application/json; charset=utf-8');
                response.setHeader('Cache-Control', 'public, max-age=15, s-maxage=30');
                response.setHeader('X-Content-Type-Options', 'nosniff');
                response.setHeader('X-Ranking-Source', 'production-preview-fallback');
                return response.end(JSON.stringify({
                  ...payload,
                  previewFallback: true,
                  complete: payload.partial === true ? false : payload.complete !== false,
                  partial: payload.partial === true,
                }));
              }
            }
          } catch (fallbackError) {
            logger.warn?.('Preview ranking fallback failed.', fallbackError?.message || fallbackError);
          }
        }
        return sendJson(response, 503, { error: 'Rankings are temporarily unavailable.' });
      }
    }

    const authorization = await authorize(request);
    if (!authorization.authorized) {
      return sendJson(response, authorization.status, { error: authorization.message });
    }
    if (mode === 'performance') {
      const reportDate = typeof params.date === 'string'
        ? params.date
        : new Date(parseDate(getDateInTimeZone(now)).getTime() - DAY_MS).toISOString().slice(0, 10);
      if (!parseDate(reportDate)) {
        return sendJson(response, 400, { error: 'Provide a valid reporting date.' });
      }
      if (reportDate >= getDateInTimeZone(now)) {
        return sendJson(response, 400, { error: 'Only complete previous days are available.' });
      }
      const reportStart = parseDate(reportDate).getTime();
      const latestDate = parseDate(getDateInTimeZone(now)).getTime();
      if (latestDate - reportStart >= PERFORMANCE_RETENTION_DAYS * DAY_MS) {
        return sendJson(response, 400, { error: 'The selected date is outside the analytics retention window.' });
      }
      try {
        return sendJson(response, 200, await loadPerformance(authorization.services.firestore, reportDate));
      } catch (error) {
        logger.error('Analytics performance query failed.', {
          reportDate,
          code: error?.code || 'unknown',
          message: error?.message || String(error),
        });
        if (isMissingFirestoreIndexError(error)) {
          return sendJson(response, 503, {
            code: 'FIRESTORE_INDEX_REQUIRED',
            error: 'Firestore is missing a required composite index for analytics. Deploy the reviewed firestore.indexes.json configuration, then retry.',
          });
        }
        const detail = process.env.NODE_ENV === 'production' ? undefined : error?.message;
        return sendJson(response, 503, {
          error: 'Analytics data is temporarily unavailable.',
          ...(detail ? { detail } : {}),
        });
      }
    }
    const range = getDateParams(params, now);
    if (range.error) return sendJson(response, 400, { error: range.error });
    try {
      if (mode === 'summary') {
        return sendJson(response, 200, await loadSummary(authorization.services.firestore, range, now));
      }
      if (mode === 'events') {
        const result = await readEventPage(authorization.services.firestore, range, params);
        return sendJson(response, result.error ? 400 : 200, result);
      }
      if (mode === 'visitor') {
        if (!isValidAnalyticsId(params.visitorId)) {
          return sendJson(response, 400, { error: 'A valid anonymous visitor ID is required.' });
        }
        const result = await readEventPage(authorization.services.firestore, range, params, params.visitorId);
        return sendJson(response, result.error ? 400 : 200, result);
      }
      return sendJson(response, 400, { error: 'Unsupported analytics request mode.' });
    } catch (error) {
      logger.error('Analytics dashboard query failed.', error);
      if (isMissingFirestoreIndexError(error)) {
        return sendJson(response, 503, {
          code: 'FIRESTORE_INDEX_REQUIRED',
          error: 'Firestore is missing a required composite index for analytics. Deploy the reviewed firestore.indexes.json configuration, then retry.',
        });
      }
      return sendJson(response, 503, { error: 'Analytics data is temporarily unavailable.' });
    }
  };
}

const analyticsHandler = createAnalyticsHandler();
const seoCopilotHandler = createSeoCopilotHandler();
const newsAutomationHandler = createNewsAutomationHandler();
const liveDiscoveryHandler = createLiveDiscoveryHandler();
const livePublicApiHandler = createLivePublicApiHandler();
const liveEventPageHandler = createLiveEventPageHandler();
const liveDiscoveryStatusHandler = createLiveDiscoveryStatusHandler();
const scheduledAutomationHandler = createScheduledAutomationHandler({
  runNews: runNewsAutomation,
  runLive: runLiveDiscovery,
});
const adminStatusHandler = createAdminStatusHandler();
const livePublicationHandler = createLivePublicationHandler();
const liveSourceManagementHandler = createLiveSourceManagementHandler();
const liveReviewHandler = createLiveReviewHandler();
const mangaDexHandler = createMangaDexHandler();

export default function handler(request, response) {
  if (request.query?.service === 'live-event-page') {
    return liveEventPageHandler(request, response);
  }
  if (request.query?.service === 'mangadex') {
    return mangaDexHandler(request, response);
  }
  if (request.query?.service === 'seo-copilot') {
    return seoCopilotHandler(request, response);
  }
  if (request.query?.service === 'news-automation') {
    return newsAutomationHandler(request, response);
  }
  if (request.query?.service === 'live-discovery') {
    return liveDiscoveryHandler(request, response);
  }
  if (request.query?.service === 'scheduled-automation') {
    return scheduledAutomationHandler(request, response);
  }
  if (request.query?.operation === 'live-public') {
    return livePublicApiHandler(request, response);
  }
  if (request.query?.operation === 'live-discovery-status') {
    return liveDiscoveryStatusHandler(request, response);
  }
  if (request.query?.operation === 'admin-status') {
    return adminStatusHandler(request, response);
  }
  if (request.query?.operation === 'live-publication') {
    return livePublicationHandler(request, response);
  }
  if (request.query?.operation === 'live-source-management') {
    return liveSourceManagementHandler(request, response);
  }
  if (request.query?.operation === 'live-review') {
    return liveReviewHandler(request, response);
  }
  if (process.env.CRON_SECRET &&
      request.headers?.authorization === `Bearer ${process.env.CRON_SECRET}`) {
    return scheduledAutomationHandler(request, response);
  }
  return analyticsHandler(request, response);
}
