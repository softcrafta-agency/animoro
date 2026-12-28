export const COLLECTION_PAGE_SIZE = 24;
export const COLLECTION_INDEX_MIN_ITEMS = 12;

export const ANIME_COLLECTIONS = Object.freeze([
  {
    id: 'best-anime-2026',
    slug: 'best-anime-2026',
    path: '/best-anime-2026/',
    title: 'Best Anime 2026',
    description: 'Explore 2026 anime ranked by provider-supplied ratings and substantial vote or popularity evidence.',
    introduction: 'This collection includes 2026 releases with a provider score and meaningful community evidence. Animoro ranks scores with vote count and provider reach; it does not promote a high rating with too few votes.',
    criterion: 'The anime must have a supplied release year of 2026 and a score plus at least 1,000 supplied votes or 10,000 members/popularity entries.',
    ranking: 'Provider score descending, vote count descending, community reach descending, release year descending, then title.',
    sourceQuery: { year: '2026', orderBy: 'score', sort: 'desc' },
    strategy: 'year-rated',
  },
  {
    id: 'upcoming-anime-2027',
    slug: 'upcoming-anime-2027',
    path: '/upcoming-anime-2027/',
    title: 'Upcoming Anime 2027',
    description: 'Explore anime announced for 2027 with provider release metadata and only the dates confirmed by the source.',
    introduction: 'This collection lists provider records associated with 2027 that are not yet completed. Confirmed dates, seasons, and announcements are shown only when present in source metadata.',
    criterion: 'The record must have a supplied 2027 release year and a non-completed upcoming or unreleased status.',
    ranking: 'Provider release/announced information first, then popularity, score, and title. Unconfirmed dates are never presented as confirmed.',
    sourceQuery: { year: '2027', status: 'upcoming', orderBy: 'popularity', sort: 'asc' },
    strategy: 'upcoming-year',
  },
  {
    id: 'anime-movies',
    slug: 'anime-movies',
    path: '/anime-movies/',
    title: 'Anime Movies',
    description: 'Browse anime identified as movies by the catalogue provider.',
    introduction: 'This collection includes only titles whose provider format is Movie.',
    criterion: 'The provider format must be Movie.',
    ranking: 'Provider score descending, vote count descending, popularity/member signal, then title.',
    sourceQuery: { type: 'movie', orderBy: 'score', sort: 'desc' },
    strategy: 'movies',
  },
  {
    id: 'completed-anime',
    slug: 'completed-anime',
    path: '/anime-status/completed/',
    title: 'Completed Anime',
    description: 'Find anime with completed or finished-airing status supplied by the catalogue provider.',
    introduction: 'Only records with an explicit completed provider status are listed.',
    criterion: 'Status must be Finished Airing, Completed, or Ended.',
    ranking: 'Provider score descending, popularity/member signal, then title.',
    sourceQuery: { status: 'completed', orderBy: 'score', sort: 'desc' },
    strategy: 'completed',
  },
  {
    id: 'ongoing-anime',
    slug: 'ongoing-anime',
    path: '/anime-status/ongoing/',
    title: 'Ongoing Anime',
    description: 'Discover anime explicitly identified as currently airing or ongoing.',
    introduction: 'Only explicit ongoing provider statuses are shown.',
    criterion: 'Status must be Airing, Currently Airing, or Ongoing.',
    ranking: 'Provider popularity and score, then title.',
    sourceQuery: { status: 'airing', orderBy: 'popularity', sort: 'asc' },
    strategy: 'ongoing',
  },
  {
    id: 'multiple-seasons-anime',
    slug: 'multiple-seasons-anime',
    path: '/anime-status/multiple-seasons/',
    title: 'Anime with Multiple Seasons',
    description: 'Explore anime with explicit multiple-season metadata.',
    introduction: 'This collection uses only explicitly supplied season-count metadata and does not infer separate seasons.',
    criterion: 'An explicit seasonCount or numberOfSeasons value greater than one is required.',
    ranking: 'Season count descending, provider score, popularity, then title.',
    sourceQuery: { orderBy: 'popularity', sort: 'asc' },
    strategy: 'multiple-seasons',
  },
  {
    id: 'overpowered-mc-anime',
    slug: 'overpowered-mc-anime',
    path: '/anime-by-theme/overpowered-mc/',
    title: 'Overpowered MC Anime',
    description: 'Browse anime with an editorially verified overpowered-main-character theme.',
    introduction: 'This collection uses only explicit editorial tags and never guesses story themes from titles or genres.',
    criterion: 'The anime must have an editorially verified overpowered-main-character tag.',
    ranking: 'Provider score and popularity, then title.',
    sourceQuery: { orderBy: 'score', sort: 'desc' },
    strategy: 'editorial-theme',
  },
  {
    id: 'hindi-dubbed-anime',
    slug: 'hindi-dubbed-anime',
    path: '/hindi-dubbed-anime/',
    title: 'Hindi Dubbed Anime',
    description: 'Find anime with explicitly verified Hindi audio, never inferred from popularity or subtitle availability.',
    introduction: 'Only anime with an explicit, dated Hindi audio-verification record appears here. Unknown, subtitle-only, and not-available records are excluded.',
    criterion: 'A Hindi audio record must be verified, include Hindi in the audio-language list, and identify a verification source and date.',
    ranking: 'Verified Hindi audio first, then provider popularity as a stable discovery order.',
    sourceQuery: { orderBy: 'popularity', sort: 'asc' },
    strategy: 'hindi-verified',
  },
  {
    id: 'best-anime-in-hindi',
    slug: 'best-anime-in-hindi',
    path: '/best-anime-in-hindi/',
    title: 'Best Anime in Hindi Dubbed',
    description: 'Find anime with Hindi audio only when an audio-language record has been explicitly verified. Unknown audio availability is not treated as a dub.',
    introduction: 'This collection includes anime only when a verified record explicitly lists Hindi among its audio languages. AniList and Jikan do not report audio tracks, so an anime without independent evidence is not labelled Hindi dubbed.',
    criterion: 'Hindi audio must be explicitly listed in a verified audio-availability record with a source and verification date.',
    ranking: 'Verified Hindi audio first, then provider popularity as a stable discovery order.',
    sourceQuery: { orderBy: 'popularity', sort: 'asc' },
    strategy: 'hindi-verified',
  },
  {
    id: 'best-anime-of-all-time',
    slug: 'best-anime-of-all-time',
    path: '/best-anime-of-all-time/',
    title: 'Best Anime of All Time',
    description: 'Explore highly rated anime with substantial provider-supplied vote or membership signals, ranked by score with transparent tie-breakers.',
    introduction: 'This list prioritizes anime with a supplied score and meaningful community data. It requires at least 1,000 scored votes or 10,000 provider popularity/member entries; ties are resolved by votes, community reach, release year, then title.',
    criterion: 'A score is required, plus 1,000 supplied votes or 10,000 members/popularity entries.',
    ranking: 'Score descending, vote count descending, community reach descending, release year ascending, then title.',
    sourceQuery: { orderBy: 'score', sort: 'desc' },
    strategy: 'all-time',
  },
  {
    id: 'most-popular-anime',
    slug: 'most-popular-anime',
    path: '/most-popular-anime/',
    title: 'Most Popular Anime',
    description: 'Browse popular anime using provider-supplied popularity and membership signals, not Animoro viewing figures.',
    introduction: 'Popularity is ranked using the selected catalogue provider’s popularity metric and member count where available. These are community catalogue signals, not measured streams or viewing figures.',
    criterion: 'Provider popularity ordering, with member count used as a tie-breaker when available.',
    ranking: 'Provider popularity first, then members, score, and title.',
    sourceQuery: { orderBy: 'popularity', sort: 'asc' },
    strategy: 'popular',
  },
  {
    id: 'best-manga-adaptation-anime',
    slug: 'best-manga-adaptation-anime',
    path: '/best-manga-adaptation-anime/',
    title: 'Best Manga Adaptation Anime',
    description: 'Discover anime whose catalogue source material is explicitly identified as manga, ranked by score and community signals.',
    introduction: 'Only entries whose provider source-material field identifies manga are included. A novel, game, original work, or unspecified source is not treated as a manga adaptation.',
    criterion: 'The provider source-material value must be exactly manga.',
    ranking: 'Score descending, vote count descending, popularity/member signal, then title.',
    sourceQuery: { orderBy: 'popularity', sort: 'asc' },
    strategy: 'manga-source',
  },
  {
    id: 'best-manhwa-adaptation-anime',
    slug: 'best-manhwa-adaptation-anime',
    path: '/best-manhwa-adaptation-anime/',
    title: 'Best Manhwa Adaptation Anime',
    description: 'Explore anime whose provider source-material record explicitly identifies manhwa; other web-novel or comic sources are not assumed to be manhwa.',
    introduction: 'This collection requires the source-material field to explicitly say manhwa. A web novel, webtoon, manga, or unspecified source is not enough evidence.',
    criterion: 'The provider source-material value must be exactly manhwa.',
    ranking: 'Score descending, vote count descending, popularity/member signal, then title.',
    sourceQuery: { orderBy: 'popularity', sort: 'asc' },
    strategy: 'manhwa-source',
  },
  {
    id: 'highest-rated-anime',
    slug: 'highest-rated-anime',
    path: '/highest-rated-anime/',
    title: 'Highest Rated Anime',
    description: 'Compare the highest provider-rated anime that meet a published minimum of 1,000 supplied scored votes.',
    introduction: 'Scores are shown as supplied by the catalogue provider, not calculated or reviewed by Animoro. Entries without at least 1,000 supplied scored votes are left out.',
    criterion: 'A provider score and at least 1,000 supplied scored votes are required.',
    ranking: 'Score descending, vote count descending, popularity/member signal, then title.',
    sourceQuery: { orderBy: 'score', sort: 'desc' },
    strategy: 'highest-rated',
  },
  {
    id: 'best-action-anime',
    slug: 'best-action-anime',
    path: '/best-action-anime/',
    title: 'Best Action Anime',
    description: 'Browse action anime identified by provider genre data, ranked using supplied scores and community popularity.',
    introduction: 'Genre assignments come from the catalogue provider. The list ranks matching action titles by available score, vote count, and community popularity signals.',
    criterion: 'The provider genre list must include Action.',
    ranking: 'Score descending, vote count descending, popularity/member signal, then title.',
    sourceQuery: { genre: 'Action', orderBy: 'score', sort: 'desc' },
    strategy: 'genre-action',
  },
  {
    id: 'best-anime-movies',
    slug: 'best-anime-movies',
    path: '/best-anime-movies/',
    title: 'Best Anime Movies',
    description: 'Find anime with the provider’s Movie format, ranked by supplied rating and popularity signals.',
    introduction: 'Only titles identified as Movie by the catalogue provider appear. Scores and popularity are source data, not Animoro-generated ratings or viewing figures.',
    criterion: 'The provider format must be Movie.',
    ranking: 'Score descending, vote count descending, popularity/member signal, then title.',
    sourceQuery: { type: 'movie', orderBy: 'score', sort: 'desc' },
    strategy: 'movies',
  },
  {
    id: 'best-fantasy-anime',
    slug: 'best-fantasy-anime',
    path: '/best-fantasy-anime/',
    title: 'Best Fantasy Anime',
    description: 'Explore anime marked Fantasy by the catalogue provider, ranked with supplied rating and community signals.',
    introduction: 'Fantasy classification follows provider genre metadata. Matching entries are ranked by score, vote count, and provider popularity/member signals.',
    criterion: 'The provider genre list must include Fantasy.',
    ranking: 'Score descending, vote count descending, popularity/member signal, then title.',
    sourceQuery: { genre: 'Fantasy', orderBy: 'score', sort: 'desc' },
    strategy: 'genre-fantasy',
  },
  {
    id: 'most-watched-anime',
    slug: 'most-watched-anime',
    path: '/most-watched-anime/',
    title: 'Most Watched Anime',
    description: 'Discover anime using a clearly labelled popularity proxy because comparable real-world viewing counts are unavailable.',
    introduction: 'Animoro does not have comparable viewing figures for these catalogue entries. This page uses provider popularity and membership counts as a discovery proxy, not as a claim about viewers or streams.',
    criterion: 'Provider member count where available, otherwise provider popularity ordering.',
    ranking: 'Members descending, then provider popularity, score, and title. This is a popularity proxy, not a viewing count.',
    sourceQuery: { orderBy: 'popularity', sort: 'asc' },
    strategy: 'watched-proxy',
  },
]);

export const COLLECTION_DIRECTORY = Object.freeze({
  path: '/collections/',
  title: 'Anime Collections',
  description: 'Browse Animoro’s anime collections, from verified Hindi audio discovery to genre, format, rating, popularity, and source-material lists.',
  introduction: 'Explore anime collections organized by provider metadata and clearly stated ranking criteria. Audio availability is shown only when verified; popularity and membership are not presented as viewing figures.',
});

const COLLECTION_BY_SLUG = new Map(ANIME_COLLECTIONS.map(collection => [collection.slug, collection]));

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function compareAllTime(left, right) {
  return scoreOf(right) - scoreOf(left) ||
    voteCountOf(right) - voteCountOf(left) ||
    communityReach(right) - communityReach(left) ||
    (numeric(left?.releaseYear || left?.year) || Number.MAX_SAFE_INTEGER) -
      (numeric(right?.releaseYear || right?.year) || Number.MAX_SAFE_INTEGER) ||
    compareText(left, right);
}

function numeric(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function scoreOf(anime) {
  return numeric(anime?.rating ?? anime?.score);
}

function voteCountOf(anime) {
  return numeric(anime?.scoredBy);
}

function memberCountOf(anime) {
  return numeric(anime?.members);
}

function popularityValue(anime) {
  const popularity = numeric(anime?.popularity);
  if (!popularity) return 0;
  return text(anime?.source).toLowerCase() === 'jikan' ? 1 / popularity : popularity;
}

function communityReach(anime) {
  return Math.max(memberCountOf(anime), popularityValue(anime));
}

function compareText(left, right) {
  return text(left?.title).localeCompare(text(right?.title), 'en', { sensitivity: 'base' }) ||
    String(left?.malId || left?.anilistId || left?.id || '').localeCompare(
      String(right?.malId || right?.anilistId || right?.id || '')
    );
}

function compareByScore(left, right) {
  return scoreOf(right) - scoreOf(left) ||
    voteCountOf(right) - voteCountOf(left) ||
    communityReach(right) - communityReach(left) ||
    compareText(left, right);
}

function compareByPopularity(left, right) {
  return popularityValue(right) - popularityValue(left) ||
    memberCountOf(right) - memberCountOf(left) ||
    scoreOf(right) - scoreOf(left) ||
    compareText(left, right);
}

function compareByMembers(left, right) {
  return memberCountOf(right) - memberCountOf(left) ||
    popularityValue(right) - popularityValue(left) ||
    scoreOf(right) - scoreOf(left) ||
    compareText(left, right);
}

function compareByConfirmedUpcoming(left, right) {
  const leftDate = Date.parse(left?.releaseDate || '');
  const rightDate = Date.parse(right?.releaseDate || '');
  const leftConfirmed = Number.isFinite(leftDate);
  const rightConfirmed = Number.isFinite(rightDate);
  if (leftConfirmed !== rightConfirmed) return leftConfirmed ? -1 : 1;
  if (leftConfirmed && leftDate !== rightDate) return leftDate - rightDate;
  return popularityValue(right) - popularityValue(left) ||
    scoreOf(right) - scoreOf(left) ||
    compareText(left, right);
}

function animeIdentity(anime) {
  if (numeric(anime?.malId)) return `mal:${Number(anime.malId)}`;
  if (numeric(anime?.anilistId)) return `anilist:${Number(anime.anilistId)}`;
  return text(anime?.slug) ? `slug:${text(anime.slug).toLowerCase()}` : '';
}

function animeIdentityAliases(anime) {
  return [
    numeric(anime?.malId) ? `mal:${Number(anime.malId)}` : '',
    numeric(anime?.anilistId) ? `anilist:${Number(anime.anilistId)}` : '',
    text(anime?.slug) ? `slug:${text(anime.slug).toLowerCase()}` : '',
  ].filter(Boolean);
}

function getVerifiedAudioRecord(anime, audioAvailability) {
  for (const identity of animeIdentityAliases(anime)) {
    const record = audioAvailability instanceof Map
      ? audioAvailability.get(identity)
      : audioAvailability?.[identity];
    if (record && animeIdentityAliases(anime).includes(record.animeId)) {
      const normalized = normalizeAudioAvailability(record, record.animeId);
      if (normalized.hindiDubStatus === 'VERIFIED') return normalized;
    }
  }
  return null;
}

function hasGenre(anime, genre) {
  return Array.isArray(anime?.genres) &&
    anime.genres.some(value => text(value).toLowerCase() === genre);
}

function normalizeSource(value) {
  return text(value).toLowerCase().replace(/[_-]+/g, ' ');
}

function hasVoteOrMemberThreshold(anime) {
  return voteCountOf(anime) >= 1000 || memberCountOf(anime) >= 10000 || popularityValue(anime) >= 10000;
}

export function getAnimeCollection(slug) {
  return COLLECTION_BY_SLUG.get(text(slug).replace(/^\/+|\/+$/g, '')) || null;
}

export function getAnimeCollectionById(id) {
  return ANIME_COLLECTIONS.find(collection => collection.id === id) || null;
}

export function normalizeAudioAvailability(record, expectedAnimeId = '') {
  const animeId = text(record?.animeId);
  const audioLanguages = [...new Set((Array.isArray(record?.audioLanguages) ? record.audioLanguages : [])
    .map(text)
    .filter(Boolean))];
  const verificationSource = text(record?.verificationSource);
  const lastVerifiedAt = text(record?.lastVerifiedAt);
  const timestampIsValid = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(lastVerifiedAt) &&
    Number.isFinite(Date.parse(lastVerifiedAt)) &&
    Date.parse(lastVerifiedAt) <= Date.now() + 60_000;
  const hasHindiAudio = audioLanguages.some(language => {
    const normalized = language.toLowerCase().trim();
    return normalized === 'hi' || normalized === 'hindi' || /^hi[-_][a-z]{2}$/i.test(normalized);
  });
  const evidenceValid = verificationSource && timestampIsValid &&
    (!expectedAnimeId || animeId === expectedAnimeId);
  const reportedStatus = text(record?.hindiDubStatus).toUpperCase();
  const hindiDubStatus = evidenceValid && reportedStatus === 'VERIFIED' && hasHindiAudio
    ? 'VERIFIED'
    : evidenceValid && reportedStatus === 'NOT_AVAILABLE' && !hasHindiAudio
      ? 'NOT_AVAILABLE'
      : 'UNKNOWN';
  return { animeId, hindiDubStatus, audioLanguages, verificationSource, lastVerifiedAt };
}

export function rankAnimeCollection(collectionOrSlug, items, { audioAvailability = new Map() } = {}) {
  const collection = typeof collectionOrSlug === 'string'
    ? getAnimeCollection(collectionOrSlug)
    : collectionOrSlug;
  if (!collection) return [];

  const seen = new Set();
  const uniqueItems = (Array.isArray(items) ? items : []).filter(anime => {
    const identity = animeIdentity(anime);
    if (!identity || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });

  const eligible = uniqueItems.filter(anime => {
    const score = scoreOf(anime);
    const votes = voteCountOf(anime);
    const members = memberCountOf(anime);
    const genres = Array.isArray(anime?.genres) ? anime.genres : [];
    switch (collection.strategy) {
      case 'hindi-verified': {
        return Boolean(getVerifiedAudioRecord(anime, audioAvailability));
      }
      case 'year-rated':
        return numeric(anime?.releaseYear || anime?.year) === 2026 &&
          score > 0 &&
          hasVoteOrMemberThreshold(anime);
      case 'upcoming-year': {
        const status = text(anime?.status || anime?.releaseStatus).toLowerCase();
        return numeric(anime?.releaseYear || anime?.year) === 2027 &&
          ['upcoming', 'not yet aired', 'not_yet_aired', 'airing'].includes(status);
      }
      case 'all-time':
        return score > 0 && hasVoteOrMemberThreshold(anime);
      case 'popular':
      case 'watched-proxy':
        return Boolean(numeric(anime?.popularity) || members);
      case 'manga-source':
        return normalizeSource(anime?.sourceMaterial) === 'manga';
      case 'manhwa-source':
        return normalizeSource(anime?.sourceMaterial) === 'manhwa';
      case 'highest-rated':
        return score > 0 && votes >= 1000;
      case 'genre-action':
        return hasGenre(anime, 'action');
      case 'genre-fantasy':
        return hasGenre(anime, 'fantasy');
      case 'movies':
        return text(anime?.type).toLowerCase() === 'movie';
      case 'completed': {
        const status = text(anime?.status || anime?.releaseStatus).toLowerCase();
        return ['finished airing', 'completed', 'ended'].includes(status);
      }
      case 'ongoing': {
        const status = text(anime?.status || anime?.releaseStatus).toLowerCase();
        return ['airing', 'currently airing', 'ongoing'].includes(status);
      }
      case 'multiple-seasons':
        return numeric(anime?.seasonCount || anime?.numberOfSeasons) > 1;
      case 'editorial-theme':
        return Array.isArray(anime?.editorialThemes) &&
          anime.editorialThemes.some(value => text(value).toLowerCase() === 'overpowered main character');
      default:
        return false;
    }
  });

  const compare = collection.strategy === 'all-time'
    ? compareAllTime
    : collection.strategy === 'year-rated'
    ? compareAllTime
    : collection.strategy === 'upcoming-year'
    ? compareByConfirmedUpcoming
    : collection.strategy === 'popular'
    ? compareByPopularity
    : collection.strategy === 'watched-proxy'
      ? compareByMembers
      : collection.strategy === 'hindi-verified'
        ? compareByPopularity
        : compareByScore;

  return eligible
    .sort(compare)
    .map(anime => {
      if (collection.strategy !== 'hindi-verified') return anime;
      const verified = getVerifiedAudioRecord(anime, audioAvailability);
      return { ...anime, audioAvailability: verified, hindiDubStatus: verified.hindiDubStatus };
    });
}

export function filterAndSortCollectionItems(items, { genre = '', sort = 'recommended' } = {}) {
  const selectedGenre = text(genre).toLowerCase();
  const filtered = (Array.isArray(items) ? items : []).filter(anime =>
    !selectedGenre || hasGenre(anime, selectedGenre)
  );
  const comparators = {
    rating: compareByScore,
    popularity: compareByPopularity,
    members: compareByMembers,
    year: (left, right) => numeric(right?.releaseYear || right?.year) -
      numeric(left?.releaseYear || left?.year) || compareText(left, right),
    title: (left, right) => compareText(left, right),
  };
  const comparator = comparators[sort];
  return comparator ? [...filtered].sort(comparator) : filtered;
}

export function paginateCollectionItems(items, page = 1, pageSize = COLLECTION_PAGE_SIZE) {
  const list = Array.isArray(items) ? items : [];
  const size = Math.max(1, Math.min(100, Math.floor(Number(pageSize) || COLLECTION_PAGE_SIZE)));
  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const currentPage = Math.max(1, Math.min(totalPages, Math.floor(Number(page) || 1)));
  const start = (currentPage - 1) * size;
  return {
    items: list.slice(start, start + size),
    page: currentPage,
    pageSize: size,
    totalItems: list.length,
    totalPages,
    hasPrevious: currentPage > 1,
    hasNext: currentPage < totalPages,
  };
}
