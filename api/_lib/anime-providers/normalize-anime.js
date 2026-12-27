import { normalizeAnimeSlug } from '../../../js/anime-url.js';

function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function imageUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value) ? value : '';
}

function uniqueStrings(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map(value => text(typeof value === 'string' ? value : value?.name))
    .filter(Boolean))];
}

function statusFromAniList(status) {
  const value = text(status).toUpperCase();
  if (value === 'FINISHED') return 'completed';
  if (value === 'RELEASING') return 'airing';
  if (value === 'NOT_YET_RELEASED') return 'upcoming';
  if (value === 'CANCELLED') return 'cancelled';
  if (value === 'HIATUS') return 'hiatus';
  return '';
}

function statusFromJikan(status) {
  const value = text(status).toLowerCase();
  if (value.includes('finished')) return 'completed';
  if (value.includes('airing')) return 'airing';
  if (value.includes('not yet')) return 'upcoming';
  return text(status);
}

function releaseYearFromAniList(item) {
  return positiveInteger(item?.seasonYear) ||
    positiveInteger(item?.startDate?.year) ||
    null;
}

function releaseYearFromJikan(item) {
  const year = positiveInteger(item?.year) ||
    positiveInteger(item?.aired?.prop?.from?.year) ||
    positiveInteger(text(item?.aired?.from).slice(0, 4));
  return year;
}

function stableSlug(title) {
  return normalizeAnimeSlug(title) || 'anime';
}

export function normalizeAniListAnime(item, kind = 'anime') {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const anilistId = positiveInteger(item.id);
  const malId = positiveInteger(item.idMal);
  const titleEnglish = text(item.title?.english);
  const titleRomaji = text(item.title?.romaji);
  const titleNative = text(item.title?.native);
  const title = titleEnglish || titleRomaji || titleNative;
  if (!anilistId && !malId) return null;
  if (!title) return null;

  const coverImage = imageUrl(item.coverImage?.extraLarge) ||
    imageUrl(item.coverImage?.large) ||
    imageUrl(item.coverImage?.medium) ||
    '';
  const bannerImage = imageUrl(item.bannerImage);
  const year = releaseYearFromAniList(item);
  const season = text(item.season).toLowerCase();
  const score = positiveInteger(item.averageScore);
  const popularity = positiveInteger(item.popularity);
  const scoredBy = Array.isArray(item.stats?.scoreDistribution)
    ? item.stats.scoreDistribution.reduce((total, distribution) =>
      total + (positiveInteger(distribution?.amount) || 0), 0)
    : 0;

  return {
    id: malId ? `mal-${malId}` : `anilist-${anilistId}`,
    anilistId,
    malId,
    title,
    titleEnglish,
    titleRomaji,
    titleNative,
    japaneseTitle: titleNative,
    englishTitle: titleEnglish,
    alternativeTitles: uniqueStrings([titleEnglish, titleRomaji, titleNative].filter(value => value !== title)),
    slug: stableSlug(titleEnglish || titleRomaji || titleNative),
    coverImage,
    poster: coverImage,
    bannerImage,
    image: coverImage,
    synopsis: text(item.description).replace(/<[^>]*>/g, '').trim(),
    shortDescription: text(item.description).replace(/<[^>]*>/g, '').trim(),
    genres: uniqueStrings(item.genres),
    themes: [],
    score: score ? score / 10 : null,
    rating: score ? score / 10 : '',
    ratingProvider: score ? 'AniList' : '',
    ratingScale: score ? 10 : null,
    scoredBy: positiveInteger(scoredBy),
    members: null,
    year,
    releaseYear: year ? String(year) : '',
    season: season ? `${season.charAt(0).toUpperCase()}${season.slice(1)}` : '',
    status: statusFromAniList(item.status),
    episodes: positiveInteger(item.episodes),
    source: 'anilist',
    sourceLabel: 'AniList',
    type: text(item.format),
    sourceMaterial: text(item.source),
    popularity: popularity || '',
    releaseStatus: kind === 'upcoming'
      ? (text(item.status) === 'NOT_YET_RELEASED' ? 'Upcoming on AniList' : '')
      : '',
  };
}

export function normalizeJikanAnime(item, kind = 'anime') {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const malId = positiveInteger(item.mal_id);
  if (!malId) return null;
  const title = text(item.title) || text(item.title_english) || text(item.title_japanese);
  if (!title) return null;

  const images = item.images || {};
  const formats = [images.webp, images.jpg];
  let coverImage = '';
  for (const format of formats) {
    coverImage = imageUrl(format?.large_image_url) ||
      imageUrl(format?.image_url) ||
      imageUrl(format?.small_image_url);
    if (coverImage) break;
  }
  const year = releaseYearFromJikan(item);
  const season = text(item.season);
  const score = Number(item.score);
  const popularity = positiveInteger(item.popularity);

  return {
    id: `mal-${malId}`,
    anilistId: null,
    malId,
    title,
    titleEnglish: text(item.title_english),
    titleRomaji: text(item.title),
    titleNative: text(item.title_japanese),
    japaneseTitle: text(item.title_japanese),
    englishTitle: text(item.title_english),
    alternativeTitles: uniqueStrings((Array.isArray(item.titles) ? item.titles : []).map(entry => entry?.title)),
    slug: stableSlug(item.title_english || item.title || title),
    coverImage,
    poster: coverImage,
    bannerImage: '',
    image: coverImage,
    synopsis: text(item.synopsis),
    shortDescription: text(item.synopsis),
    genres: uniqueStrings([...(item.genres || []), ...(item.explicit_genres || []), ...(item.themes || []), ...(item.demographics || [])]),
    themes: uniqueStrings(item.themes),
    score: Number.isFinite(score) && score > 0 ? score : null,
    rating: Number.isFinite(score) && score > 0 ? score : '',
    ratingProvider: Number.isFinite(score) && score > 0 ? 'MyAnimeList' : '',
    ratingScale: Number.isFinite(score) && score > 0 ? 10 : null,
    scoredBy: positiveInteger(item.scored_by),
    members: positiveInteger(item.members),
    year,
    releaseYear: year ? String(year) : '',
    season: season ? `${season.charAt(0).toUpperCase()}${season.slice(1)}` : '',
    status: statusFromJikan(item.status),
    episodes: positiveInteger(item.episodes),
    source: 'jikan',
    sourceLabel: 'Jikan / MyAnimeList',
    type: text(item.type),
    sourceMaterial: text(item.source),
    popularity: popularity || '',
    releaseStatus: kind === 'upcoming'
      ? (statusFromJikan(item.status) === 'upcoming' ? 'Release Date TBA' : '')
      : '',
  };
}

export function deduplicateAnime(items, { preserveSlugCollisions = false } = {}) {
  const seen = new Set();
  const uniqueById = (Array.isArray(items) ? items : []).filter(item => {
    if (!item || typeof item !== 'object') return false;
    const key = item.malId
      ? `mal:${item.malId}`
      : item.anilistId
        ? `anilist:${item.anilistId}`
        : item.slug
          ? `slug:${item.slug}`
          : '';
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const slugCounts = new Map();
  for (const item of uniqueById) {
    const slug = normalizeAnimeSlug(item.slug || item.title);
    slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
  }
  if (preserveSlugCollisions) return uniqueById;
  return uniqueById.filter(item =>
    slugCounts.get(normalizeAnimeSlug(item.slug || item.title)) === 1
  );
}
