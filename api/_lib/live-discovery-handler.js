import { getAdminServices } from './firebase-admin.js';
import { runLiveDiscovery } from './live-discovery.js';

function sendJson(response, statusCode, payload) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.statusCode = statusCode;
  return response.end(JSON.stringify(payload));
}

function isCronRequest(request) {
  return Boolean(process.env.CRON_SECRET &&
    request.headers?.authorization === `Bearer ${process.env.CRON_SECRET}`);
}

function hasJobFailures(result) {
  return result?.status === 'failed' ||
    result?.status === 'partial' ||
    Boolean(result?.error) ||
    (Array.isArray(result?.errors) && result.errors.length > 0);
}

export function createLiveDiscoveryHandler({ run = runLiveDiscovery, getServices = getAdminServices } = {}) {
  return async function liveDiscoveryHandler(request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendJson(response, 405, { error: 'Method Not Allowed' });
    }
    if (!isCronRequest(request)) return sendJson(response, 401, { error: 'Cron authentication required.' });
    let services;
    try {
      services = getServices();
    } catch (error) {
      return sendJson(response, 500, { error: 'Live discovery Firebase configuration is unavailable.' });
    }
    try {
      const result = await run({ firestore: services.firestore, jobId: `live-cron-${Date.now()}` });
      if (hasJobFailures(result)) {
        return sendJson(response, 503, { error: 'Live discovery reported source failures.', ...result });
      }
      return sendJson(response, 200, result);
    } catch (error) {
      return sendJson(response, 503, { error: 'Live discovery failed.', detail: error?.message || String(error) });
    }
  };
}

export function createScheduledAutomationHandler({
  runNews,
  runLive = runLiveDiscovery,
  getServices = getAdminServices,
} = {}) {
  if (typeof runNews !== 'function') throw new TypeError('Scheduled automation requires the existing news automation runner.');
  return async function scheduledAutomationHandler(request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return sendJson(response, 405, { error: 'Cron requests must use GET.' });
    }
    if (!isCronRequest(request)) return sendJson(response, 401, { error: 'Cron authentication required.' });
    let services;
    try {
      services = getServices();
    } catch (error) {
      return sendJson(response, 500, { error: 'Cron Firebase configuration is unavailable.' });
    }
    const [news, live] = await Promise.allSettled([
      runNews({ firestore: services.firestore, jobId: `news-cron-${Date.now()}` }),
      runLive({ firestore: services.firestore }),
    ]);
    const result = {
      news: news.status === 'fulfilled' ? news.value : { error: news.reason?.message || String(news.reason) },
      live: live.status === 'fulfilled' ? live.value : { error: live.reason?.message || String(live.reason) },
    };
    if (news.status === 'rejected' || live.status === 'rejected' ||
      hasJobFailures(result.news) || hasJobFailures(result.live)) {
      return sendJson(response, 503, { error: 'One or more scheduled automation jobs failed.', ...result });
    }
    return sendJson(response, 200, result);
  };
}
