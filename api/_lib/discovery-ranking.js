export const DISCOVERY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const ARTICLE_MODES = new Set([
  'best',
  'hidden-gems',
  'most-read',
  'trending',
  'guides',
  'explainers',
]);

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, minimum = 0, maximum = 100) {
  return Math.max(minimum, Math.min(maximum, finiteNumber(value)));
}

function timestamp(value) {
  if (value?.toDate) value = value.toDate();
  if (value instanceof Date) return value.getTime();
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function text(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function articleCategories(article) {
  const categories = [
    ...(Array.isArray(article?.categories) ? article.categories : []),
    ...(Array.isArray(article?.category) ? article.category : [article?.category]),
  ];
  return new Set(categories.map(text).filter(Boolean));
}

function uniqueArticleIdentity(article) {
  return text(article?.slug) ? `slug:${text(article.slug)}` : '';
}

function normalizeViews(posts) {
  const maximum = posts.reduce((max, article) =>
    Math.max(max, finiteNumber(article?.views)), 0);
  return maximum > 0 ? maximum : 1;
}

export function getDiscoveryCacheKey(system, collectionId) {
  const normalizedSystem = text(system);
  const normalizedId = text(collectionId).replace(/[^a-z0-9_-]+/g, '-');
  if (!['anime', 'article'].includes(normalizedSystem) || !normalizedId) {
    throw new RangeError('A discovery system and collection ID are required.');
  }
  return `discovery_${normalizedSystem}_${normalizedId}`;
}

export function isDiscoveryCacheFresh(cache, now = Date.now(), ttlMs = DISCOVERY_CACHE_TTL_MS) {
  const fetchedAt = timestamp(cache?.fetchedAt);
  const ttl = finiteNumber(ttlMs, DISCOVERY_CACHE_TTL_MS);
  return Array.isArray(cache?.items) &&
    cache.items.length > 0 &&
    fetchedAt > 0 &&
    finiteNumber(now) - fetchedAt < Math.max(0, ttl);
}

export function rankArticles(
  articles,
  {
    mode = 'best',
    now = new Date(),
    eligibleYear,
    weights = {},
    editorialOverrides = new Map(),
  } = {},
) {
  if (!ARTICLE_MODES.has(mode)) throw new RangeError(`Unknown article discovery mode: ${mode}`);

  const nowTimestamp = now instanceof Date ? now.getTime() : timestamp(now);
  if (!Number.isFinite(nowTimestamp) || nowTimestamp <= 0) {
    throw new RangeError('A valid discovery ranking time is required.');
  }

  const published = (Array.isArray(articles) ? articles : []).filter(article =>
    article?.status === 'published' &&
    !article.deleted &&
    !article.isDeleted &&
    !article.isPrivate &&
    !article.private &&
    uniqueArticleIdentity(article)
  );

  const seen = new Set();
  const unique = published.filter(article => {
    const identity = uniqueArticleIdentity(article);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
  const viewMaximum = normalizeViews(unique);
  const defaultWeights = {
    quality: 30,
    completeness: 15,
    accuracy: 15,
    freshness: 10,
    lifetimeViews: 20,
    recentViews: 10,
    impressions: 5,
    ctr: 5,
  };
  const resolvedWeights = { ...defaultWeights, ...weights };

  function getEditorialOverride(article) {
    const identity = uniqueArticleIdentity(article);
    const override = editorialOverrides instanceof Map
      ? editorialOverrides.get(identity) || editorialOverrides.get(article.slug)
      : editorialOverrides?.[identity] || editorialOverrides?.[article.slug];
    return override && typeof override === 'object' ? override : {};
  }

  function articleScore(article) {
    const override = getEditorialOverride(article);
    if (override.excluded === true) return null;
    if (finiteNumber(override.manualRank) > 0) {
      return {
        article,
        score: 1000 - finiteNumber(override.manualRank),
        reason: 'Editorial rank override',
      };
    }
    if (override.included === true) {
      return {
        article,
        score: 900,
        reason: 'Editorially selected',
      };
    }

    const publishedAt = timestamp(article.publishedAt || article.createdAt);
    const ageDays = publishedAt > 0
      ? Math.max(0, (nowTimestamp - publishedAt) / 86400000)
      : 365;
    const freshness = publishedAt > 0
      ? clamp(100 * Math.exp(-ageDays / 180))
      : 0;
    const lifetimeViews = finiteNumber(article.views);
    const recentViews = finiteNumber(article.recentViews);
    const viewAgeNorm = ageDays > 0 ? lifetimeViews / (1 + ageDays) : lifetimeViews;
    const lowExposure = viewAgeNorm / (1 + viewAgeNorm);
    const ctr = finiteNumber(article.ctr);
    const impressions = finiteNumber(article.impressions);
    const viewGrowth = finiteNumber(article.viewGrowth);

    const quality = clamp(article.qualityScore);
    const completeness = clamp(article.completenessScore);
    const accuracy = clamp(article.accuracyScore);
    const editorialVerified = article.editorialVerified === true ? 100 : 0;

    let score = 0;
    let reason = '';
    if (mode === 'hidden-gems') {
      if (article.editorialVerified !== true || quality < 60 || completeness < 60) return null;
      score =
        quality * 0.35 +
        completeness * 0.25 +
        accuracy * 0.15 +
        editorialVerified * 0.10 +
        (100 - clamp(lifetimeViews / viewMaximum * 100)) * 0.15 +
        lowExposure * 5;
      reason = 'Quality and low comparative exposure';
    } else if (mode === 'most-read') {
      score = lifetimeViews;
      reason = 'Lifetime consented article views';
    } else if (mode === 'trending') {
      score =
        recentViews * 0.45 +
        viewGrowth * 0.25 +
        clamp(impressions / 100) * 0.15 +
        ctr * 0.15 +
        freshness * 0.10;
      reason = 'Recent performance and search growth';
    } else if (mode === 'guides') {
      const categories = articleCategories(article);
      if (!categories.has('guides') && !categories.has('guide')) return null;
      score =
        quality * resolvedWeights.quality +
        completeness * resolvedWeights.completeness +
        accuracy * resolvedWeights.accuracy +
        freshness * resolvedWeights.freshness +
        clamp(lifetimeViews / viewMaximum * 100) * resolvedWeights.lifetimeViews;
      reason = 'Educational usefulness and quality';
    } else if (mode === 'explainers') {
      const categories = articleCategories(article);
      if (!categories.has('explainer') && !categories.has('explainers')) return null;
      score =
        quality * resolvedWeights.quality +
        completeness * resolvedWeights.completeness +
        accuracy * resolvedWeights.accuracy +
        freshness * resolvedWeights.freshness +
        clamp(lifetimeViews / viewMaximum * 100) * resolvedWeights.lifetimeViews;
      reason = 'Explanation quality and completeness';
    } else {
      const rankingYear = Number.isInteger(Number(eligibleYear))
        ? Number(eligibleYear)
        : new Date(nowTimestamp).getUTCFullYear();
      const publicationYear = publishedAt > 0 ? new Date(publishedAt).getUTCFullYear() : 0;
      if (publicationYear !== rankingYear) return null;
      score =
        quality * resolvedWeights.quality +
        completeness * resolvedWeights.completeness +
        accuracy * resolvedWeights.accuracy +
        editorialVerified * 0.05 +
        freshness * resolvedWeights.freshness +
        clamp(lifetimeViews / viewMaximum * 100) * resolvedWeights.lifetimeViews +
        recentViews * resolvedWeights.recentViews +
        clamp(impressions / 100) * resolvedWeights.impressions +
        ctr * resolvedWeights.ctr;
      reason = 'Quality, freshness, and measured performance';
    }
    return { article, score, reason };
  }

  return unique
    .map(articleScore)
    .filter(Boolean)
    .sort((left, right) =>
      right.score - left.score ||
      text(left.article.title).localeCompare(text(right.article.title), 'en', { sensitivity: 'base' }) ||
      uniqueArticleIdentity(left.article).localeCompare(uniqueArticleIdentity(right.article))
    )
    .map((entry, index) => ({
      ...entry.article,
      discoveryScore: Number(entry.score.toFixed(4)),
      discoveryRank: index + 1,
      discoveryReason: entry.reason,
    }));
}
