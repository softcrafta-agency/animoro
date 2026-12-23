import { FieldValue } from 'firebase-admin/firestore';
import { normalizeArticleSlug } from '../../js/article-url.js';

export const APPROVAL_STATUSES = new Set(['pending_review', 'draft']);

export function canApproveNewsArticle(article) {
  return Boolean(article && APPROVAL_STATUSES.has(article.status));
}

export function parseScheduledPublication(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

export function createNewsRevision(article, editor = {}, action = 'edit') {
  const snapshot = article && typeof article === 'object' ? article : {};
  return {
    action,
    editorUid: typeof editor.uid === 'string' ? editor.uid : '',
    editorEmail: typeof editor.email === 'string' ? editor.email : '',
    previous: {
      title: snapshot.title || '',
      slug: snapshot.slug || '',
      excerpt: snapshot.excerpt || '',
      content: snapshot.content || '',
      category: snapshot.category || 'Anime News',
      coverImage: snapshot.coverImage || '',
      sources: Array.isArray(snapshot.sources) ? snapshot.sources : [],
      seo: snapshot.seo && typeof snapshot.seo === 'object' ? snapshot.seo : {},
      status: snapshot.status || 'draft',
      scheduledAt: snapshot.scheduledAt || null,
    },
  };
}

export function sanitizeNewsArticleEdit(body) {
  if (!body || typeof body !== 'object') return null;
  const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
  const seo = body.seo && typeof body.seo === 'object' ? body.seo : {};
  return {
    title: text(body.title, 200),
    excerpt: text(body.excerpt, 1000),
    content: text(body.content, 100_000),
    category: text(body.category || 'Anime News', 100),
    coverImage: text(body.coverImage, 2048),
    sources: Array.isArray(body.sources)
      ? body.sources.slice(0, 30).map(source => ({
        name: text(source?.name, 200),
        url: text(source?.url, 2048),
        reliability: text(source?.reliability, 50),
      })).filter(source => source.name && source.url)
      : undefined,
    seo: {
      title: text(seo.title, 200),
      metaDescription: text(seo.metaDescription, 1000),
      focusKeywords: Array.isArray(seo.focusKeywords) ? seo.focusKeywords.slice(0, 12).map(item => text(item, 200)).filter(Boolean) : [],
      relatedKeywords: Array.isArray(seo.relatedKeywords) ? seo.relatedKeywords.slice(0, 20).map(item => text(item, 200)).filter(Boolean) : [],
      imageAltText: text(seo.imageAltText, 500),
      newsArticleSchema: seo.newsArticleSchema && typeof seo.newsArticleSchema === 'object' ? seo.newsArticleSchema : null,
    },
  };
}

export function buildPublishedPost(article, edit, slug, reviewer) {
  const canonicalUrl = `https://www.animoro.in/blog/${slug}`;
  const now = new Date().toISOString();
  const seo = edit.seo || {};
  const schema = seo.newsArticleSchema && typeof seo.newsArticleSchema === 'object'
    ? seo.newsArticleSchema
    : { '@context': 'https://schema.org', '@type': 'NewsArticle' };
  const animeTitle = edit.animeTitle || article.anilist?.title?.english || article.anilist?.title?.romaji || '';
  const animeSlug = animeTitle ? normalizeArticleSlug(animeTitle) : '';
  return {
    title: edit.title,
    slug,
    excerpt: edit.excerpt,
    content: edit.content,
    category: edit.category,
    categories: [edit.category],
    tags: [...(seo.focusKeywords || []), ...(seo.relatedKeywords || [])].slice(0, 20),
    status: 'published',
    authorName: 'Animoro Editorial',
    authorId: 'animoro-editorial',
    authorSlug: 'animoro-editorial',
    authorUid: reviewer.uid,
    authorEmail: reviewer.email || '',
    coverImage: edit.coverImage || '',
    sources: edit.sources || article.sources || [],
    newsAutomation: true,
    newsArticleId: article.id,
    animeTitle,
    animeSlug,
    seoTitle: seo.title || edit.title,
    seoDescription: seo.metaDescription || edit.excerpt,
    seo: {
      metaTitle: seo.title || edit.title,
      metaDescription: seo.metaDescription || edit.excerpt,
      focusKeyword: (seo.focusKeywords || [])[0] || '',
      secondaryKeywords: seo.relatedKeywords || [],
      canonicalUrl,
      robots: 'index,follow',
      ogTitle: seo.title || edit.title,
      ogDescription: seo.metaDescription || edit.excerpt,
      ogImage: edit.coverImage || '',
      twitterTitle: seo.title || edit.title,
      twitterDescription: seo.metaDescription || edit.excerpt,
      twitterImage: edit.coverImage || '',
      schemaType: 'NewsArticle',
    },
    articleSchema: {
      ...schema,
      '@context': schema['@context'] || 'https://schema.org',
      '@type': 'NewsArticle',
      headline: edit.title,
      description: seo.metaDescription || edit.excerpt,
      datePublished: now,
      dateModified: now,
      canonicalUrl,
    },
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    publishedAt: FieldValue.serverTimestamp(),
    views: 0,
  };
}

export async function findAvailableNewsSlug(firestore, title) {
  const base = normalizeArticleSlug(title);
  const snapshot = await firestore.collection('posts').get();
  const existing = new Set(snapshot.docs.map(doc => doc.data()?.slug).filter(Boolean));
  if (!existing.has(base)) return base;
  let suffix = 2;
  let candidate;
  do {
    const suffixText = `-${suffix}`;
    candidate = `${base.slice(0, 200 - suffixText.length).replace(/-+$/g, '')}${suffixText}`;
    suffix += 1;
  } while (existing.has(candidate));
  return candidate;
}
