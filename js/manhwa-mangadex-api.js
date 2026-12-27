const MIN_REQUEST_GAP_MS = 1100;

let requestChain = Promise.resolve();
let lastRequestAt = 0;
const inFlightRequests = new Map();

function wait(milliseconds) {
  return new Promise(resolve => globalThis.setTimeout(resolve, milliseconds));
}

function getRetryDelay(response) {
  const retryAfter = response.headers?.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(1000, seconds * 1000);
    const dateDelay = Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return dateDelay;
  }
  return 5000;
}

async function fetchMangaDex(url) {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 10000);
  let response;
  try {
    response = await fetch(url, {
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      const timeoutError = new Error('MangaDex request timed out. Please try again.');
      timeoutError.type = 'Timeout';
      throw timeoutError;
    }
    const requestError = new Error('MangaDex could not be reached. Check your connection and try again.');
    requestError.cause = error;
    throw requestError;
  } finally {
    globalThis.clearTimeout(timeout);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    if (response.ok) {
      const error = new Error(`MangaDex returned an invalid response (${response.status}).`);
      error.status = response.status;
      throw error;
    }
  }

  if (!response.ok) {
    const error = new Error(
      payload?.error ||
      (response.status === 429
        ? 'MangaDex rate limit reached. Please wait a moment and retry.'
        : `MangaDex request failed (${response.status}).`)
    );
    error.status = response.status;
    error.retryAfter = response.status === 429 ? getRetryDelay(response) : 0;
    throw error;
  }

  if (payload?.result !== 'ok' || !Array.isArray(payload.data) && !payload.data) {
    throw new Error('MangaDex returned an invalid metadata response.');
  }
  return payload;
}

function enqueueRequest(url) {
  const run = requestChain.then(async () => {
    const waitTime = Math.max(0, lastRequestAt + MIN_REQUEST_GAP_MS - Date.now());
    if (waitTime) await wait(waitTime);
    lastRequestAt = Date.now();
    try {
      return await fetchMangaDex(url);
    } catch (error) {
      if (Number(error?.status) !== 429) throw error;
      await wait(error.retryAfter || 5000);
      return fetchMangaDex(url);
    }
  });
  requestChain = run.catch(() => undefined);
  return run;
}

export async function requestMangaDex(path, params = {}) {
  if (typeof path !== 'string' || !/^\/manga(?:\/[0-9a-f-]{36})?$/i.test(path)) {
    throw new TypeError('A valid MangaDex manga endpoint is required.');
  }
  const searchParams = new URLSearchParams();
  const detailId = path.match(/^\/manga\/([0-9a-f-]{36})$/i)?.[1];
  searchParams.set('resource', detailId ? 'detail' : 'search');
  if (detailId) {
    searchParams.set('id', detailId);
  } else {
    for (const name of ['title', 'limit', 'offset']) {
      const value = params[name];
      if (value !== null && value !== undefined && value !== '') {
        searchParams.set(name, String(value));
      }
    }
  }
  const origin = globalThis.window?.location?.origin || 'https://www.animoro.in';
  const url = `${new URL('/api/mangadex', origin)}?${searchParams.toString()}`;
  const pendingRequest = inFlightRequests.get(url);
  if (pendingRequest) return pendingRequest;

  const request = enqueueRequest(url);
  inFlightRequests.set(url, request);
  try {
    return await request;
  } finally {
    inFlightRequests.delete(url);
  }
}

export function searchMangaDex({ title = '', limit = 12, offset = 0 } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 12)));
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const params = {
    limit: safeLimit,
    offset: safeOffset,
  };
  const query = String(title || '').trim();
  if (query) params.title = query;
  return requestMangaDex('/manga', params);
}

export function getMangaDexDetails(id) {
  return requestMangaDex(`/manga/${id}`, {
    'includes[]': ['cover_art', 'author', 'artist'],
  }).catch(error => {
    if (Number(error?.status) === 404) error.notFound = true;
    throw error;
  });
}
