import { normalizeArticleSlug } from './article-url.js';

const JIKAN_DETAIL_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*--[1-9]\d*$/i;

export function normalizeAnimeSlug(value) {
  const withoutMalId = String(value ?? '').trim().replace(/--[1-9]\d*$/i, '');
  return normalizeArticleSlug(withoutMalId);
}

export function isValidAnimeSlug(value) {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 200 &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

export function isValidAnimeDetailSlug(value) {
  return isValidAnimeSlug(value) ||
    (typeof value === 'string' &&
      value.length <= 200 &&
      JIKAN_DETAIL_SLUG_PATTERN.test(value));
}

export function getAnimeSlug(anime) {
  return typeof anime?.slug === 'string' && anime.slug.trim()
    ? normalizeAnimeSlug(anime.slug)
    : normalizeAnimeSlug(anime?.title);
}

export function getAnimePath(anime) {
  const slug = getAnimeSlug(anime) || 'anime';
  return `/anime/${encodeURIComponent(slug)}`;
}

export const ANIMORO_SITE_ORIGIN = 'https://www.animoro.in';

export function getAnimeCanonicalUrl(anime) {
  return new URL(getAnimePath(anime), ANIMORO_SITE_ORIGIN).toString();
}
