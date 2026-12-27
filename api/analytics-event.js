import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { normalizeAnimeSlug } from '../js/anime-url.js';
import { getTenraiRequestUrl, isValidTenraiPayload } from './_lib/tenrai.js';
import { getAdminServices } from './_lib/firebase-admin.js';
import {
  classifyTrafficSource,
  getClientCategories,
  getRateLimitDocumentId,
  getTrustedClientIp,
  isAllowedPublicPath,
  isKnownBot,
  isValidAnalyticsId,
  sanitizeCampaignValue,
  sanitizeLabel,
  sanitizeReferrer,
  toUtcDay,
} from './_lib/analytics.js';

const MAX_BODY_BYTES = 4096;
const SESSION_EVENT_INTERVAL_MS = 750;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 600;
const RATE_LIMIT_RETENTION_MS = 30 * 60 * 1000;
const EVENT_RETENTION_DAYS = 90;
const SESSION_RETENTION_DAYS = 1;
const VISITOR_RETENTION_DAYS = 180;
const DAILY_VISITOR_RETENTION_DAYS = 90;
const CONSENT_PROOF_TTL_MS = 30 * 60 * 1000;
const CONSENT_PROOF_COOKIE = 'animoro_analytics_consent_proof';
const SESSION_RATE_LIMIT = 60;
const VISITOR_RATE_LIMIT = 600;
const CANONICAL_REPLAY_WINDOW_MS = 30 * 1000;

function sendJson(response, statusCode, payload) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.statusCode = statusCode;
  return response.end(JSON.stringify(payload));
}

function readBody(request) {
  if (typeof request.body === 'string') {
    if (Buffer.byteLength(request.body, 'utf8') > MAX_BODY_BYTES) return null;
    return JSON.parse(request.body);
  }
  if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) return null;
  if (Buffer.byteLength(JSON.stringify(request.body), 'utf8') > MAX_BODY_BYTES) return null;
  return request.body;
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function getConsentSecret(secret) {
  return typeof secret === 'string' && Buffer.byteLength(secret, 'utf8') >= 32
    ? secret
    : '';
}

function createConsentProof(visitorId, sessionId, secret, now) {
  const payload = Buffer.from(JSON.stringify({
    v: visitorId,
    s: sessionId,
    e: now.getTime() + CONSENT_PROOF_TTL_MS,
  })).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function readConsentProof(request) {
  const cookieHeader = request.headers?.cookie;
  if (typeof cookieHeader !== 'string') return '';
  const match = cookieHeader.split(';').map(value => value.trim()).find(value =>
    value.startsWith(`${CONSENT_PROOF_COOKIE}=`)
  );
  return match ? match.slice(CONSENT_PROOF_COOKIE.length + 1) : '';
}

function verifyConsentProof(request, visitorId, sessionId, secret, now) {
  const secretValue = getConsentSecret(secret);
  if (!secretValue) return false;
  const proof = readConsentProof(request);
  const parts = typeof proof === 'string' ? proof.split('.') : [];
  if (parts.length !== 2) return false;
  const expected = createHmac('sha256', secretValue).update(parts[0]).digest('base64url');
  if (!safeEqual(parts[1], expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    return payload.v === visitorId &&
      payload.s === sessionId &&
      Number.isInteger(payload.e) &&
      payload.e >= now.getTime();
  } catch {
    return false;
  }
}

function consentCookie(proof, now) {
  return `${CONSENT_PROOF_COOKIE}=${proof}; Path=/; Max-Age=${Math.floor(CONSENT_PROOF_TTL_MS / 1000)}; SameSite=Lax; Secure; HttpOnly`;
}

function revokeConsentCookie() {
  return `${CONSENT_PROOF_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; Secure; HttpOnly`;
}

function hasSameOriginBrowserHeaders(request) {
  const origin = typeof request.headers?.origin === 'string' ? request.headers.origin : '';
  const referer = typeof request.headers?.referer === 'string' ? request.headers.referer : '';
  const secFetchSite = typeof request.headers?.['sec-fetch-site'] === 'string'
    ? request.headers['sec-fetch-site']
    : '';
  if (secFetchSite) return secFetchSite === 'same-origin';
  if (origin) {
    try {
      return new URL(origin).hostname === 'www.animoro.in' || new URL(origin).hostname === 'animoro.in';
    } catch {
      return false;
    }
  }
  if (referer) {
    try {
      return new URL(referer).hostname === 'www.animoro.in' || new URL(referer).hostname === 'animoro.in';
    } catch {
      return false;
    }
  }
  return false;
}

function hasOnlyFields(body, fields) {
  return Object.keys(body).every(field => fields.has(field));
}

function isValidPageViewPayload(body) {
  const fields = new Set([
    'eventType',
    'eventId',
    'visitorId',
    'sessionId',
    'pagePath',
    'pageTitle',
    'articleSlug',
    'utmSource',
    'utmMedium',
    'utmCampaign',
  ]);
  if (!hasOnlyFields(body, fields) ||
      !isValidAnalyticsId(body.eventId) ||
      typeof body.pagePath !== 'string' ||
      typeof body.pageTitle !== 'string' ||
      body.pageTitle.length > 200) {
    return false;
  }
  if (body.articleSlug !== undefined &&
      (typeof body.articleSlug !== 'string' || body.articleSlug.length > 200)) {
    return false;
  }
  return ['utmSource', 'utmMedium', 'utmCampaign'].every(field =>
    body[field] === undefined ||
    (typeof body[field] === 'string' && body[field].length <= 100)
  );
}

function isValidEngagementPayload(body) {
  const fields = new Set([
    'eventType',
    'pageViewEventId',
    'visitorId',
    'sessionId',
    'engagementSeconds',
  ]);
  return hasOnlyFields(body, fields) &&
    isValidAnalyticsId(body.pageViewEventId) &&
    typeof body.engagementSeconds === 'number' &&
    Number.isInteger(body.engagementSeconds) &&
    body.engagementSeconds >= 1 &&
    body.engagementSeconds <= 3600;
}

function isValidConsentPayload(body) {
  return hasOnlyFields(body, new Set(['eventType', 'visitorId', 'sessionId'])) &&
    ['consent_grant', 'consent_revoke'].includes(body.eventType);
}

function isValidInteractionPayload(body) {
  const fields = new Set(['eventType', 'eventId', 'visitorId', 'sessionId', 'pagePath', 'pageTitle', 'eventLabel']);
  return hasOnlyFields(body, fields) &&
    isValidAnalyticsId(body.eventId) &&
    typeof body.pagePath === 'string' &&
    typeof body.pageTitle === 'string' && body.pageTitle.length <= 200 &&
    typeof body.eventLabel === 'string' && body.eventLabel.length <= 200;
}

async function consumeRequestQuota(firestore, request, now, secret, maxRequests) {
  const clientIp = getTrustedClientIp(request);
  if (!clientIp) return { status: 'unavailable' };
  const windowStart = Math.floor(now.getTime() / RATE_LIMIT_WINDOW_MS);
  const documentId = getRateLimitDocumentId(clientIp, windowStart, secret);
  if (!documentId) return { status: 'unavailable' };

  const quotaRef = firestore.collection('analytics_rate_limits').doc(documentId);
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(quotaRef);
    const currentCount = snapshot.exists ? Number(snapshot.data()?.requestCount || 0) : 0;
    if (currentCount >= maxRequests) return { status: 'limited' };
    transaction.set(quotaRef, {
      requestCount: currentCount + 1,
      windowStart: Timestamp.fromDate(new Date(windowStart * RATE_LIMIT_WINDOW_MS)),
      expireAt: Timestamp.fromDate(new Date(now.getTime() + RATE_LIMIT_RETENTION_MS)),
    }, { merge: true });
    return { status: 'accepted' };
  });
}

function hashedLimitId(kind, value, secret) {
  return createHmac('sha256', secret).update(`${kind}:${value}`).digest('hex');
}

async function consumeAbuseQuotas(firestore, visitorId, sessionId, now, secret) {
  const sessionRef = firestore.collection('analytics_session_limits')
    .doc(hashedLimitId('session', sessionId, secret));
  const visitorRef = firestore.collection('analytics_visitor_limits')
    .doc(hashedLimitId('visitor', visitorId, secret));
  return firestore.runTransaction(async transaction => {
    const [sessionSnapshot, visitorSnapshot] = await Promise.all([
      transaction.get(sessionRef),
      transaction.get(visitorRef),
    ]);
    const sessionCount = sessionSnapshot.exists ? Number(sessionSnapshot.data()?.count || 0) : 0;
    const visitorCount = visitorSnapshot.exists ? Number(visitorSnapshot.data()?.count || 0) : 0;
    if (sessionCount >= SESSION_RATE_LIMIT || visitorCount >= VISITOR_RATE_LIMIT) {
      return { status: 'limited' };
    }
    const expires = Timestamp.fromDate(new Date(now.getTime() + RATE_LIMIT_RETENTION_MS));
    transaction.set(sessionRef, { count: sessionCount + 1, expireAt: expires }, { merge: true });
    transaction.set(visitorRef, { count: visitorCount + 1, expireAt: expires }, { merge: true });
    return { status: 'accepted' };
  });
}

async function consumeCanonicalReplayReceipt(firestore, visitorId, pagePath, now, secret) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) return { status: 'unavailable' };
  const receiptId = createHmac('sha256', secret)
    .update(`${visitorId}:${pagePath}`)
    .digest('hex');
  const receiptRef = firestore.collection('analytics_view_receipts').doc(receiptId);
  return firestore.runTransaction(async transaction => {
    const snapshot = await transaction.get(receiptRef);
    const lastSeen = snapshot.exists ? Number(snapshot.data()?.lastSeenAtMillis || 0) : 0;
    if (lastSeen && now.getTime() - lastSeen < CANONICAL_REPLAY_WINDOW_MS) {
      return { status: 'replay' };
    }
    transaction.set(receiptRef, {
      lastSeenAtMillis: now.getTime(),
      expireAt: Timestamp.fromDate(new Date(now.getTime() + 24 * 60 * 60 * 1000)),
    }, { merge: true });
    return { status: 'accepted' };
  });
}

async function quarantineSuspiciousTraffic(firestore, request, reason, now, secret) {
  const ip = getTrustedClientIp(request);
  const hash = createHmac('sha256', secret)
    .update(`${reason}:${ip || 'unknown'}`)
    .digest('hex');
  const ref = firestore.collection('analytics_quarantine').doc(hash);
  await firestore.runTransaction(async transaction => {
    transaction.set(ref, {
      reason,
      count: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
      expireAt: Timestamp.fromDate(new Date(now.getTime() + 30 * 86400000)),
    }, { merge: true });
  });
}

function parsePublicPage(body) {
  const pagePath = body.pagePath;
  if (!isAllowedPublicPath(pagePath)) return null;
  const match = /^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)$/i.exec(pagePath);
  const title = sanitizeLabel(body.pageTitle, 200);
  if (match) {
    const requestedSlug = match[1].toLowerCase();
    if (body.articleSlug && body.articleSlug !== requestedSlug) return null;
    return { pagePath: `/blog/${requestedSlug}`, pageTitle: title, articleSlug: requestedSlug };
  }
  if (body.articleSlug || body.articleId) return null;
  const animeMatch = /^\/anime\/([a-z0-9]+(?:-[a-z0-9]+)*(?:--[1-9]\d*)?)$/i.exec(pagePath);
  if (animeMatch) {
    const slug = animeMatch[1].toLowerCase();
    const malMatch = /--([1-9]\d*)$/.exec(slug);
    return {
      pagePath,
      pageTitle: title,
      articleSlug: '',
      animeSlug: slug,
      animeId: malMatch ? `mal:${malMatch[1]}` : `slug:${slug}`,
      animeTitle: '',
    };
  }
  return { pagePath, pageTitle: title, articleSlug: '' };
}

function summarizeEventFields(body, request, page, article, now) {
  const userAgent = typeof request.headers?.['user-agent'] === 'string'
    ? request.headers['user-agent'].slice(0, 1000)
    : '';
  const referrer = sanitizeReferrer(request.headers?.referer || request.headers?.referrer || '');
  const utm = {
    source: sanitizeCampaignValue(body.utmSource),
    medium: sanitizeCampaignValue(body.utmMedium),
    campaign: sanitizeCampaignValue(body.utmCampaign),
  };
  const categories = getClientCategories(userAgent);
  return {
    eventType: 'page_view',
    visitorId: body.visitorId,
    sessionId: body.sessionId,
    isBot: false,
    excludedFromRankings: false,
    ...(article ? {
      articleId: article.id,
      articleSlug: article.slug,
      articleTitle: article.title,
      canonicalUrl: `https://www.animoro.in${page.pagePath}`,
    } : {}),
    ...(page.animeId ? {
      animeId: page.animeId,
      animeSlug: page.animeSlug,
      animeTitle: page.animeTitle,
      canonicalUrl: `https://www.animoro.in${page.pagePath}`,
    } : {}),
    pagePath: page.pagePath,
    pageTitle: page.pageTitle || page.pagePath,
    ...categories,
    country: null,
    city: null,
    referrer,
    trafficSource: classifyTrafficSource(referrer, utm),
    ...(utm.source ? { utmSource: utm.source } : {}),
    ...(utm.medium ? { utmMedium: utm.medium } : {}),
    ...(utm.campaign ? { utmCampaign: utm.campaign } : {}),
    timestamp: FieldValue.serverTimestamp(),
    receivedAt: FieldValue.serverTimestamp(),
    expireAt: Timestamp.fromDate(new Date(now.getTime() + EVENT_RETENTION_DAYS * 86400000)),
    engagementSeconds: 0,
  };
}

async function findPublishedArticle(firestore, slug) {
  if (!slug) return null;
  const snapshot = await firestore.collection('posts')
    .where('status', '==', 'published')
    .where('slug', '==', slug)
    .limit(1)
    .get();
  const document = snapshot.docs.find(item =>
    item.data()?.status === 'published' && item.data()?.slug === slug
  );
  return document ? { id: document.id, slug, title: sanitizeLabel(document.data().title, 200) } : null;
}

async function resolveAnimeIdentity(firestore, page, fetchImpl = fetch) {
  if (!page?.animeId) return { valid: true, ...page };
  if (page.animeId.startsWith('mal:')) {
    const malId = page.animeId.slice(4);
    try {
      const manualSnapshot = await firestore.collection('anime')
        .where('visibility', '==', 'published')
        .get();
      const manuals = manualSnapshot.docs.filter(item => {
        const record = item.data();
        return record?.visibility === 'published' &&
          record.deleted !== true && record.isDeleted !== true &&
          record.isPrivate !== true && record.private !== true &&
          Number(record.malId) === Number(malId) &&
          normalizeAnimeSlug(record.slug) === normalizeAnimeSlug(page.animeSlug);
      });
      if (manuals.length === 1) return { valid: true, ...page };
      if (manuals.length > 1) return { valid: false };
    } catch {}
    try {
      const response = await fetchImpl(getTenraiRequestUrl({ resource: 'detail', id: malId }), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return { valid: false };
      const payload = await response.json();
      if (!isValidTenraiPayload(payload, 'detail')) return { valid: false };
      const record = payload.data;
      if (Number(record.mal_id) !== Number(malId)) return { valid: false };
      const expectedBase = normalizeAnimeSlug(record.title_english || record.title || '');
      if (!expectedBase) return { valid: false };
      if (normalizeAnimeSlug(page.animeSlug) !== expectedBase) return { valid: false };
      return { valid: true, ...page };
    } catch {
      return { valid: false };
    }
  }
  if (!/^slug:[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(page.animeId)) {
    return { valid: false };
  }
  try {
    const snapshot = await firestore.collection('anime')
      .where('visibility', '==', 'published')
      .get();
    const matches = snapshot.docs.filter(item => {
      const record = item.data();
      return record?.visibility === 'published' &&
        record.deleted !== true && record.isDeleted !== true &&
        record.isPrivate !== true && record.private !== true &&
        normalizeAnimeSlug(record.slug) === page.animeSlug;
    });
    if (matches.length > 1) return { valid: false };
    if (matches.length === 1) {
      const malId = Number(matches[0].data()?.malId);
      return {
        valid: true,
        ...page,
        animeId: Number.isInteger(malId) && malId > 0 ? `mal:${malId}` : `slug:${page.animeSlug}`,
      };
    }
  } catch {
    return { valid: false };
  }

  try {
    const url = getTenraiRequestUrl({ resource: 'anime', q: page.animeSlug, page: 1, limit: 50 });
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { valid: false };
    const payload = await response.json();
    if (!isValidTenraiPayload(payload, 'anime')) return { valid: false };
    const matches = payload.data.filter(record =>
      normalizeAnimeSlug(record.title_english || record.title || '') === page.animeSlug &&
      Number.isInteger(Number(record.mal_id)) && Number(record.mal_id) > 0
    );
    const byId = new Map(matches.map(record => [Number(record.mal_id), record]));
    if (byId.size !== 1) return { valid: false };
    const [malId, record] = byId.entries().next().value;
    return {
      valid: true,
      ...page,
      animeId: `mal:${malId}`,
      animeTitle: sanitizeLabel(record.title_english || record.title, 200),
    };
  } catch {
    return { valid: false };
  }
}

function rankingDocumentId(animeId) {
  return animeId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 150);
}

async function savePageView(firestore, body, request, page, article, now) {
  const eventRef = firestore.collection('analytics_events').doc(body.eventId);
  const visitorRef = firestore.collection('analytics_visitors').doc(body.visitorId);
  const sessionRef = firestore.collection('analytics_sessions').doc(body.sessionId);
  const dayRef = firestore.collection('analytics_daily_summaries').doc(toUtcDay(now));
  const dailyVisitorRef = dayRef.collection('visitors').doc(body.visitorId);
  const event = summarizeEventFields(body, request, page, article, now);
  const rankingDocumentIdValue = page.animeId ? rankingDocumentId(page.animeId) : '';
  const utcDay = toUtcDay(now);
  const utcHour = now.toISOString().slice(0, 13);
  const dailyRankingRef = rankingDocumentIdValue
    ? firestore.collection('anime_ranking_daily').doc(utcDay).collection('anime').doc(rankingDocumentIdValue)
    : null;
  const hourlyRankingRef = rankingDocumentIdValue
    ? firestore.collection('anime_ranking_hourly').doc(utcHour).collection('anime').doc(rankingDocumentIdValue)
    : null;
  const totalRankingRef = rankingDocumentIdValue
    ? firestore.collection('anime_ranking_totals').doc(rankingDocumentIdValue)
    : null;
  const dayCounters = {
    pageViews: FieldValue.increment(1),
    deviceCounts: { [event.deviceCategory]: FieldValue.increment(1) },
    browserCounts: { [event.browser]: FieldValue.increment(1) },
    operatingSystemCounts: { [event.operatingSystem]: FieldValue.increment(1) },
    trafficSourceCounts: { [event.trafficSource]: FieldValue.increment(1) },
    ...(article ? { topArticles: { [article.id]: FieldValue.increment(1) } } : {}),
  };
  const transactionResult = await firestore.runTransaction(async transaction => {
    const reads = [
      transaction.get(eventRef),
      transaction.get(visitorRef),
      transaction.get(sessionRef),
      transaction.get(dailyVisitorRef),
    ];
    if (dailyRankingRef) reads.push(transaction.get(dailyRankingRef));
    if (hourlyRankingRef) reads.push(transaction.get(hourlyRankingRef));
    if (totalRankingRef) reads.push(transaction.get(totalRankingRef));
    const snapshots = await Promise.all(reads);
    const [existingEvent, visitorSnapshot, sessionSnapshot, dailyVisitorSnapshot] = snapshots;
    if (existingEvent.exists) return { status: 'duplicate' };
    const lastEventAt = sessionSnapshot.data()?.lastEventAtMillis || 0;
    if (now.getTime() - lastEventAt < SESSION_EVENT_INTERVAL_MS) return { status: 'throttled' };

    const serverTime = FieldValue.serverTimestamp();
    transaction.create(eventRef, event);
    transaction.set(visitorRef, {
      ...(visitorSnapshot.exists ? {} : { firstSeenAt: serverTime }),
      lastSeenAt: serverTime,
      expireAt: Timestamp.fromDate(new Date(now.getTime() + VISITOR_RETENTION_DAYS * 86400000)),
    }, { merge: true });
    transaction.set(sessionRef, {
      visitorId: body.visitorId,
      ...(sessionSnapshot.exists ? {} : { startedAt: serverTime }),
      lastActivityAt: serverTime,
      lastEventAtMillis: now.getTime(),
      lastPagePath: page.pagePath,
      expireAt: Timestamp.fromDate(new Date(now.getTime() + SESSION_RETENTION_DAYS * 86400000)),
    }, { merge: true });
    transaction.set(dayRef, {
      ...dayCounters,
      ...(dailyVisitorSnapshot.exists ? {} : { uniqueVisitors: FieldValue.increment(1) }),
    }, { merge: true });
    if (!dailyVisitorSnapshot.exists) {
      transaction.create(dailyVisitorRef, {
        createdAt: serverTime,
        expireAt: Timestamp.fromDate(new Date(now.getTime() + DAILY_VISITOR_RETENTION_DAYS * 86400000)),
      });
    }
    if (dailyRankingRef) {
      transaction.set(dailyRankingRef, {
        animeId: page.animeId,
        slug: page.animeSlug,
        bucket: utcDay,
        views: FieldValue.increment(1),
        updatedAt: serverTime,
        expireAt: Timestamp.fromDate(new Date(now.getTime() + 40 * 86400000)),
      }, { merge: true });
    }
    if (hourlyRankingRef) {
      transaction.set(hourlyRankingRef, {
        animeId: page.animeId,
        slug: page.animeSlug,
        bucket: utcHour,
        views: FieldValue.increment(1),
        updatedAt: serverTime,
        expireAt: Timestamp.fromDate(new Date(now.getTime() + 3 * 86400000)),
      }, { merge: true });
    }
    if (totalRankingRef) {
      transaction.set(totalRankingRef, {
        animeId: page.animeId,
        slug: page.animeSlug,
        views: FieldValue.increment(1),
        updatedAt: serverTime,
      }, { merge: true });
    }
    return { status: 'recorded' };
  });
  return transactionResult;
}

async function saveEngagement(firestore, body, now) {
  const seconds = Number(body.engagementSeconds);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600) return { status: 'invalid' };
  const eventRef = firestore.collection('analytics_events').doc(body.pageViewEventId);
  const eventSnapshot = await eventRef.get();
  if (!eventSnapshot.exists) return { status: 'missing' };
  const event = eventSnapshot.data();
  if (event.eventType !== 'page_view' ||
      event.visitorId !== body.visitorId ||
      event.sessionId !== body.sessionId ||
      event.engagementSeconds > 0) {
    return { status: 'duplicate' };
  }
  const dayRef = firestore.collection('analytics_daily_summaries')
    .doc(toUtcDay(event.timestamp?.toDate?.() || now));
  await firestore.runTransaction(async transaction => {
    const current = await transaction.get(eventRef);
    if (!current.exists || current.data().engagementSeconds > 0 ||
        current.data().visitorId !== body.visitorId ||
        current.data().sessionId !== body.sessionId) return;
    transaction.update(eventRef, { engagementSeconds: seconds });
    transaction.set(dayRef, {
      engagementTotalSeconds: FieldValue.increment(seconds),
      engagementEvents: FieldValue.increment(1),
    }, { merge: true });
  });
  return { status: 'recorded' };
}

async function saveInteraction(firestore, body, request, page, now) {
  const eventRef = firestore.collection('analytics_events').doc(body.eventId);
  const dayRef = firestore.collection('analytics_daily_summaries').doc(toUtcDay(now));
  return firestore.runTransaction(async transaction => {
    const existing = await transaction.get(eventRef);
    if (existing.exists) return { status: 'duplicate' };
    const categories = getClientCategories(String(request.headers?.['user-agent'] || ''));
    transaction.create(eventRef, {
      eventType: body.eventType,
      visitorId: body.visitorId,
      sessionId: body.sessionId,
      pagePath: page.pagePath,
      pageTitle: sanitizeLabel(body.pageTitle, 200),
      eventLabel: sanitizeLabel(body.eventLabel, 200),
      ...categories,
      timestamp: FieldValue.serverTimestamp(),
      receivedAt: FieldValue.serverTimestamp(),
      expireAt: Timestamp.fromDate(new Date(now.getTime() + EVENT_RETENTION_DAYS * 86400000)),
    });
    transaction.set(dayRef, {
      interactionCounts: { [body.eventType]: FieldValue.increment(1) },
    }, { merge: true });
    return { status: 'recorded' };
  });
}

export function createAnalyticsEventHandler({
  getServices = getAdminServices,
  clock = () => new Date(),
  logger = console,
  rateLimitSecret = process.env.ANALYTICS_RATE_LIMIT_SECRET,
  maxRequestsPerWindow = RATE_LIMIT_MAX_REQUESTS,
  fetchImpl = fetch,
} = {}) {
  return async function analyticsEventHandler(request, response) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendJson(response, 405, { error: 'Method Not Allowed' });
    }

    let body;
    try {
      body = readBody(request);
    } catch {
      return sendJson(response, 400, { error: 'Invalid JSON payload.' });
    }
    if (!body) return sendJson(response, 413, { error: 'Request payload is missing or too large.' });
    if (!isValidAnalyticsId(body.visitorId) || !isValidAnalyticsId(body.sessionId)) {
      return sendJson(response, 400, { error: 'Valid anonymous visitor and session IDs are required.' });
    }
    if (typeof rateLimitSecret !== 'string' || Buffer.byteLength(rateLimitSecret, 'utf8') < 32) {
      logger.error('Analytics rate limiting is not configured with a sufficiently long secret.');
      return sendJson(response, 503, { error: 'Analytics is temporarily unavailable.' });
    }
    const userAgent = request.headers?.['user-agent'] || '';
    if (typeof userAgent !== 'string' || !userAgent || isKnownBot(userAgent)) {
      try {
        const { firestore } = getServices();
        await quarantineSuspiciousTraffic(
          firestore,
          request,
          typeof userAgent !== 'string' || !userAgent ? 'missing_user_agent' : 'known_bot',
          clock(),
          rateLimitSecret
        );
      } catch (error) {
        logger.error('Bot quarantine could not be recorded.', error);
      }
      return sendJson(response, 202, { accepted: false, reason: 'bot_or_missing_user_agent' });
    }
    if (body.eventType === 'consent_grant' || body.eventType === 'consent_revoke') {
      if (!isValidConsentPayload(body)) {
        return sendJson(response, 400, { error: 'The consent payload is invalid.' });
      }
      const now = clock();
      if (body.eventType === 'consent_revoke') {
        response.setHeader('Set-Cookie', revokeConsentCookie());
        return sendJson(response, 202, { accepted: true, reason: 'consent_revoked' });
      }
      if (process.env.NODE_ENV === 'production' && !hasSameOriginBrowserHeaders(request)) {
        return sendJson(response, 403, { accepted: false, reason: 'same_origin_consent_required' });
      }
      const proof = createConsentProof(body.visitorId, body.sessionId, rateLimitSecret, now);
      response.setHeader('Set-Cookie', consentCookie(proof, now));
      return sendJson(response, 202, { accepted: true, reason: 'consent_granted' });
    }
    if (body.eventType === 'page_view' && !isValidPageViewPayload(body)) {
      return sendJson(response, 400, { error: 'The page-view event payload is invalid.' });
    }
    if (body.eventType === 'engagement' && !isValidEngagementPayload(body)) {
      return sendJson(response, 400, { error: 'The engagement event payload is invalid.' });
    }
    const interaction = ['anime_search', 'anime_featured_click', 'anime_related_article_click'].includes(body.eventType);
    if (interaction && !isValidInteractionPayload(body)) {
      return sendJson(response, 400, { error: 'The interaction event payload is invalid.' });
    }
    if (!['page_view', 'engagement', 'anime_search', 'anime_featured_click', 'anime_related_article_click'].includes(body.eventType)) {
      return sendJson(response, 400, { error: 'Unsupported event type.' });
    }
    const page = body.eventType === 'page_view' || interaction ? parsePublicPage(body) : null;
    if ((body.eventType === 'page_view' || interaction) && !page) {
      return sendJson(response, 400, { error: 'The public page path is invalid.' });
    }
    const now = clock();
    if (!verifyConsentProof(request, body.visitorId, body.sessionId, rateLimitSecret, now)) {
      return sendJson(response, 403, { accepted: false, reason: 'valid_consent_proof_required' });
    }
    try {
      const { firestore } = getServices();
      const quota = await consumeRequestQuota(
        firestore,
        request,
        now,
        rateLimitSecret,
        maxRequestsPerWindow
      );
      if (quota.status === 'unavailable') {
        logger.error('Analytics rate limiting could not identify the Vercel-provided client address.');
        return sendJson(response, 503, { error: 'Analytics is temporarily unavailable.' });
      }
      if (quota.status === 'limited') {
        return sendJson(response, 429, { error: 'Too many analytics requests. Try again later.' });
      }
      const abuseQuota = await consumeAbuseQuotas(
        firestore,
        body.visitorId,
        body.sessionId,
        now,
        rateLimitSecret
      );
      if (abuseQuota.status === 'limited') {
        return sendJson(response, 429, { error: 'Too many analytics requests. Try again later.' });
      }

      if (body.eventType === 'engagement') {
        const result = await saveEngagement(firestore, body, now);
        return sendJson(response, result.status === 'invalid' ? 400 : 202, {
          accepted: result.status === 'recorded',
          reason: result.status,
        });
      }
      if (interaction) {
        const result = await saveInteraction(firestore, body, request, page, now);
        return sendJson(response, 202, { accepted: result.status === 'recorded', reason: result.status });
      }
      const article = await findPublishedArticle(firestore, page.articleSlug);
      if (page.articleSlug && !article) {
        return sendJson(response, 202, { accepted: false, reason: 'article_not_public' });
      }
      if (page.animeId) {
        const identity = await resolveAnimeIdentity(firestore, page, fetchImpl);
        if (!identity.valid) {
          return sendJson(response, 202, { accepted: false, reason: 'anime_not_public_or_ambiguous' });
        }
        Object.assign(page, identity);
        const replay = await consumeCanonicalReplayReceipt(
          firestore,
          body.visitorId,
          page.pagePath,
          now,
          rateLimitSecret
        );
        if (replay.status === 'replay') {
          return sendJson(response, 202, { accepted: false, reason: 'canonical_replay' });
        }
      }
      const result = await savePageView(firestore, body, request, page, article, now);
      return sendJson(response, 202, {
        accepted: result.status === 'recorded',
        reason: result.status,
      });
    } catch (error) {
      logger.error('Analytics event could not be recorded.', error);
      return sendJson(response, 503, { error: 'Analytics is temporarily unavailable.' });
    }
  };
}

export default createAnalyticsEventHandler();
