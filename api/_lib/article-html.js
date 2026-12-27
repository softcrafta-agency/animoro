import sanitizeHtml from 'sanitize-html';
import { ARTICLE_SITE_ORIGIN, getArticlePath, isValidArticleSlug } from '../../js/article-url.js';
import { getArticleSeo } from '../../js/article-seo.js';
import { getAnimePath, isValidAnimeSlug } from '../../js/anime-url.js';
import { getArticleCategories } from '../../js/article-editor-fields.js';
import { normalizeArticleSchema } from '../../js/article-schema.js';
import { formatAuthorDisplayName } from '../../js/author-data.js';
import { getArticleSeoMetadata } from '../../js/article-seo.js';

export const SITE_ORIGIN = ARTICLE_SITE_ORIGIN;

const ARTICLE_CONTENT_TAGS = [
  'a', 'b', 'blockquote', 'br', 'caption', 'code', 'del', 'div', 'em',
  'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'iframe', 'img',
  'ins', 'li', 'ol', 'p', 'pre', 's', 'section', 'span', 'strong', 'sub', 'sup',
  'table', 'tbody', 'td', 'th', 'thead', 'tr', 'u', 'ul',
];

const ARTICLE_CONTENT_ATTRIBUTES = {
  '*': ['class', 'style'],
  a: ['href', 'name', 'rel', 'target', 'title'],
  figure: ['class'],
  h1: ['id'],
  h2: ['id'],
  h3: ['id'],
  h4: ['id'],
  h5: ['id'],
  h6: ['id'],
  img: ['alt', 'decoding', 'height', 'loading', 'src', 'width'],
  iframe: ['allow', 'allowfullscreen', 'height', 'loading', 'referrerpolicy', 'src', 'title', 'width'],
  td: ['colspan', 'rowspan'],
  th: ['colspan', 'rowspan'],
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function toIsoDateTime(value) {
  if (value == null) return null;

  try {
    const date = typeof value.toDate === 'function'
      ? value.toDate()
      : value instanceof Date
        ? value
        : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  } catch {
    return null;
  }
}

function getSafeImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return '';

  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function getSafeCoverSource(value) {
  const imageUrl = getSafeImageUrl(value);
  if (imageUrl) return imageUrl;
  if (typeof value !== 'string' || value.length > 1_200_000) return '';
  return /^data:image\/(?:webp|png|jpeg);base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/i.test(value)
    ? value
    : '';
}

function formatDate(value) {
  const dateTime = toIsoDateTime(value);
  if (!dateTime) return '';
  return new Date(dateTime).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function getReadingTime(content) {
  const text = content
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:#\d+|#x[\da-f]+|[a-z]+);/gi, ' ')
    .trim();
  const wordCount = text ? text.split(/\s+/).length : 0;
  return Math.max(1, Math.ceil(wordCount / 200));
}

function getPublishedDate(post) {
  return post.publishedAt || null;
}

function getModifiedDate(post, publishedDate) {
  const updatedAt = toIsoDateTime(post.updatedAt);
  if (!updatedAt) return null;
  const publishedAt = toIsoDateTime(publishedDate);
  return !publishedAt || Date.parse(updatedAt) > Date.parse(publishedAt)
    ? updatedAt
    : null;
}

function getArticleMetadata(post, canonicalUrl, publisherLogoUrl) {
  const { title, description } = getArticleSeo(post);
  const seoMetadata = getArticleSeoMetadata(post, canonicalUrl);
  const image = getSafeImageUrl(seoMetadata.ogImage) || getSafeImageUrl(post.coverImage);
  const twitterImage = getSafeImageUrl(seoMetadata.twitterImage) || image;
  const finalTitle = seoMetadata.metaTitle || title;
  const finalDescription = seoMetadata.metaDescription || description;
  const robots = seoMetadata.robots === 'noindex,follow' ||
    seoMetadata.robots === 'noindex,nofollow'
    ? seoMetadata.robots
    : seoMetadata.robots;
  const datePublished = toIsoDateTime(getPublishedDate(post));
  const dateModified = getModifiedDate(post, getPublishedDate(post));
  const authorName = typeof post.authorName === 'string' && post.authorName.trim()
    ? post.authorName.trim()
    : '';
  const authorSlug = typeof post.authorSlug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.authorSlug)
    ? post.authorSlug
    : '';
  const authorProfileUrl = authorSlug
    ? new URL(`/author/${encodeURIComponent(authorSlug)}`, SITE_ORIGIN).toString()
    : '';
  const authorImage = getSafeImageUrl(post.authorProfileImage);
  const authorRole = typeof post.authorRole === 'string' ? post.authorRole.trim() : '';
  const authorBio = typeof post.authorBio === 'string' ? post.authorBio.trim() : '';
  const authorSocialUrl = getSafeImageUrl(post.authorSocialUrl);
  const configuredSchema = normalizeArticleSchema(post, canonicalUrl);
  const configuredPublished = toIsoDateTime(configuredSchema.datePublished);
  const configuredModified = toIsoDateTime(configuredSchema.dateModified);
  const finalDatePublished = configuredPublished || datePublished;
  const finalDateModified = configuredModified || dateModified;
  const schema = {
    '@context': 'https://schema.org',
    '@type': configuredSchema.schemaType,
    headline: configuredSchema.headline,
    description: configuredSchema.description,
    url: canonicalUrl,
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
    publisher: {
      '@type': 'Organization',
      '@id': `${SITE_ORIGIN}/#organization`,
      name: configuredSchema.publisherName,
      url: `${SITE_ORIGIN}/`,
      logo: {
        '@type': 'ImageObject',
        url: configuredSchema.publisherLogoUrl || publisherLogoUrl,
      },
    },
    ...(authorName ? {
      author: authorName.toLowerCase() === 'animoro'
        ? { '@id': `${SITE_ORIGIN}/#organization` }
        : {
          '@type': 'Person',
          name: authorName,
          ...(authorProfileUrl ? { '@id': `${authorProfileUrl}#person`, url: authorProfileUrl } : {}),
          ...(authorImage ? { image: authorImage } : {}),
          ...(authorRole ? { jobTitle: authorRole } : {}),
          ...(authorBio ? { description: authorBio } : {}),
          ...(authorSocialUrl ? { sameAs: [authorSocialUrl] } : {}),
        },
    } : {}),
    ...(configuredSchema.imageUrl && getSafeImageUrl(configuredSchema.imageUrl)
      ? { image: [getSafeImageUrl(configuredSchema.imageUrl)] }
      : image ? { image: [image] } : {}),
    ...(finalDatePublished ? { datePublished: finalDatePublished } : {}),
    ...(finalDateModified ? { dateModified: finalDateModified } : {}),
    ...(configuredSchema.articleSection
      ? { articleSection: configuredSchema.articleSection.split(',').map(value => value.trim()).filter(Boolean) }
      : getArticleCategories(post).length ? { articleSection: getArticleCategories(post) } : {}),
    ...(configuredSchema.keywords ? { keywords: configuredSchema.keywords } : {}),
  };

  const breadcrumbs = [
    { name: 'Home', item: `${SITE_ORIGIN}/` },
    { name: 'Articles', item: `${SITE_ORIGIN}/blogs.html` },
  ];
  for (const category of getArticleCategories(post)) {
    breadcrumbs.push({
      name: category,
      item: `${SITE_ORIGIN}/category.html?category=${encodeURIComponent(category)}`,
    });
  }
  breadcrumbs.push({ name: String(post.title || title), item: canonicalUrl });

  return {
    title: finalTitle,
    description: finalDescription,
    image,
    datePublished,
    dateModified,
    authorName,
    metadataHtml: [
      `<title>${escapeHtml(finalTitle)} — Animoro</title>`,
      `<meta name="description" content="${escapeHtml(finalDescription)}" />`,
      `<meta name="robots" content="${escapeHtml(robots)}" />`,
      '<meta property="og:site_name" content="Animoro" />',
      '<meta property="og:type" content="article" />',
      `<meta property="og:title" content="${escapeHtml(seoMetadata.ogTitle || finalTitle)}" />`,
      `<meta property="og:description" content="${escapeHtml(seoMetadata.ogDescription || finalDescription)}" />`,
      `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
      ...(datePublished ? [`<meta property="article:published_time" content="${escapeHtml(datePublished)}" />`] : []),
      ...(dateModified ? [`<meta property="article:modified_time" content="${escapeHtml(dateModified)}" />`] : []),
      ...(image ? [
        `<meta property="og:image" content="${escapeHtml(image)}" />`,
        `<meta property="og:image:alt" content="${escapeHtml(post.coverImageAlt && post.coverImageAlt.trim() ? post.coverImageAlt.trim() : `${post.title || title} article cover`)}" />`,
      ] : []),
      `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}" />`,
      `<meta name="twitter:title" content="${escapeHtml(seoMetadata.twitterTitle || finalTitle)}" />`,
      `<meta name="twitter:description" content="${escapeHtml(seoMetadata.twitterDescription || finalDescription)}" />`,
      ...(twitterImage ? [
        `<meta name="twitter:image" content="${escapeHtml(twitterImage)}" />`,
        `<meta name="twitter:image:alt" content="${escapeHtml(post.coverImageAlt && post.coverImageAlt.trim() ? post.coverImageAlt.trim() : `${post.title || title} article cover`)}" />`,
      ] : []),
      `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    ].join('\n  '),
    structuredData: [
      schema,
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbs.map((item, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: item.name,
          item: item.item,
        })),
      },
    ],
  };
}

export function sanitizeArticleContent(value, fallbackAlt = 'Article image') {
  const defaultAlt = typeof fallbackAlt === 'string' && fallbackAlt.trim()
    ? fallbackAlt.trim()
    : 'Article image';
  return sanitizeHtml(typeof value === 'string' ? value : '', {
    allowedTags: ARTICLE_CONTENT_TAGS,
    allowedAttributes: ARTICLE_CONTENT_ATTRIBUTES,
    transformTags: {
      h1: 'h2',
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowedIframeHostnames: ['www.youtube-nocookie.com', 'www.youtube.com'],
    allowedStyles: {
      '*': {
        'font-size': [/^(?:(?:12|14|16|18|20|24|28|32|36)px|1\.1rem)$/],
        color: [/^(?:#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})|rgba?\(\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\s*,\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\s*,\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i],
        'background-color': [/^(?:#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})|rgba?\(\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\s*,\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\s*,\s*(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i],
        'text-align': [/^(?:left|center|right|justify)$/],
      },
    },
    allowProtocolRelative: false,
    exclusiveFilter: frame => (frame.tag === 'img' && !frame.attribs.src) ||
      (frame.tag === 'iframe' && !/^https:\/\/(?:www\.youtube-nocookie\.com|www\.youtube\.com)\/embed\/[A-Za-z0-9_-]{6,20}\/?$/i.test(frame.attribs.src || '')),
    transformTags: {
      a: (tagName, attributes) => ({
        tagName,
        attribs: {
          ...attributes,
          ...(attributes.target === '_blank'
            ? { rel: 'noopener noreferrer' }
            : {}),
        },
      }),
      img: (tagName, attributes) => ({
        tagName,
        attribs: {
          ...attributes,
          alt: Object.prototype.hasOwnProperty.call(attributes, 'alt')
            ? attributes.alt
            : defaultAlt,
          width: /^\d{1,4}$/.test(attributes.width || '') ? attributes.width : '800',
          height: /^\d{1,4}$/.test(attributes.height || '') ? attributes.height : '450',
          loading: 'lazy',
          decoding: 'async',
        },
      }),
      h1: (tagName, attributes) => ({
        tagName: 'h2',
        attribs: attributes,
      }),
      iframe: (tagName, attributes) => ({
        tagName,
        attribs: {
          ...attributes,
          src: /^https:\/\/(?:www\.youtube-nocookie\.com|www\.youtube\.com)\/embed\/[A-Za-z0-9_-]{6,20}\/?$/i.test(attributes.src || '')
            ? attributes.src.replace('www.youtube.com', 'www.youtube-nocookie.com')
            : '',
          loading: 'lazy',
          referrerpolicy: 'strict-origin-when-cross-origin',
          allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
          allowfullscreen: '',
        },
      }),
    },
  });
}

function renderBreadcrumbs(post) {
  const crumbs = [
    '<li><a href="/">Home</a></li>',
    '<li><a href="/blogs.html">Articles</a></li>',
  ];
  getArticleCategories(post).forEach(category => {
    crumbs.push(
      `<li><a href="/category.html?category=${encodeURIComponent(category)}">${escapeHtml(category)}</a></li>`
    );
  });
  crumbs.push(`<li aria-current="page">${escapeHtml(post.title || 'Article')}</li>`);
  return `<nav aria-label="Breadcrumb" class="article-breadcrumbs"><ol>${crumbs.join('')}</ol></nav>`;
}

function renderArticleBody(post, canonicalUrl, relatedPosts, currentId) {
  const categories = getArticleCategories(post);
  const publishedDate = getPublishedDate(post);
  const dateTime = toIsoDateTime(publishedDate);
  const visibleDate = formatDate(publishedDate);
  const modifiedDate = getModifiedDate(post, publishedDate);
  const visibleModifiedDate = formatDate(modifiedDate);
  const title = String(post.title || 'Untitled Article');
  const articleSlug = typeof post.slug === 'string' && post.slug.trim()
    ? post.slug.trim()
    : String(post.id || currentId || '');
  const authorName = formatAuthorDisplayName(post.authorName);
  const authorSlug = typeof post.authorSlug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.authorSlug)
    ? post.authorSlug
    : '';
  const coverImage = getSafeCoverSource(post.coverImage);
  const coverImageAlt = typeof post.coverImageAlt === 'string' && post.coverImageAlt.trim()
    ? post.coverImageAlt.trim()
    : `${title} article cover`;
  const coverImageCaption = typeof post.coverImageCaption === 'string' && post.coverImageCaption.trim()
    ? post.coverImageCaption.trim()
    : typeof post.coverCaption === 'string' && post.coverCaption.trim()
      ? post.coverCaption.trim()
      : '';
  const articleContent = sanitizeArticleContent(post.content, title);
  const readingTime = getReadingTime(articleContent);
  const bookmarkAttributes = `data-article-slug="${escapeHtml(articleSlug)}" data-article-title="${escapeHtml(title)}" data-article-url="${escapeHtml(canonicalUrl)}"`;
  const tags = Array.isArray(post.tags)
    ? post.tags
      .filter(tag => typeof tag === 'string' && tag.trim())
      .map(tag => `<span class="tag-chip">#${escapeHtml(tag.trim())}</span>`)
      .join('')
    : '';
  const animeLink = isValidAnimeSlug(post.animeSlug)
    ? `<a href="${escapeHtml(getAnimePath({ slug: post.animeSlug }))}" class="badge-category">${escapeHtml(post.animeTitle || 'Anime')}</a>`
    : '';
  const relatedHtml = renderRelatedArticles(relatedPosts, currentId);

  return `<header class="article-header${coverImage ? ' has-cover' : ''}">
      <div class="article-intro-copy">
        ${renderBreadcrumbs(post)}
        <div class="article-header-meta">
          ${categories.map(category => `<a href="/category.html?category=${encodeURIComponent(category)}" class="badge-category">${escapeHtml(category)}</a>`).join('')}
          ${animeLink}
        </div>
        <h1 class="article-page-title">${escapeHtml(title)}</h1>
        ${post.excerpt ? `<p class="article-excerpt-lead">${escapeHtml(post.excerpt)}</p>` : ''}
      </div>
      ${coverImage ? `<figure class="article-featured-media">
        <div class="article-cover-wrap"><img class="article-cover-img" src="${escapeHtml(coverImage)}" alt="${escapeHtml(coverImageAlt)}" width="1600" height="900" loading="eager" fetchpriority="high" decoding="async" referrerpolicy="no-referrer" /></div>
        ${coverImageCaption ? `<figcaption>${escapeHtml(coverImageCaption)}</figcaption>` : ''}
      </figure>` : ''}
      <div class="article-info-row">
        ${authorName ? `<div class="article-author-bar">
          <div class="article-author-details">
            ${getSafeImageUrl(post.authorProfileImage)
      ? `<img class="article-author-avatar-lg" src="${escapeHtml(getSafeImageUrl(post.authorProfileImage))}" alt="${escapeHtml(authorName)}" width="40" height="40" loading="lazy" decoding="async" />`
      : `<div class="article-author-avatar-lg" aria-hidden="true">${escapeHtml(authorName.charAt(0).toUpperCase())}</div>`}
            <span class="article-author-byline">Written by ${authorSlug
    ? `<a href="/author/${encodeURIComponent(authorSlug)}" class="article-author-name">${escapeHtml(authorName)}</a>`
    : `<span class="article-author-name">${escapeHtml(authorName)}</span>`}</span>
          </div>
        </div>` : ''}
        <div class="article-info-meta">
          ${visibleDate ? `<span class="article-published-date">Published <time datetime="${escapeHtml(dateTime)}">${escapeHtml(visibleDate)}</time></span>` : ''}
          ${visibleModifiedDate ? `<span class="article-updated-date">Updated <time datetime="${escapeHtml(modifiedDate)}">${escapeHtml(visibleModifiedDate)}</time></span>` : ''}
          <span class="article-reading-time">${readingTime} min read</span>
        </div>
        <div class="article-actions">
          <button class="article-action-btn" type="button" aria-label="Save article" aria-pressed="false" data-article-library-action="saved" ${bookmarkAttributes}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"></path></svg><span data-article-action-label>Save</span>
          </button>
          <button class="article-action-btn" type="button" aria-label="Add to Read Later" aria-pressed="false" data-article-library-action="readLater" ${bookmarkAttributes}>
            <span data-article-action-label>Read Later</span>
          </button>
          <button class="article-action-btn" type="button" aria-label="Add to favourites" aria-pressed="false" data-article-library-action="favorite" ${bookmarkAttributes}>
            <span data-article-action-label>Favourite</span>
          </button>
          <button class="article-action-btn" type="button" data-share-article data-article-title="${escapeHtml(title)}" data-article-url="${escapeHtml(canonicalUrl)}" aria-label="Share article">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><path d="m8.6 10.6 6.8-4.2m-6.8 7 6.8 4.2"></path></svg><span>Share</span>
          </button>
        </div>
        <p class="article-action-status" id="articleActionStatus" data-article-action-status role="status" aria-live="polite" hidden></p>
      </div>
    </header>
    <div class="article-reading-progress" role="progressbar" aria-label="Article reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="0% read">
      <span class="article-reading-progress-label">Reading progress</span>
      <span class="article-reading-progress-value">0%</span>
      <div class="article-reading-progress-track"><span></span></div>
    </div>
    <div class="article-reading-layout" id="articleReadingLayout">
      <div class="article-content-container" id="articleBody">
        ${articleContent}
        ${tags ? `<div class="article-tags-wrap"><span class="article-tags-label">Topics</span>${tags}</div>` : ''}
      </div>
    </div>
    ${renderAuthorInformation(post)}
    ${relatedHtml}
    <footer class="article-footer">
      <a class="article-back-link" href="/blogs.html">Back to Articles</a>
      <div class="article-footer-actions" aria-label="Share or save this article">
        <a class="share-btn" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&amp;url=${encodeURIComponent(canonicalUrl)}" target="_blank" rel="noopener noreferrer">Share on X</a>
        <a class="share-btn" href="https://reddit.com/submit?url=${encodeURIComponent(canonicalUrl)}&amp;title=${encodeURIComponent(title)}" target="_blank" rel="noopener noreferrer">Reddit</a>
        <button class="share-btn" id="copyShareBtn" type="button" aria-label="Copy article link" data-article-url="${escapeHtml(canonicalUrl)}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span id="copyBtnText">Copy link</span>
        </button>
        <button class="share-btn" type="button" aria-label="Save article" aria-pressed="false" data-article-library-action="saved" ${bookmarkAttributes}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"></path></svg><span data-article-action-label>Save</span>
        </button>
      </div>
    </footer>`;
}

function renderAuthorInformation(post) {
  const name = formatAuthorDisplayName(post.authorName);
  if (!name) return '';
  const slug = typeof post.authorSlug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.authorSlug)
    ? post.authorSlug
    : '';
  const image = getSafeImageUrl(post.authorProfileImage);
  const role = typeof post.authorRole === 'string' ? post.authorRole.trim() : '';
  const bio = typeof post.authorBio === 'string' ? post.authorBio.trim() : '';
  const socialUrl = getSafeImageUrl(post.authorSocialUrl);

  return `<section class="article-author-profile" aria-labelledby="articleAuthorHeading">
    <div class="article-author-profile-image">${image
      ? `<img src="${escapeHtml(image)}" alt="" width="72" height="72" loading="lazy" decoding="async" />`
      : `<span aria-hidden="true">${escapeHtml(name.charAt(0).toUpperCase())}</span>`}</div>
    <div class="article-author-profile-copy">
      <p class="article-author-role">About the author</p>
      <h2 id="articleAuthorHeading">${slug
    ? `<a href="/author/${encodeURIComponent(slug)}">${escapeHtml(name)}</a>`
    : escapeHtml(name)}</h2>
      ${role ? `<p class="article-author-role">${escapeHtml(role)}</p>` : ''}
      ${bio ? `<p>${escapeHtml(bio)}</p>` : ''}
      ${socialUrl ? `<a href="${escapeHtml(socialUrl)}" rel="noopener noreferrer">Social profile</a>` : ''}
    </div>
  </section>`;
}

function renderRelatedArticles(posts, currentId) {
  if (!Array.isArray(posts) || posts.length === 0) return '';

  const seenSlugs = new Set();
  const cards = posts
    .filter(post => {
      if (post.id === currentId ||
          post.status !== 'published' ||
          !isValidArticleSlug(post.slug) ||
          typeof post.title !== 'string' ||
          !post.title.trim() ||
          seenSlugs.has(post.slug)) {
        return false;
      }
      seenSlugs.add(post.slug);
      return true;
    })
    .slice(0, 4)
    .map(post => {
      const path = getArticlePath(post);
      const title = post.title.trim();
      const image = getSafeCoverSource(post.coverImage);
      const publishedDate = getPublishedDate(post);
      const dateTime = toIsoDateTime(publishedDate);
      const visibleDate = formatDate(publishedDate);
      const category = getArticleCategories(post)[0];
      const readingTime = getReadingTime(sanitizeArticleContent(post.content, title));
      return `<a class="article-related-card${image ? '' : ' article-related-card-no-image'}" href="${escapeHtml(path)}">
        ${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(title)} article cover" width="800" height="450" loading="lazy" decoding="async" />` : ''}
        <span class="article-related-copy">
          ${category ? `<span class="article-related-category">${escapeHtml(category)}</span>` : ''}
          <span class="article-related-title">${escapeHtml(title)}</span>
          <span class="article-related-meta">
            ${visibleDate ? `<time datetime="${escapeHtml(dateTime)}">${escapeHtml(visibleDate)}</time>` : ''}
            <span>${readingTime} min read</span>
          </span>
        </span>
      </a>`;
    })
    .join('');

  return cards
    ? `<section class="article-related-section" id="articleRelatedSection" aria-labelledby="articleRelatedHeading">
        <h2 id="articleRelatedHeading">You May Also Like</h2>
        <div class="article-related-grid" id="relatedArticlesContainer">${cards}</div>
      </section>`
    : '';
}

function createClientArticleData(id, canonicalUrl) {
  return escapeJson({ id, canonicalUrl });
}

function replaceMarker(template, marker, content) {
  const firstIndex = template.indexOf(marker);
  if (firstIndex < 0 || template.indexOf(marker, firstIndex + marker.length) >= 0) {
    throw new Error(`Expected exactly one ${marker} marker in the article template.`);
  }
  return template.replace(marker, content);
}

export function renderArticleDocument(template, article, relatedPosts = []) {
  const post = article.post || article;
  const id = article.id || post.id || '';
  if (!isValidArticleSlug(post.slug)) {
    throw new Error('Cannot render a public article without a valid stored slug.');
  }
  const canonicalUrl = new URL(getArticlePath(post), `${SITE_ORIGIN}/`).toString();
  const publisherLogoUrl = new URL('/animoro-logo-circle.png', `${SITE_ORIGIN}/`).toString();
  const metadata = getArticleMetadata(post, canonicalUrl, publisherLogoUrl);

  let html = replaceMarker(template, '<!-- ARTICLE_SEO_METADATA -->', metadata.metadataHtml);
  html = replaceMarker(
    html,
    '<!-- ARTICLE_STRUCTURED_DATA -->',
    metadata.structuredData
      .map((item, index) => `<script id="${index === 0 ? 'articleJsonLd' : 'articleBreadcrumbJsonLd'}" type="application/ld+json">${escapeJson(item)}</script>`)
      .join('\n  ')
  );
  html = replaceMarker(html, '<!-- ARTICLE_BODY -->', renderArticleBody(post, canonicalUrl, relatedPosts, id));
  html = replaceMarker(
    html,
    '<!-- ARTICLE_CLIENT_DATA -->',
    `<script id="serverRenderedArticleData" type="application/json">${createClientArticleData(id, canonicalUrl)}</script>`
  );
  return html;
}
