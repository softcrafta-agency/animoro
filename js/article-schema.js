import { getArticleCategories, normalizeArticleKeywords } from './article-editor-fields.js';
import { getArticleSeo } from './article-seo.js';

export const ARTICLE_SCHEMA_TYPES = ['NewsArticle', 'Article', 'BlogPosting'];

export function normalizeArticleSchema(post = {}, canonicalUrl = '') {
  const configured = post.articleSchema && typeof post.articleSchema === 'object'
    ? post.articleSchema
    : {};
  const seoMetadata = post.seo && typeof post.seo === 'object' ? post.seo : {};
  const seo = getArticleSeo(post);
  const authorName = typeof configured.authorName === 'string' && configured.authorName.trim()
    ? configured.authorName.trim()
    : (typeof post.authorName === 'string' ? post.authorName.trim() : '');
  const headline = typeof configured.headline === 'string' && configured.headline.trim()
    ? configured.headline.trim()
    : (typeof post.title === 'string' ? post.title.trim() : 'Animoro Article');
  const description = typeof configured.description === 'string' && configured.description.trim()
    ? configured.description.trim()
    : seo.description;
  const imageUrl = typeof configured.imageUrl === 'string' && configured.imageUrl.trim()
    ? configured.imageUrl.trim()
    : (typeof post.coverImage === 'string' ? post.coverImage.trim() : '');
  const type = ARTICLE_SCHEMA_TYPES.includes(configured.schemaType || seoMetadata.schemaType)
    ? (configured.schemaType || seoMetadata.schemaType)
    : 'BlogPosting';

  return {
    schemaType: type,
    headline,
    description,
    imageUrl,
    authorName,
    publisherName: typeof configured.publisherName === 'string' && configured.publisherName.trim()
      ? configured.publisherName.trim()
      : 'Animoro',
    publisherLogoUrl: typeof configured.publisherLogoUrl === 'string' && configured.publisherLogoUrl.trim()
      ? configured.publisherLogoUrl.trim()
      : 'https://www.animoro.in/animoro-logo-circle.png',
    datePublished: typeof configured.datePublished === 'string' && configured.datePublished.trim()
      ? configured.datePublished.trim()
      : '',
    dateModified: typeof configured.dateModified === 'string' && configured.dateModified.trim()
      ? configured.dateModified.trim()
      : '',
    articleSection: typeof configured.articleSection === 'string' && configured.articleSection.trim()
      ? configured.articleSection.trim()
      : getArticleCategories(post).join(', '),
    keywords: typeof configured.keywords === 'string'
      ? normalizeArticleKeywords(configured.keywords).join(', ')
      : normalizeArticleKeywords([
          ...(Array.isArray(post.tags) ? post.tags : []),
          ...getArticleCategories(post),
        ]).join(', '),
    mainEntity: typeof configured.mainEntity === 'string'
      ? configured.mainEntity.trim()
      : '',
    canonicalUrl: typeof configured.canonicalUrl === 'string' && configured.canonicalUrl.trim()
      ? configured.canonicalUrl.trim()
      : canonicalUrl,
  };
}

export function isValidIsoDateTime(value) {
  if (!value) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && /^[0-9]{4}-[0-9]{2}-[0-9]{2}(?:T.*)?$/.test(value);
}

export function validateArticleSchema(schema, canonicalUrl) {
  const warnings = [];
  if (!schema.headline) warnings.push('Missing headline');
  if (!schema.description) warnings.push('Missing description');
  if (!schema.imageUrl) warnings.push('Missing image URL');
  if (!schema.authorName) warnings.push('Missing author');
  if (!schema.publisherName) warnings.push('Missing publisher name');
  if (!schema.publisherLogoUrl) warnings.push('Missing publisher logo URL');
  if (!schema.canonicalUrl) warnings.push('Missing canonical URL');
  if (schema.canonicalUrl && schema.canonicalUrl !== canonicalUrl) {
    warnings.push('Canonical URL does not match the article route');
  }
  if (schema.datePublished && !isValidIsoDateTime(schema.datePublished)) {
    warnings.push('Invalid datePublished format');
  }
  if (schema.dateModified && !isValidIsoDateTime(schema.dateModified)) {
    warnings.push('Invalid dateModified format');
  }
  if (!ARTICLE_SCHEMA_TYPES.includes(schema.schemaType)) {
    warnings.push('Invalid Article schema type');
  }
  try {
    if (schema.imageUrl) {
      const url = new URL(schema.imageUrl);
      if (!['http:', 'https:'].includes(url.protocol)) warnings.push('Image URL must be absolute');
    } else {
      warnings.push('Image URL must be absolute');
    }
  } catch {
    warnings.push('Image URL must be absolute');
  }
  try {
    if (schema.canonicalUrl) new URL(schema.canonicalUrl);
  } catch {
    warnings.push('Canonical URL is invalid');
  }
  return warnings;
}
