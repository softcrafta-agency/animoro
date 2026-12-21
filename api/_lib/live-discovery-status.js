import { getAdminServices } from './firebase-admin.js';
import { isServerDocumentAdmin, isServerSuperAdmin } from './admin-status.js';
import { LIVE_DISCOVERY_SOURCES } from './live-discovery.js';

function sendJson(response, statusCode, payload) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.statusCode = statusCode;
  return response.end(JSON.stringify(payload));
}

export function safeMessage(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b(Bearer|Basic)\s+\S+/gi, '$1 [redacted]')
    .replace(/\b(https?:\/\/)[^\s/@]+@/gi, '$1[redacted]@')
    .replace(
      /([?&#](?:access[_-]?token|refresh[_-]?token|id[_-]?token|token|api[_-]?key|key|client[_-]?secret|secret|signature|authorization|credential|password|passwd|auth|assertion|jwt|code)=)[^&#\s]*/gi,
      '$1[redacted]',
    )
    .replace(
      /\b((?:access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|client[_-]?secret|private[_-]?key|secret|signature|authorization|credential|password|passwd|assertion|jwt)\s*[:=]\s*["']?)[^"'&\s,}]+/gi,
      '$1[redacted]',
    )
    .slice(0, 300);
}

function toIso(value) {
  const date = value?.toDate?.() || (value instanceof Date ? value : null);
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function summarizeSource(source, runSource, lastAttemptAt) {
  const isChecked = ['success', 'unchanged', 'error'].includes(runSource?.status);
  const checkedAt = isChecked
    ? toIso(runSource.checkedAt) || lastAttemptAt
    : null;
  const rejectionReasons = Array.isArray(runSource?.rejectionReasons)
    ? runSource.rejectionReasons.slice(0, 20).map(item => ({
      recordType: item?.recordType === 'event' ? 'event' : 'announcement',
      reasons: Array.isArray(item?.errors) ? item.errors.slice(0, 5).map(safeMessage) : [],
    }))
    : [];
  return {
    id: source.id,
    name: source.name,
    status: runSource?.status || 'not_checked',
    checkedAt,
    discovered: count(runSource?.discovered),
    valid: count(runSource?.valid),
    rejected: count(runSource?.rejected),
    eventsDiscovered: count(runSource?.eventsDiscovered),
    announcementsDiscovered: count(runSource?.announcementsDiscovered),
    eventsRejected: count(runSource?.eventsRejected),
    announcementsRejected: count(runSource?.announcementsRejected),
    rejectionReasons,
    error: runSource?.error ? safeMessage(runSource.error) : null,
  };
}

export function createLiveDiscoveryStatusHandler({ getServices = getAdminServices } = {}) {
  return async function liveDiscoveryStatusHandler(request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendJson(response, 405, { error: 'Method Not Allowed' });
    }

    const tokenMatch = /^Bearer\s+(.+)$/i.exec(request.headers?.authorization || '');
    if (!tokenMatch) return sendJson(response, 401, { error: 'Authentication required.' });

    let services;
    try {
      services = getServices();
    } catch {
      return sendJson(response, 500, { error: 'Admin authentication is not configured on the server.' });
    }

    let decodedToken;
    try {
      decodedToken = await services.auth.verifyIdToken(tokenMatch[1], true);
    } catch {
      return sendJson(response, 401, { error: 'Authentication required.' });
    }

    let authorized = isServerSuperAdmin(decodedToken);
    if (!authorized) {
      try {
        authorized = await isServerDocumentAdmin(services.firestore, decodedToken.uid);
      } catch {
        return sendJson(response, 500, { error: 'Could not verify admin authorization.' });
      }
    }
    if (!authorized) return sendJson(response, 403, { error: 'Admin access required.' });

    try {
      const snapshot = await services.firestore.collection('live_discovery_state').doc('latest').get();
      const latest = snapshot.exists ? snapshot.data() || {} : {};
      const lastAttemptAt = toIso(latest.lastAttemptAt || latest.startedAt);
      const sourceRuns = new Map((Array.isArray(latest.sources) ? latest.sources : [])
        .filter(item => typeof item?.sourceId === 'string')
        .map(item => [item.sourceId, item]));
      return sendJson(response, 200, {
        status: latest.status || 'never-run',
        lastAttemptAt,
        lastSuccessfulAt: toIso(latest.lastSuccessfulAt),
        sourcesChecked: count(latest.sourcesChecked),
        sourcesPending: count(latest.sourcesPending),
        sourcesFailed: count(latest.sourcesFailed),
        eventsDiscovered: count(latest.eventsDiscovered),
        eventsRejected: count(latest.eventsRejected),
        eventsSaved: count(latest.eventsSaved),
        eventsPublished: count(latest.eventsPublished),
        announcementsDiscovered: count(latest.announcementsDiscovered),
        announcementsRejected: count(latest.announcementsRejected),
        announcementsSaved: count(latest.announcementsSaved),
        announcementsPublished: count(latest.announcementsPublished),
        error: latest.error ? safeMessage(latest.error) : null,
        sources: LIVE_DISCOVERY_SOURCES
          .filter(source => source.enabled !== false)
          .map(source => summarizeSource(source, sourceRuns.get(source.id), lastAttemptAt)),
      });
    } catch {
      return sendJson(response, 503, { error: 'Live discovery status is temporarily unavailable.' });
    }
  };
}
