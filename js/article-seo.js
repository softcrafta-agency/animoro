const MAX_DESCRIPTION_LENGTH = 160;

function getNonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function decodeHtmlEntities(value) {
  return value.replace(/&(#(?:x[\da-f]+|\d+)|amp|lt|gt|quot|apos|nbsp);/gi, (entity, code) => {
    const namedEntities = {
      amp: '&',
      lt: '<',
      gt: '>',
      quot: '"',
      apos: "'",
      nbsp: ' ',
    };
    if (!code.startsWith('#')) return namedEntities[code.toLowerCase()] || entity;

    const numericValue = code[1].toLowerCase() === 'x'
      ? Number.parseInt(code.slice(2), 16)
      : Number.parseInt(code.slice(1), 10);
    try {
      return numericValue > 0 && numericValue <= 0x10ffff
        ? String.fromCodePoint(numericValue)
        : ' ';
    } catch {
      return ' ';
    }
  });
}

function getArticleText(content) {
  return decodeHtmlEntities(String(content ?? '')
    .replace(/<(script|style|iframe|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' '))
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function limitDescription(value) {
  if (value.length <= MAX_DESCRIPTION_LENGTH) return value;
  const shortened = value.slice(0, MAX_DESCRIPTION_LENGTH - 1);
  const lastSpace = shortened.lastIndexOf(' ');
  return `${(lastSpace > 0 ? shortened.slice(0, lastSpace) : shortened).trimEnd()}…`;
}

export function getArticleSeo(post) {
  const nested = post?.seo && typeof post.seo === 'object' ? post.seo : {};
  const title = getNonEmptyString(nested.metaTitle) ||
    getNonEmptyString(post?.seoTitle) ||
    getNonEmptyString(post?.title) ||
    'Animoro Article';
  const description = getNonEmptyString(nested.metaDescription) ||
    getNonEmptyString(post?.seoDescription) ||
    limitDescription(getNonEmptyString(post?.excerpt) || getArticleText(post?.content)) ||
    `Read ${getNonEmptyString(post?.title) || 'this article'} on Animoro.`;

  return { title, description };
}

export function getArticleSeoMetadata(post = {}, canonicalUrl = '') {
  const nested = post?.seo && typeof post.seo === 'object' ? post.seo : {};
  const seo = getArticleSeo(post);
  const image = getNonEmptyString(nested.ogImage) ||
    getNonEmptyString(post?.coverImage);
  const robots = getNonEmptyString(nested.robots) ||
    getNonEmptyString(post?.robots) ||
    'index,follow';

  return {
    metaTitle: getNonEmptyString(nested.metaTitle) || getNonEmptyString(post?.seoTitle) || seo.title,
    metaDescription: getNonEmptyString(nested.metaDescription) || getNonEmptyString(post?.seoDescription) || seo.description,
    focusKeyword: getNonEmptyString(nested.focusKeyword) || getNonEmptyString(post?.primaryKeyword) || getNonEmptyString(post?.focusKeyword),
    secondaryKeywords: Array.isArray(nested.secondaryKeywords)
      ? nested.secondaryKeywords.filter(value => typeof value === 'string' && value.trim()).map(value => value.trim())
      : (Array.isArray(post?.secondaryKeywords) ? post.secondaryKeywords : []),
    canonicalUrl: getNonEmptyString(nested.canonicalUrl) || getNonEmptyString(post?.canonicalUrl) || canonicalUrl,
    robots,
    ogTitle: getNonEmptyString(nested.ogTitle) || getNonEmptyString(post?.ogTitle) || seo.title,
    ogDescription: getNonEmptyString(nested.ogDescription) || getNonEmptyString(post?.ogDescription) || seo.description,
    ogImage: getNonEmptyString(nested.ogImage) || getNonEmptyString(post?.ogImage) || image,
    twitterTitle: getNonEmptyString(nested.twitterTitle) || getNonEmptyString(post?.twitterTitle) || seo.title,
    twitterDescription: getNonEmptyString(nested.twitterDescription) || getNonEmptyString(post?.twitterDescription) || seo.description,
    twitterImage: getNonEmptyString(nested.twitterImage) || getNonEmptyString(post?.twitterImage) || image,
    schemaType: getNonEmptyString(nested.schemaType) || getNonEmptyString(post?.schemaType) || 'BlogPosting',
  };
}

export function validateArticleSeoMetadata(metadata = {}) {
  const warnings = [];
  if (metadata.metaTitle && metadata.metaTitle.length > 60) {
    warnings.push('SEO title is longer than 60 characters');
  }
  if (metadata.metaDescription && metadata.metaDescription.length > 160) {
    warnings.push('Meta description is longer than 160 characters');
  }
  if (!['index,follow', 'noindex,follow', 'index,nofollow', 'noindex,nofollow'].includes(metadata.robots)) {
    warnings.push('Invalid robots directive');
  }
  if (metadata.canonicalUrl) {
    try {
      const url = new URL(metadata.canonicalUrl);
      if (!['http:', 'https:'].includes(url.protocol)) warnings.push('Canonical URL must use HTTP or HTTPS');
    } catch {
      warnings.push('Canonical URL is invalid');
    }
  }
  for (const [label, value] of [
    ['OG image', metadata.ogImage],
    ['Twitter image', metadata.twitterImage],
  ]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol)) warnings.push(`${label} must use HTTP or HTTPS`);
    } catch {
      warnings.push(`${label} URL is invalid`);
    }
  }
  return warnings;
}
