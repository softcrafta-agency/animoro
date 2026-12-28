import { rankArticles } from './discovery-ranking.js';

export const ARTICLE_DISCOVERY_DEFINITIONS = Object.freeze({
  'best-anime-articles-2026': {
    title: 'Best Anime Articles 2026',
    description: 'Discover the best-quality published Animoro anime articles from 2026.',
    mode: 'best',
    eligibleYear: 2026,
  },
  'hidden-gems': {
    title: 'Hidden Gem Anime Articles',
    description: 'Browse editorially verified Animoro articles with useful, complete information and comparatively low exposure.',
    mode: 'hidden-gems',
  },
  'most-read-anime-articles': {
    title: 'Most Read Anime Articles',
    description: 'Explore the most-read published Animoro anime articles using actual article view analytics.',
    mode: 'most-read',
  },
  'trending-anime-articles': {
    title: 'Trending Anime Articles',
    description: 'Discover recently growing Animoro anime articles using recent and lifetime view performance.',
    mode: 'trending',
  },
});

function articleIdentity(post) {
  return typeof post?.slug === 'string' && post.slug.trim()
    ? `slug:${post.slug.trim().toLowerCase()}`
    : '';
}

function timestamp(value) {
  if (value?.toDate) value = value.toDate();
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function eventArticleIdentity(event) {
  if (typeof event?.articleSlug === 'string' && event.articleSlug.trim()) {
    return `slug:${event.articleSlug.trim().toLowerCase()}`;
  }
  if (typeof event?.pagePath === 'string') {
    const match = /^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(event.pagePath);
    if (match) return `slug:${match[1].toLowerCase()}`;
  }
  return '';
}

export function buildArticleDiscoveryModel({ posts, events, now = new Date(), mode, eligibleYear }) {
  const nowTimestamp = now instanceof Date ? now.getTime() : timestamp(now);
  if (!Number.isFinite(nowTimestamp) || nowTimestamp <= 0) {
    throw new RangeError('A valid article discovery time is required.');
  }
  const recentStart = nowTimestamp - 30 * 86400000;
  const previousStart = nowTimestamp - 60 * 86400000;
  const counts = new Map();
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.eventType !== 'page_view' || event?.isBot === true) continue;
    const eventTimestamp = timestamp(event.timestamp);
    if (!eventTimestamp) continue;
    const identity = eventArticleIdentity(event);
    if (!identity) continue;
    const bucket = counts.get(identity) || { lifetime: 0, recent: 0, previous: 0 };
    bucket.lifetime += 1;
    if (eventTimestamp >= recentStart && eventTimestamp < nowTimestamp) bucket.recent += 1;
    if (eventTimestamp >= previousStart && eventTimestamp < recentStart) bucket.previous += 1;
    counts.set(identity, bucket);
  }

  const enriched = (Array.isArray(posts) ? posts : []).map(post => {
    const identity = articleIdentity(post);
    const analytics = counts.get(identity) || { lifetime: 0, recent: 0, previous: 0 };
    const lifetimeViews = Number.isFinite(Number(post?.views))
      ? Math.max(Number(post.views), analytics.lifetime)
      : analytics.lifetime;
    const previousViews = analytics.previous;
    const viewGrowth = previousViews > 0
      ? ((analytics.recent - previousViews) / previousViews) * 100
      : analytics.recent > 0
        ? 100
        : 0;
    return {
      ...post,
      views: lifetimeViews,
      recentViews: analytics.recent,
      viewGrowth,
    };
  });

  return rankArticles(enriched, {
    mode,
    now,
    eligibleYear,
  });
}
