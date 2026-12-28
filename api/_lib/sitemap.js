import {
  ARTICLE_SITE_ORIGIN,
  createUniqueArticleSlug,
  isValidArticleSlug,
  normalizeArticleSlug
} from '../../js/article-url.js';
import {
  getAnimeCanonicalUrl,
  isValidAnimeSlug,
  isValidAnimeDetailSlug,
  getAnimeSlug,
  normalizeAnimeSlug
} from '../../js/anime-url.js';
import { getArticleCategories } from '../../js/article-editor-fields.js';
import { isValidAuthorSlug } from '../../js/author-data.js';
import { GENRES, getGenrePath } from '../../js/genre-data.js';
import { COLLECTION_INDEX_MIN_ITEMS, COLLECTION_DIRECTORY, getAnimeCollectionById } from '../../js/anime-collections.js';

export const SITE_ORIGIN = ARTICLE_SITE_ORIGIN;

const STATIC_PATHS = [
  '/',
  '/blogs.html',
  '/anime-list',
  COLLECTION_DIRECTORY.path,
  '/manhwa/',
  '/manhwa/the-greatest-estate-developer',
  '/manhwa/myeolmang-ihu-ui-segye-md-14b81959-13ed-46eb-a277-da66f672acb5',
  '/upcoming-anime',
  '/anime-calendar.html',
  '/about',
  '/contact',
  '/privacy',
  '/terms',
  '/editorial-policy',
  '/copyright',
  '/discover',
  '/genres',
  '/recommendations',
  '/schedule',
  '/news',
  '/live',
  '/best-anime-2026/',
  '/upcoming-anime-2027/',
  '/hindi-dubbed-anime/',
  '/anime-movies/',
  '/anime-status/completed/',
  '/anime-status/ongoing/',
  '/anime-status/multiple-seasons/',
  '/anime-by-theme/overpowered-mc/',
  '/best-anime-articles-2026/',
  '/hidden-gems/',
  '/most-read-anime-articles/',
  '/trending-anime-articles/',
  ...GENRES.map(getGenrePath),
];
const MAX_SITEMAP_URLS = 50000;

function isPublicRecordIdentity(record) {
  return record.deleted !== true &&
    record.isDeleted !== true &&
    record.isPrivate !== true &&
    record.private !== true &&
    record.isPublic !== false &&
    record.public !== false &&
    record.deletedAt == null &&
    record.visibility !== 'draft' &&
    record.visibility !== 'private' &&
    record.visibility !== 'deleted' &&
    record.status !== 'draft' &&
    record.status !== 'private' &&
    record.status !== 'deleted' &&
    record.status !== 'archived';
}

function isPublicRecord(record) {
  const seo = record?.seo && typeof record.seo === 'object' ? record.seo : {};
  const robots = typeof seo.robots === 'string'
    ? seo.robots.toLowerCase().replace(/\s+/g, '')
    : typeof record?.robots === 'string'
      ? record.robots.toLowerCase().replace(/\s+/g, '')
      : '';
  return !robots.includes('noindex') && isPublicRecordIdentity(record);
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toIsoDate(value) {
  if (value == null) return null;

  let date;
  if (typeof value.toDate === 'function') {
    date = value.toDate();
  } else if (value instanceof Date) {
    date = value;
  } else {
    date = new Date(value);
  }

  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function getLastModified(post) {
  for (const field of ['updatedAt', 'publishedAt', 'createdAt']) {
    const date = toIsoDate(post[field]);
    if (date) return date;
  }
  return null;
}

function articleUrl(slug) {
  return new URL(`/blog/${encodeURIComponent(slug)}`, `${SITE_ORIGIN}/`).toString();
}

function upcomingAnimeUrl(slug) {
  return new URL(`/upcoming-anime/${encodeURIComponent(slug)}`, `${SITE_ORIGIN}/`).toString();
}

function authorUrl(slug) {
  return new URL(`/author/${encodeURIComponent(slug)}`, `${SITE_ORIGIN}/`).toString();
}

function liveEventUrl(slug) {
  return new URL(`/live/${encodeURIComponent(slug)}`, `${SITE_ORIGIN}/`).toString();
}

export function assignPostSlugs(posts) {
  const reservedSlugs = new Set(
    posts
      .map(post => post.slug)
      .filter(isValidArticleSlug)
  );

  return posts.map(post => {
    if (isValidArticleSlug(post.slug)) return post;

    const baseSlug = normalizeArticleSlug(post.title);
    const slug = createUniqueArticleSlug(baseSlug, reservedSlugs);
    reservedSlugs.add(slug);
    return { ...post, slug };
  });
}

export function assignAnimeSlugs(entries) {
  const configuredSlugs = entries.map(entry =>
    typeof entry?.slug === 'string' && entry.slug.trim() ? getAnimeSlug(entry) : ''
  );
  const counts = new Map();
  configuredSlugs.filter(Boolean).forEach(slug => counts.set(slug, (counts.get(slug) || 0) + 1));
  const reservedSlugs = new Set([...counts].filter(([, count]) => count === 1).map(([slug]) => slug));

  return entries.map((entry, index) => {
    const existing = configuredSlugs[index];
    if (isValidAnimeSlug(existing) && counts.get(existing) === 1) {
      return { ...entry, slug: existing };
    }
    const slug = createUniqueArticleSlug(normalizeAnimeSlug(entry.title), reservedSlugs);
    reservedSlugs.add(slug);
    return { ...entry, slug };
  });
}

function getStoredAnimeSlug(record) {
  return typeof record?.slug === 'string' && record.slug.trim()
    ? getAnimeSlug(record)
    : '';
}

function categoryUrl(name) {
  return `${SITE_ORIGIN}/category.html?category=${encodeURIComponent(name)}`;
}

function appendUrl(urls, location, lastModified = null) {
  urls.push(
    `  <url>\n` +
      `    <loc>${escapeXml(location)}</loc>\n` +
      (lastModified ? `    <lastmod>${escapeXml(lastModified)}</lastmod>\n` : '') +
      `  </url>`
  );
}

export function buildSitemap(posts, categories, animeEntries = [], upcomingEntries = [], authors = [], discoveryPaths = [], liveEvents = [], collectionEntries = []) {
  const urls = [];
  const seenLocations = new Set();

  function add(location, lastModified) {
    if (seenLocations.has(location)) return;
    if (seenLocations.size >= MAX_SITEMAP_URLS) {
      throw new RangeError(`Sitemap exceeds the ${MAX_SITEMAP_URLS}-URL protocol limit.`);
    }
    seenLocations.add(location);
    appendUrl(urls, location, lastModified);
  }

  for (const path of STATIC_PATHS) {
    add(new URL(path, `${SITE_ORIGIN}/`).toString());
  }
  for (const entry of collectionEntries) {
    const collection = getAnimeCollectionById(entry?.collectionId);
    if (!collection ||
        entry.indexable !== true ||
        Number(entry.eligibleCount) < COLLECTION_INDEX_MIN_ITEMS) continue;
    add(new URL(collection.path, `${SITE_ORIGIN}/`).toString(), getLastModified({
      updatedAt: entry.lastSuccessfulFetchAt || entry.fetchedAt,
    }));
  }
  for (const path of discoveryPaths) {
    if (typeof path === 'string' && /^\/anime\/(?:genre|year|season|type)\/|^\/anime\/(?:top-rated|most-popular|hidden-gems)$/.test(path)) {
      add(new URL(path, `${SITE_ORIGIN}/`).toString());
    }
  }

  const publicPosts = posts.filter(post =>
    post.status === 'published' &&
    isPublicRecord(post) &&
    isValidArticleSlug(post.slug) &&
    (() => {
      const seo = post?.seo && typeof post.seo === 'object' ? post.seo : {};
      const canonical = typeof seo.canonicalUrl === 'string'
        ? seo.canonicalUrl
        : typeof post?.canonicalUrl === 'string'
          ? post.canonicalUrl
          : '';
      return !canonical || canonical === articleUrl(post.slug);
    })()
  );
  const animeSlugCounts = new Map();
  for (const anime of animeEntries.filter(record =>
    record.visibility === 'published' &&
    isPublicRecordIdentity(record) &&
    isValidAnimeSlug(getStoredAnimeSlug(record))
  )) {
    const slug = getStoredAnimeSlug(anime);
    animeSlugCounts.set(slug, (animeSlugCounts.get(slug) || 0) + 1);
  }
  const eligibleAnime = animeEntries.filter(anime =>
    anime.visibility === 'published' &&
    isPublicRecord(anime) &&
    isValidAnimeSlug(getStoredAnimeSlug(anime)) &&
    animeSlugCounts.get(getStoredAnimeSlug(anime)) === 1 &&
    (() => {
      const canonical = anime?.seo?.canonicalUrl || anime?.canonicalUrl;
      return !canonical || canonical === getAnimeCanonicalUrl(anime);
    })()
  );
  const slugCounts = new Map();
  for (const anime of eligibleAnime) {
    const slug = getAnimeSlug(anime);
    slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
  }
  const publicAnime = eligibleAnime.filter(anime => slugCounts.get(getAnimeSlug(anime)) === 1);
  const publicUpcoming = upcomingEntries.filter(anime =>
    anime.status === 'published' &&
    isPublicRecord(anime) &&
    isValidAnimeDetailSlug(anime.slug) &&
    (!((anime?.seo?.canonicalUrl || anime?.canonicalUrl) &&
      (anime?.seo?.canonicalUrl || anime?.canonicalUrl) !== upcomingAnimeUrl(anime.slug)))
  );
  const publicAuthors = authors.filter(author =>
    typeof author.name === 'string' &&
    author.name.trim() &&
    isValidAuthorSlug(author.slug) &&
    publicPosts.some(post =>
      post.authorId === author.id ||
      post.authorSlug === author.slug ||
      (!post.authorSlug && post.authorName === author.name)
    )
  );
  const categoryLastModified = new Map();

  for (const post of publicPosts) {
    for (const category of getArticleCategories(post)) {
      const lastModified = getLastModified(post);
      if (lastModified &&
          (!categoryLastModified.has(category) || lastModified > categoryLastModified.get(category))) {
        categoryLastModified.set(category, lastModified);
      } else if (!categoryLastModified.has(category)) {
        categoryLastModified.set(category, null);
      }
    }
  }

  for (const anime of publicAnime) add(getAnimeCanonicalUrl(anime), getLastModified(anime));
  for (const anime of publicUpcoming) add(upcomingAnimeUrl(anime.slug), getLastModified(anime));

  for (const [name, lastModified] of [...categoryLastModified.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    add(categoryUrl(name), lastModified);
  }

  for (const author of publicAuthors) {
    add(authorUrl(author.slug), getLastModified(author));
  }

  for (const event of liveEvents.filter(event =>
    event.publicationStatus === 'published' &&
    event.visibility === 'public' &&
    ['verified', 'admin_verified'].includes(event.verificationStatus || 'admin_verified') &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(event.slug || '') &&
    isPublicRecord(event)
  )) {
    add(liveEventUrl(event.slug), getLastModified(event));
  }

  for (const post of publicPosts) {
    add(articleUrl(post.slug), getLastModified(post));
  }

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    `${urls.join('\n')}\n` +
    '</urlset>'
  );
}
