export const ARTICLE_SEARCH_INTENTS = [
  'informational',
  'commercial',
  'transactional',
  'navigational',
];

export function isValidArticleCategory(value, registeredCategories, legacyCategory = '') {
  return typeof value === 'string' &&
    value.length > 0 &&
    (registeredCategories.includes(value) || value === legacyCategory);
}

export function normalizeArticleCategories(values) {
  const categories = Array.isArray(values) ? values : [values];
  const seen = new Set();
  return categories
    .filter(value => typeof value === 'string')
    .map(value => value.trim())
    .filter(value => {
      const normalized = value.toLowerCase();
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
}

export function getArticleCategories(post) {
  const legacyCategories = Array.isArray(post?.category) ? post.category : [post?.category];
  return normalizeArticleCategories([
    ...(Array.isArray(post?.categories) ? post.categories : []),
    ...legacyCategories,
  ]);
}

export function isValidArticleCategories(values, registeredCategories, savedCategories = []) {
  const categories = normalizeArticleCategories(values);
  const saved = new Set(normalizeArticleCategories(savedCategories));
  return categories.length > 0 &&
    categories.every(category => registeredCategories.includes(category) || saved.has(category));
}

export function hasExternalArticleSourceLink(content) {
  const links = String(content || '').matchAll(/<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1[^>]*>/gi);
  for (const [, , href] of links) {
    try {
      const url = new URL(href, 'https://www.animoro.in');
      const isAnimoroDomain = url.hostname === 'animoro.in' || url.hostname.endsWith('.animoro.in');
      if (url.protocol === 'https:' && !isAnimoroDomain) return true;
    } catch {
      continue;
    }
  }
  return false;
}

export function requiresExternalArticleSource({
  categories = [],
  status,
  originalPostStatus = 'draft',
  originalPostCategories = [],
}) {
  const isNews = values => normalizeArticleCategories(values)
    .some(value => value.toLowerCase() === 'anime news');
  return isNews(categories) && (
    status === 'scheduled' ||
    (status === 'published' &&
      (originalPostStatus !== 'published' || !isNews(originalPostCategories)))
  );
}

export function getArticlePostRuleViolations(data, { isCreate = false } = {}) {
  const violations = [];
  data = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const has = key => Object.prototype.hasOwnProperty.call(data, key);
  const checkString = (key, { min = 0, max, required = false } = {}) => {
    if (!has(key)) {
      if (required) violations.push(`${key} is required.`);
      return;
    }
    const value = data[key];
    if (typeof value !== 'string' || value.length < min ||
        (max !== undefined && value.length > max)) {
      violations.push(`${key} must be a string${min > 0 ? ' with at least one character' : ''}${max !== undefined ? ` no longer than ${max} characters` : ''}.`);
    }
  };
  const checkOptionalType = (key, predicate, expected) => {
    if (has(key) && !predicate(data[key])) violations.push(`${key} must be ${expected}.`);
  };

  checkString('title', { min: 1, max: 200, required: true });
  checkString('slug', { min: 1, max: 200, required: true });
  checkString('content', { min: 1, required: true });
  if (typeof data.content === 'string' && /data:image\//i.test(data.content)) {
    violations.push('content must not contain inline data:image content.');
  }
  checkString('category', { max: 100, required: true });
  if (!has('status') || !['draft', 'published'].includes(data.status)) {
    violations.push('status must be draft or published.');
  }
  checkString('excerpt', { max: 1000 });
  checkString('coverImage', { max: 2000 });
  if (typeof data.coverImage === 'string' && /^data:image\//i.test(data.coverImage)) {
    violations.push('coverImage must not be a Base64 data:image URL.');
  }
  checkOptionalType('tags', Array.isArray, 'an array');
  checkOptionalType('featured', value => typeof value === 'boolean', 'a boolean');
  checkOptionalType('featuredOrder', value => typeof value === 'number', 'a number');
  checkOptionalType('views', value => typeof value === 'number', 'a number');
  checkString('authorId', { min: isCreate ? 1 : 0, max: 128, required: isCreate });
  checkString('authorSlug', { min: isCreate ? 1 : 0, max: 100, required: isCreate });
  checkString('authorUid', { max: 128 });
  checkString('authorEmail', { max: 200 });
  checkString('authorName', { min: isCreate ? 1 : 0, max: 100, required: isCreate });

  if (has('seo')) {
    const seo = data.seo;
    if (!seo || typeof seo !== 'object' || Array.isArray(seo)) {
      violations.push('seo must be an object.');
    } else {
      for (const [key, max] of [
        ['metaTitle', 200],
        ['metaDescription', 1000],
        ['focusKeyword', 200],
        ['canonicalUrl', 2048],
        ['ogTitle', 200],
        ['ogDescription', 1000],
        ['ogImage', 2048],
        ['twitterTitle', 200],
        ['twitterDescription', 1000],
        ['twitterImage', 2048],
      ]) {
        if (Object.prototype.hasOwnProperty.call(seo, key) &&
            (typeof seo[key] !== 'string' || seo[key].length > max)) {
          violations.push(`seo.${key} must be a string no longer than ${max} characters.`);
        }
      }
      if (Object.prototype.hasOwnProperty.call(seo, 'secondaryKeywords') &&
          !Array.isArray(seo.secondaryKeywords)) {
        violations.push('seo.secondaryKeywords must be an array.');
      }
      if (Object.prototype.hasOwnProperty.call(seo, 'robots') &&
          !['index,follow', 'noindex,follow', 'index,nofollow', 'noindex,nofollow'].includes(seo.robots)) {
        violations.push('seo.robots must be a supported robots directive.');
      }
      if (Object.prototype.hasOwnProperty.call(seo, 'schemaType') &&
          !['NewsArticle', 'Article', 'BlogPosting'].includes(seo.schemaType)) {
        violations.push('seo.schemaType must be NewsArticle, Article, or BlogPosting.');
      }
    }
  }

  return violations;
}

export function isValidSearchIntent(value) {
  return ARTICLE_SEARCH_INTENTS.includes(value);
}

export function isValidFeaturedOrder(value) {
  return value !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0;
}

export function normalizeArticleTags(values) {
  const seen = new Set();
  return values
    .filter(value => typeof value === 'string')
    .map(value => value.trim().replace(/^#/, '').trim())
    .filter(value => {
      const normalized = value.toLowerCase();
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
}

export function normalizeArticleKeywords(values) {
  const items = Array.isArray(values) ? values : [values];
  const seen = new Set();

  return items
    .flatMap(value => {
      if (typeof value !== 'string') return [];
      return value.split(/[,\r\n]+/);
    })
    .map(value => value.trim().replace(/\s+/g, ' '))
    .filter(value => {
      const normalized = value.toLowerCase();
      if (!normalized || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    });
}

export function getArticleKeywordFields(primaryKeyword, secondaryKeywordInput) {
  const primary = String(primaryKeyword ?? '').trim().replace(/\s+/g, ' ');
  const secondaryKeywords = normalizeArticleKeywords(secondaryKeywordInput);

  return {
    primaryKeyword: primary,
    secondaryKeywords,
    keywords: normalizeArticleKeywords([primary, ...secondaryKeywords]),
    relatedKeywords: secondaryKeywords,
  };
}

export function getArticleSecondaryKeywords(post) {
  const primaryKeyword = normalizeArticleKeywords([
    post?.primaryKeyword || post?.focusKeyword || '',
  ])[0]?.toLocaleLowerCase();

  for (const candidate of [
    post?.secondaryKeywords,
    post?.keywords,
    post?.relatedKeywords,
  ]) {
    const keywords = normalizeArticleKeywords(candidate)
      .filter(keyword => keyword.toLocaleLowerCase() !== primaryKeyword);
    if (keywords.length) return keywords;
  }

  return [];
}

function normalizeKeywordCoverageText(value) {
  return String(value ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:#\d+|#x[\da-f]+|[a-z][\da-z]+);/gi, ' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function includesKeywordPhrase(text, keyword) {
  const phrase = normalizeKeywordCoverageText(keyword);
  return Boolean(phrase && ` ${text} `.includes(` ${phrase} `));
}

export function getArticleKeywordCoverage(keywords, content) {
  const html = String(content ?? '');
  const contentText = normalizeKeywordCoverageText(html);
  const headingText = [...html.matchAll(/<h[2-6]\b[^>]*>([\s\S]*?)<\/h[2-6]\s*>/gi)]
    .map(match => normalizeKeywordCoverageText(match[1]))
    .join(' ');

  return normalizeArticleKeywords(keywords).map(keyword => ({
    keyword,
    inContent: includesKeywordPhrase(contentText, keyword),
    inHeading: includesKeywordPhrase(headingText, keyword),
  }));
}
