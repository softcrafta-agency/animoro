import { normalizeAniListAnime, deduplicateAnime } from './normalize-anime.js';

export const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

const MEDIA_FIELDS = `
  id
  idMal
  title { romaji english native }
  coverImage { extraLarge large medium }
  bannerImage
  description(asHtml: false)
  genres
  averageScore
  stats { scoreDistribution { amount } }
  popularity
  season
  seasonYear
  startDate { year month day }
  status
  episodes
  format
  source
`;

function retryDelay(response) {
  const retryAfter = response.headers?.get?.('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) return Math.max(1000, seconds * 1000);
    const dateDelay = Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(dateDelay) && dateDelay > 0) return dateDelay;
  }
  return 5000;
}

function providerError(status, message) {
  const error = new Error(message);
  error.status = status;
  error.type = status === 400 ? 'ProviderRequestError' : '';
  return error;
}

export function isValidAniListPayload(payload) {
  return Boolean(payload && typeof payload === 'object' && !Array.isArray(payload));
}

export function buildAniListQuery(operation, variables = {}) {
  if (operation === 'detail') {
    return `query AnimeDetail($id: Int, $idMal: Int) {
      Media(id: $id, idMal: $idMal, type: ANIME) { ${MEDIA_FIELDS} }
    }`;
  }
  if (operation === 'season') {
    return `query AnimeSeason($season: MediaSeason, $seasonYear: Int, $page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total currentPage lastPage hasNextPage perPage }
        media(season: $season, seasonYear: $seasonYear, type: ANIME, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
      }
    }`;
  }
  if (operation === 'trending') {
    return `query TrendingAnime($page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total currentPage lastPage hasNextPage perPage }
        media(type: ANIME, sort: TRENDING_DESC) { ${MEDIA_FIELDS} }
      }
    }`;
  }
  if (operation === 'popular') {
    return `query PopularAnime($page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total currentPage lastPage hasNextPage perPage }
        media(type: ANIME, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
      }
    }`;
  }
  if (operation === 'upcoming') {
    return `query UpcomingAnime($page: Int, $perPage: Int) {
      Page(page: $page, perPage: $perPage) {
        pageInfo { total currentPage lastPage hasNextPage perPage }
        media(type: ANIME, status: NOT_YET_RELEASED, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
      }
    }`;
  }
  const definitions = ['$page: Int', '$perPage: Int', '$sort: [MediaSort]'];
  const argumentsList = ['page: $page', 'perPage: $perPage'];
  const mediaArguments = ['type: ANIME', 'sort: $sort'];
  if (variables.search) {
    definitions.push('$search: String');
    mediaArguments.unshift('search: $search');
  }
  if (Array.isArray(variables.genreIn) && variables.genreIn.length) {
    definitions.push('$genreIn: [String]');
    mediaArguments.push('genre_in: $genreIn');
  }
  if (variables.formatIn) {
    definitions.push('$formatIn: [MediaFormat]');
    mediaArguments.push('format_in: $formatIn');
  }
  if (variables.status) {
    definitions.push('$status: MediaStatus');
    mediaArguments.push('status: $status');
  }
  if (variables.season) {
    definitions.push('$season: MediaSeason');
    mediaArguments.push('season: $season');
  }
  if (variables.seasonYear) {
    definitions.push('$seasonYear: Int');
    mediaArguments.push('seasonYear: $seasonYear');
  }
  return `query SearchAnime(${definitions.join(', ')}) {
    Page(${argumentsList.join(', ')}) {
      pageInfo { total currentPage lastPage hasNextPage perPage }
      media(${mediaArguments.join(', ')}) { ${MEDIA_FIELDS} }
    }
  }`;
}

export function createAniListProvider({
  fetchImpl = fetch,
  timeoutMs = 3500,
  requestGapMs = 0,
  waitImpl = delay => new Promise(resolve => setTimeout(resolve, delay)),
} = {}) {
  let requestChain = Promise.resolve();
  let lastRequestAt = 0;

  async function post(query, variables) {
    const request = requestChain.then(async () => {
      const delay = Math.max(0, lastRequestAt + requestGapMs - Date.now());
      if (delay) await waitImpl(delay);
      lastRequestAt = Date.now();

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(ANILIST_ENDPOINT, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, variables }),
          signal: controller.signal,
        });
        let payload;
        try {
          payload = await response.json();
        } catch {
          throw providerError(response.status === 429 ? 429 : 502, 'AniList returned invalid JSON.');
        }
        if (!response.ok) {
          const error = providerError(
            response.status,
            response.status === 429
              ? 'AniList rate limit reached. Please wait and retry.'
              : `AniList request failed (${response.status}).`
          );
          error.retryAfter = response.status === 429 ? retryDelay(response) : 0;
          throw error;
        }
        if (!isValidAniListPayload(payload) || !Object.hasOwn(payload, 'data')) {
          throw providerError(502, 'AniList returned an invalid GraphQL response.');
        }
        if (Array.isArray(payload.errors) && payload.errors.length) {
          throw providerError(response.status || 502, payload.errors.map(error => error.message).filter(Boolean).join(' ') || 'AniList GraphQL error.');
        }
        return payload.data;
      } catch (error) {
        if (error?.name === 'AbortError') throw providerError(504, 'AniList request timed out.');
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    });
    requestChain = request.catch(() => undefined);
    return request;
  }

  async function execute(operation, variables) {
    return post(buildAniListQuery(operation, variables), variables);
  }

  function listResult(data, kind = 'anime', { preserveSlugCollisions = false } = {}) {
    const page = data?.Page;
    const items = deduplicateAnime(
      (page?.media || []).map(item => normalizeAniListAnime(item, kind)).filter(Boolean),
      { preserveSlugCollisions }
    );
    return {
      items,
      pagination: {
        total: Number(page?.pageInfo?.total || 0),
        currentPage: Number(page?.pageInfo?.currentPage || 1),
        lastPage: Number(page?.pageInfo?.lastPage || 1),
        hasNextPage: Boolean(page?.pageInfo?.hasNextPage),
      },
    };
  }

  return {
    async search({
      query = '',
      page = 1,
      limit = 50,
      genre = '',
      genres = [],
      type = '',
      status = '',
      season = '',
      year = '',
      orderBy = 'popularity',
      sort = 'asc',
      preserveSlugCollisions = false,
    } = {}) {
      const search = String(query).trim().slice(0, 100);
      const genreNames = [...new Set([
        ...(Array.isArray(genres) ? genres : []),
        ...(genre ? [genre] : []),
      ].map(value => String(value).trim()).filter(Boolean))];
      const formatMap = { tv: 'TV', movie: 'MOVIE', ova: 'OVA', ona: 'ONA', special: 'SPECIAL', music: 'MUSIC' };
      const statusMap = { airing: 'RELEASING', currently_airing: 'RELEASING', completed: 'FINISHED', complete: 'FINISHED', finished: 'FINISHED', upcoming: 'NOT_YET_RELEASED' };
      const sortMap = {
        popularity: 'POPULARITY_DESC',
        score: sort === 'asc' ? 'SCORE' : 'SCORE_DESC',
        title: sort === 'desc' ? 'TITLE_ENGLISH_DESC' : 'TITLE_ENGLISH',
        start_date: sort === 'asc' ? 'START_DATE' : 'START_DATE_DESC',
        newest: 'START_DATE_DESC',
      };
      const variables = {
        search: search || null,
        page,
        perPage: limit,
        genreIn: genreNames.length ? genreNames : null,
        formatIn: formatMap[String(type).toLowerCase()] ? [formatMap[String(type).toLowerCase()]] : null,
        status: statusMap[String(status).toLowerCase()] || null,
        season: ['winter', 'spring', 'summer', 'fall'].includes(String(season).toLowerCase())
          ? String(season).toUpperCase()
          : null,
        seasonYear: /^(?:19|20|21)\d{2}$/.test(String(year)) ? Number(year) : null,
        sort: [sortMap[String(orderBy).toLowerCase()] || 'POPULARITY'],
      };
      const data = await execute('search', variables);
      return listResult(data, 'anime', { preserveSlugCollisions });
    },
    async details(id, malId = null) {
      const anilistId = positiveInteger(id);
      const mal = positiveInteger(malId);
      if (!anilistId && !mal) throw providerError(400, 'A valid AniList or MAL ID is required.');
      const data = await execute('detail', { id: anilistId, idMal: mal });
      const anime = normalizeAniListAnime(data?.Media);
      if (!anime) throw providerError(502, 'AniList returned unusable anime detail data.');
      return { item: anime };
    },
    async trending({ page = 1, limit = 50 } = {}) {
      const data = await execute('trending', { page, perPage: limit });
      return listResult(data);
    },
    async popular({ page = 1, limit = 50 } = {}) {
      const data = await execute('popular', { page, perPage: limit });
      return listResult(data);
    },
    async seasonal({ season, year, page = 1, limit = 50 } = {}) {
      const normalizedSeason = String(season || '').trim().toUpperCase();
      const seasonYear = positiveInteger(year);
      if (!['WINTER', 'SPRING', 'SUMMER', 'FALL'].includes(normalizedSeason) || !seasonYear) {
        throw providerError(400, 'A valid AniList season and year are required.');
      }
      const data = await execute('season', { season: normalizedSeason, seasonYear, page, perPage: limit });
      return listResult(data);
    },
    async upcoming({ page = 1, limit = 50 } = {}) {
      const data = await execute('upcoming', { page, perPage: limit });
      return listResult(data, 'upcoming');
    },
  };
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}
