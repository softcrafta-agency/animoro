const MANGADEX_ORIGIN = 'https://api.mangadex.org';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requestError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function queryValue(query, name, fallback = '') {
  const value = query[name];
  if (value === undefined || value === null || value === '') return fallback;
  if (Array.isArray(value) || typeof value === 'object') {
    throw requestError(`The ${name} parameter must have one value.`);
  }
  return String(value);
}

function paginationValue(query, name, fallback, maximum, allowZero = false) {
  const value = queryValue(query, name, String(fallback));
  const pattern = allowZero ? /^(?:0|[1-9]\d*)$/ : /^[1-9]\d*$/;
  if (!pattern.test(value) || Number(value) > maximum) {
    throw requestError(`The ${name} parameter is outside its supported range.`);
  }
  return value;
}

function addMetadataOptions(url) {
  for (const rating of ['safe', 'suggestive']) {
    url.searchParams.append('contentRating[]', rating);
  }
  for (const include of ['cover_art', 'author', 'artist']) {
    url.searchParams.append('includes[]', include);
  }
}

export function getMangaDexRequestUrl(query = {}) {
  const resource = queryValue(query, 'resource');
  if (resource === 'search') {
    const url = new URL('/manga', MANGADEX_ORIGIN);
    url.searchParams.set('limit', paginationValue(query, 'limit', 12, 100));
    url.searchParams.set('offset', paginationValue(query, 'offset', 0, 100000, true));
    const title = queryValue(query, 'title').trim();
    if (title.length > 300) throw requestError('The title parameter is too long.');
    if (title) {
      url.searchParams.set('title', title);
      url.searchParams.set('order[relevance]', 'desc');
    } else {
      url.searchParams.set('order[updatedAt]', 'desc');
    }
    addMetadataOptions(url);
    return url;
  }

  if (resource === 'detail') {
    const id = queryValue(query, 'id');
    if (!UUID.test(id)) throw requestError('A valid MangaDex manga ID is required.');
    const url = new URL(`/manga/${id}`, MANGADEX_ORIGIN);
    addMetadataOptions(url);
    return url;
  }

  throw requestError('A supported MangaDex resource is required.');
}

export function isValidMangaDexPayload(payload, resource) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.result !== 'ok') {
    return false;
  }
  if (resource === 'search') {
    return payload.response === 'collection' && Array.isArray(payload.data) &&
      (payload.total === undefined || Number.isInteger(payload.total) && payload.total >= 0);
  }
  return resource === 'detail' &&
    payload.response === 'entity' &&
    payload.data !== null &&
    typeof payload.data === 'object' &&
    !Array.isArray(payload.data);
}

export function getMangaDexCacheControl(resource) {
  return resource === 'detail'
    ? 'public, s-maxage=21600, stale-while-revalidate=86400'
    : 'public, s-maxage=900, stale-while-revalidate=3600';
}
