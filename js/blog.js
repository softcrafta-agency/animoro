import { formatDate, setupMobileNav } from './ui.js';
import {
  getArticlePath,
  getArticleSlug,
  getCanonicalArticleUrl,
  isValidArticleSlug,
  normalizeArticleSlug
} from './article-url.js';
import { getAnimePath, isValidAnimeSlug } from './anime-url.js';
import { sanitizeArticleEditorHtml } from './article-content.js';
import { getArticleSeo, getArticleSeoMetadata } from './article-seo.js';
import { shouldSkipPublicArticleView } from './article-view-policy.js';
import { trackArticlePageView } from './visitor-analytics.js';
import { getArticleCategories } from './article-editor-fields.js';
import { formatAuthorDisplayName } from './author-data.js';

const VISITOR_ID_KEY = 'animoro_visitor_id';
const THEME_STORAGE_KEY = 'animoro-theme';
const ARTICLE_BOOKMARKS_STORAGE_KEY = 'animoro_article_bookmarks';
const VIEW_COOLDOWN_MS = 24 * 60 * 60 * 1000;
let firestoreRuntimePromise = null;

function getFirestoreRuntime() {
  if (!firestoreRuntimePromise) {
    firestoreRuntimePromise = Promise.all([
      import('firebase/firestore'),
      import('./firebase-init.js'),
      import('./auth-init.js'),
    ]).then(([firestore, firebase, authModule]) => ({
      ...firebase,
      auth: authModule.auth,
      collection: firestore.collection,
      doc: firestore.doc,
      getDoc: firestore.getDoc,
      getDocFromServer: firestore.getDocFromServer,
      getDocs: firestore.getDocs,
      limit: firestore.limit,
      orderBy: firestore.orderBy,
      query: firestore.query,
      runTransaction: firestore.runTransaction,
      serverTimestamp: firestore.serverTimestamp,
      where: firestore.where,
    }));
  }
  return firestoreRuntimePromise;
}

function getPreferredTheme() {
  try {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      return savedTheme;
    }
  } catch (error) {
    console.warn('Unable to read saved theme preference:', error);
  }

  return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyThemePreference(theme) {
  const nextTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', nextTheme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
  } catch (error) {
    console.warn('Unable to save theme preference:', error);
  }
  const toggle = document.querySelector('[data-theme-toggle]');
  if (toggle) {
    toggle.textContent = nextTheme === 'light' ? '☾' : '☀';
    toggle.setAttribute('aria-label', nextTheme === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
  }
}

function initThemeToggle() {
  const toggle = document.querySelector('[data-theme-toggle]');
  if (!toggle) return;
  const initialTheme = document.documentElement.getAttribute('data-theme') || getPreferredTheme();
  applyThemePreference(initialTheme);
  toggle.addEventListener('click', () => {
    const currentTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    applyThemePreference(currentTheme === 'light' ? 'dark' : 'light');
  });
}

function generateVisitorId() {
  const buffer = new Uint8Array(16);
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    window.crypto.getRandomValues(buffer);
  } else {
    for (let index = 0; index < buffer.length; index += 1) {
      buffer[index] = Math.floor(Math.random() * 256);
    }
  }

  const hex = Array.from(buffer, byte => byte.toString(16).padStart(2, '0')).join('');
  return `animoro_visitor_${hex}`;
}

function getOrCreateVisitorId() {
  const existingId = localStorage.getItem(VISITOR_ID_KEY);
  if (existingId && /^animoro_visitor_[a-f0-9]+$/i.test(existingId)) {
    return existingId;
  }

  const nextId = generateVisitorId();
  localStorage.setItem(VISITOR_ID_KEY, nextId);
  return nextId;
}

function getSafeViews(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function isPublicArticlePage() {
  const pathname = window.location.pathname.toLowerCase();
  return pathname === '/blog.html' || pathname.startsWith('/blog.html/') ||
    pathname.startsWith('/blog/');
}

function isPreviewRequest() {
  const params = new URLSearchParams(window.location.search);
  return params.has('preview') || params.get('mode') === 'preview' || params.has('adminPreview');
}

async function shouldSkipPublicViewTracking() {
  const isPublicArticle = isPublicArticlePage();
  const isPreview = isPreviewRequest();
  const hasAdminMarker = Boolean(localStorage.getItem('animoro_admin_user'));
  if (shouldSkipPublicArticleView({
    isPublicArticlePage: isPublicArticle,
    isPreviewRequest: isPreview,
    hasAdminMarker,
    isAdmin: false,
  })) {
    return true;
  }

  try {
    const isAdmin = await isVerifiedAdminUser();
    return shouldSkipPublicArticleView({
      isPublicArticlePage: isPublicArticle,
      isPreviewRequest: isPreview,
      hasAdminMarker,
      isAdmin,
    });
  } catch (error) {
    console.warn('Unable to verify admin status for article view check:', error);
    return true;
  }
}

async function isVerifiedAdminUser() {
  const { auth, db, doc, getDocFromServer } = await getFirestoreRuntime();
  if (!auth) return false;

  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) return false;
  if (!db) throw new Error('Firestore is unavailable while verifying article preview access.');

  const adminSnapshot = await getDocFromServer(doc(db, 'admins', user.uid));
  return adminSnapshot.exists() && adminSnapshot.data()?.role === 'admin';
}

async function initBlogPage() {
  setupMobileNav();
  initThemeToggle();

  const renderedDataElement = document.getElementById('serverRenderedArticleData');
  if (renderedDataElement) {
    try {
      const renderedData = JSON.parse(renderedDataElement.textContent || '');
      if (renderedData?.id && renderedData?.canonicalUrl) {
        await hydrateServerRenderedArticle(renderedData);
        return;
      }
      throw new Error('Server-rendered article data was incomplete.');
    } catch (error) {
      console.error('Could not initialize the server-rendered article.', error);
    }
  }

  const urlParams = new URLSearchParams(window.location.search);
  const articleId = urlParams.get('id');
  const requestedSlug = getRequestedSlug();

  const mainContainer = document.getElementById('blogArticleContainer');
  if (!mainContainer) return;

  if (!articleId && !requestedSlug) {
    window.location.replace('/404.html');
    return;
  }

  let runtime;
  try {
    runtime = await getFirestoreRuntime();
  } catch (error) {
    console.error('Could not load Firebase for this article.', error);
    renderArticleError(mainContainer, "Unable to load article. Please check your network connection.");
    return;
  }
  const { db, isConfigured, handleFirestoreError } = runtime;
  if (!isConfigured || !db) {
    renderArticleError(mainContainer, "Firebase is not configured yet. Connect Firebase in Settings to load this article.");
    return;
  }

  try {
    const { collection, doc, getDoc, getDocs, limit, query, where } = runtime;
    let postSnap;
    if (requestedSlug) {
      const postQuery = query(
        collection(db, 'posts'),
        where('status', '==', 'published'),
        where('slug', '==', requestedSlug),
        limit(1)
      );
      const matchingPosts = await getDocs(postQuery);
      postSnap = matchingPosts.docs[0] || null;
    } else {
      postSnap = await getDoc(doc(db, 'posts', articleId));
    }

    if (!postSnap || !postSnap.exists()) {
      window.location.replace('/404.html');
      return;
    }

    const post = postSnap.data();
    const postId = postSnap.id;
    let isDraftPreview = false;

    // Draft previews are available only to authenticated administrators.
    if (post.status !== 'published') {
      let isAdmin = false;
      try {
        isAdmin = await isVerifiedAdminUser();
      } catch (error) {
        console.warn('Unable to verify admin status for article preview:', error);
      }
      if (!isAdmin) {
        renderArticleError(mainContainer, "This article is currently saved as a draft and is not public.");
        return;
      }
      isDraftPreview = true;
    }

    let slug = getArticleSlug(post);
    let shouldCanonicalizeLegacyUrl = true;
    if (!requestedSlug && !isValidArticleSlug(post.slug)) {
      const legacySlug = await resolveLegacyArticleSlug(articleId, post.title);
      slug = legacySlug.slug;
      shouldCanonicalizeLegacyUrl = legacySlug.persisted;
    }
    const articlePath = getArticlePath({ ...post, slug });
    const canonicalUrl = getCanonicalArticleUrl({ ...post, slug });

    if (!isDraftPreview && shouldCanonicalizeLegacyUrl &&
        (window.location.pathname !== articlePath || urlParams.has('id'))) {
      window.location.replace(articlePath);
      return;
    }

    // Update dynamic SEO tags
    updateSeoTags(post, canonicalUrl);

    // Render article contents
    renderArticle(mainContainer, post, canonicalUrl);

    // Record a single unique public view per anonymous browser visitor per article.
    void recordCooldownArticleView(postId);

    // Load related articles
    void loadRelatedArticles(post, postId);

  } catch (error) {
    handleFirestoreError(error, requestedSlug ? 'list' : 'get', requestedSlug ? 'posts' : `posts/${articleId}`);
    renderArticleError(mainContainer, "Unable to load article. Please check your network connection.");
  }
}

async function hydrateServerRenderedArticle({ id, canonicalUrl }) {
  const container = document.getElementById('blogArticleContainer');
  if (!container) return;

  enhanceArticleLayout(container);

  const coverImage = container.querySelector('.article-cover-img');
  if (coverImage) {
    coverImage.addEventListener('error', () => {
      renderCoverImageFallback(coverImage.closest('.article-cover-wrap'));
    }, { once: true });
  }
  container.querySelectorAll('.article-content-container img').forEach(image => {
    image.loading = 'lazy';
    image.decoding = 'async';
  });

  initArticleInteractions(container);

  void recordCooldownArticleView(id);
}

function getRequestedSlug() {
  const pathname = window.location.pathname;
  const prefix = ['/blog/', '/blog.html/'].find(candidate => pathname.startsWith(candidate));
  if (!prefix) return '';

  const encodedSlug = pathname.slice(prefix.length);
  if (!encodedSlug || encodedSlug.includes('/')) return '';

  try {
    const decodedSlug = decodeURIComponent(encodedSlug);
    if (decodedSlug.includes('/') || decodedSlug.includes('\\')) return '';
    return isValidArticleSlug(decodedSlug) ? decodedSlug : '';
  } catch (error) {
    console.warn('Invalid encoded article slug in URL:', error);
    return '';
  }
}

async function resolveLegacyArticleSlug(articleId, title) {
  try {
    const response = await fetch(`/api/article-slug?id=${encodeURIComponent(articleId)}`);
    if (!response.ok) {
      throw new Error(`Article slug migration returned HTTP ${response.status}.`);
    }

    const result = await response.json();
    if (typeof result.slug !== 'string' || !result.slug) {
      throw new Error('Article slug migration returned an invalid slug.');
    }
    return { slug: result.slug, persisted: true };
  } catch (error) {
    console.error('Could not persist a slug for this legacy article:', error);
    return { slug: normalizeArticleSlug(title), persisted: false };
  }
}

/**
 * Atomically count one view per anonymous browser every 24 hours per article.
 */
async function recordCooldownArticleView(articleId) {
  if (!articleId) {
    return;
  }

  try {
    if (await shouldSkipPublicViewTracking()) {
      return;
    }

    trackArticlePageView({
      id: articleId,
      slug: getRequestedSlug(),
      canonicalUrl: getCanonicalArticleUrl({ slug: getRequestedSlug() }),
    });

    const { db, doc, runTransaction, serverTimestamp } = await getFirestoreRuntime();
    if (!db) return;
    const postRef = doc(db, 'posts', articleId);
    const visitorId = getOrCreateVisitorId();

    await runTransaction(db, async (transaction) => {
      const viewerRef = doc(db, 'posts', articleId, 'viewers', visitorId);
      const viewerSnap = await transaction.get(viewerRef);
      const previousView = viewerSnap.data()?.viewedAt?.toMillis?.() || 0;
      if (Date.now() - previousView < VIEW_COOLDOWN_MS) {
        return;
      }

      const postSnap = await transaction.get(postRef);
      const currentViews = getSafeViews(postSnap.data()?.views);
      const nextViews = currentViews + 1;

      const viewerData = { viewedAt: serverTimestamp() };
      if (viewerSnap.exists()) transaction.update(viewerRef, viewerData);
      else transaction.set(viewerRef, viewerData);
      transaction.update(postRef, {
        views: nextViews,
        lastViewedAt: serverTimestamp()
      });
    });
  } catch (error) {
    console.warn('Could not record public article view:', error);
  }
}

/**
 * Update Page Title & OpenGraph Meta Tags
 */
function updateSeoTags(post, canonicalUrl) {
  const { title, description } = getArticleSeo(post);
  const seoMetadata = getArticleSeoMetadata(post, canonicalUrl);
  const finalTitle = seoMetadata.metaTitle || title;
  const finalDescription = seoMetadata.metaDescription || description;
  document.title = `${finalTitle} — Animoro`;

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', finalDescription);

  setSingleMetaTag('name', 'robots', seoMetadata.robots);
  setSingleMetaTag('property', 'og:site_name', 'Animoro');

  setSingleMetaTag('property', 'og:type', 'article');
  setSingleMetaTag('property', 'og:title', seoMetadata.ogTitle || finalTitle);
  setSingleMetaTag('property', 'og:description', seoMetadata.ogDescription || finalDescription);
  setSingleMetaTag('property', 'og:url', canonicalUrl);
  const socialImage = seoMetadata.ogImage || post.coverImage;
  if (socialImage) {
    setSingleMetaTag('property', 'og:image', socialImage);
  }
  setSingleMetaTag('name', 'twitter:card', post.coverImage ? 'summary_large_image' : 'summary');
  setSingleMetaTag('name', 'twitter:title', seoMetadata.twitterTitle || finalTitle);
  setSingleMetaTag('name', 'twitter:description', seoMetadata.twitterDescription || finalDescription);
  const twitterImage = seoMetadata.twitterImage || socialImage;
  if (twitterImage) setSingleMetaTag('name', 'twitter:image', twitterImage);

  const canonicalLinks = [...document.querySelectorAll('link[rel~="canonical"]')];
  const canonicalLink = canonicalLinks.shift() || document.createElement('link');
  canonicalLink.rel = 'canonical';
  canonicalLink.href = canonicalUrl;
  if (!canonicalLink.isConnected) document.head.appendChild(canonicalLink);
  canonicalLinks.forEach(link => link.remove());
  setArticleStructuredData(post, canonicalUrl, title, description);
}

function setArticleStructuredData(post, canonicalUrl, title, description) {
  const datePublished = toIsoDateTime(post.publishedAt);
  const dateModified = toIsoDateTime(post.updatedAt);
  const image = getPublicImageUrl(post.coverImage);
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: title,
    description,
    url: canonicalUrl,
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
    publisher: {
      '@type': 'Organization',
      name: 'Animoro',
      url: 'https://www.animoro.in/'
    },
    ...(image ? { image: [image] } : {}),
    ...(post.authorName ? { author: { '@type': 'Person', name: post.authorName } } : {}),
    ...(datePublished ? { datePublished } : {}),
    ...(dateModified ? { dateModified } : {}),
  };
  let script = document.getElementById('articleJsonLd');
  if (!script) {
    script = document.createElement('script');
    script.id = 'articleJsonLd';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(schema).replace(/</g, '\\u003c');
}

function toIsoDateTime(value) {
  if (!value) return '';
  const date = typeof value.toDate === 'function' ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function getPublicImageUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function setSingleMetaTag(attribute, name, content) {
  const selector = `meta[${attribute}="${name}"]`;
  const tags = [...document.querySelectorAll(selector)];
  const meta = tags.shift() || document.createElement('meta');
  meta.setAttribute(attribute, name);
  meta.setAttribute('content', content);
  if (!meta.isConnected) document.head.appendChild(meta);
  tags.forEach(tag => tag.remove());
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCoverImageSource(value) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function renderCoverImageFallback(wrap) {
  if (!wrap) return;
  wrap.innerHTML = `
    <p style="padding: 24px; color: var(--text-muted); text-align: center; margin: 0;">
      Cover image could not be loaded. The saved URL may not be a direct image link or may block external websites.
    </p>
  `;
}

function getArticleReadingTime(content) {
  const text = document.createElement('div');
  text.innerHTML = content;
  const words = text.textContent.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

function renderArticleBreadcrumbs(post) {
  const categories = getArticleCategories(post);
  return `<nav aria-label="Breadcrumb" class="article-breadcrumbs"><ol>
    <li><a href="/">Home</a></li>
    <li><a href="/blogs.html">Articles</a></li>
    ${categories.map(category => `<li><a href="/category.html?category=${encodeURIComponent(category)}">${escapeHtml(category)}</a></li>`).join('')}
    <li aria-current="page">${escapeHtml(post.title || 'Article')}</li>
  </ol></nav>`;
}

function renderArticleActions(title, canonicalUrl, slug) {
  const attributes = `data-article-slug="${escapeHtml(slug)}" data-article-title="${escapeHtml(title)}" data-article-url="${escapeHtml(canonicalUrl)}"`;
  return `<div class="article-actions">
    <button class="article-action-btn article-bookmark-btn" type="button" aria-label="Save article" aria-pressed="false" data-article-bookmark ${attributes}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"></path></svg><span data-bookmark-label>Save</span>
    </button>
    <button class="article-action-btn" type="button" data-share-article data-article-title="${escapeHtml(title)}" data-article-url="${escapeHtml(canonicalUrl)}" aria-label="Share article">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><path d="m8.6 10.6 6.8-4.2m-6.8 7 6.8 4.2"></path></svg><span>Share</span>
    </button>
  </div>`;
}

function renderArticleFooter(title, canonicalUrl, slug) {
  const attributes = `data-article-slug="${escapeHtml(slug)}" data-article-title="${escapeHtml(title)}" data-article-url="${escapeHtml(canonicalUrl)}"`;
  return `<footer class="article-footer">
    <a class="article-back-link" href="/blogs.html">Back to Articles</a>
    <div class="article-footer-actions" aria-label="Share or save this article">
      <a class="share-btn" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(canonicalUrl)}" target="_blank" rel="noopener noreferrer">Share on X</a>
      <a class="share-btn" href="https://reddit.com/submit?url=${encodeURIComponent(canonicalUrl)}&title=${encodeURIComponent(title)}" target="_blank" rel="noopener noreferrer">Reddit</a>
      <button class="share-btn" id="copyShareBtn" type="button" aria-label="Copy article link" data-article-url="${escapeHtml(canonicalUrl)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg><span id="copyBtnText">Copy link</span>
      </button>
      <button class="share-btn article-bookmark-btn" type="button" aria-label="Save article" aria-pressed="false" data-article-bookmark ${attributes}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"></path></svg><span data-bookmark-label>Save</span>
      </button>
    </div>
  </footer>`;
}

function renderAuthorProfile(post) {
  const name = formatAuthorDisplayName(post.authorName);
  if (!name) return '';
  const slug = typeof post.authorSlug === 'string' &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.authorSlug) ? post.authorSlug : '';
  const image = getCoverImageSource(post.authorProfileImage);
  const nameMarkup = slug
    ? `<a href="/author/${encodeURIComponent(slug)}">${escapeHtml(name)}</a>`
    : escapeHtml(name);
  const bio = typeof post.authorBio === 'string' ? post.authorBio.trim() : '';
  const role = typeof post.authorRole === 'string' ? post.authorRole.trim() : '';
  return `<section class="article-author-profile" aria-labelledby="articleAuthorHeading">
    <div class="article-author-profile-image">${image
      ? `<img src="${escapeHtml(image)}" alt="" width="72" height="72" loading="lazy" decoding="async">`
      : `<span aria-hidden="true">${escapeHtml(name.charAt(0).toUpperCase())}</span>`}</div>
    <div class="article-author-profile-copy">
      <p class="article-author-role">About the author</p>
      <h2 id="articleAuthorHeading">${nameMarkup}</h2>
      ${role ? `<p class="article-author-role">${escapeHtml(role)}</p>` : ''}
      ${bio ? `<p>${escapeHtml(bio)}</p>` : ''}
    </div>
  </section>`;
}

function renderArticle(container, post, canonicalUrl) {
  const tagsHtml = (post.tags || []).map(t => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('');
  const currentUrl = canonicalUrl;
  const coverSource = getCoverImageSource(post.coverImage);
  const categories = getArticleCategories(post);
  const publishedDate = post.publishedAt;
  const isoPublishedDate = toIsoDateTime(publishedDate);
  const visiblePublishedDate = formatDate(publishedDate);
  const modifiedDate = toIsoDateTime(post.updatedAt);
  const visibleModifiedDate = modifiedDate &&
    (!isoPublishedDate || Date.parse(modifiedDate) > Date.parse(isoPublishedDate))
    ? formatDate(modifiedDate)
    : '';
  const authorName = formatAuthorDisplayName(post.authorName);
  const title = post.title || 'Untitled Article';
  const articleSlug = typeof post.slug === 'string' && post.slug.trim()
    ? post.slug.trim()
    : getArticleSlug(post);
  const coverImageAlt = typeof post.coverImageAlt === 'string' && post.coverImageAlt.trim()
    ? post.coverImageAlt.trim()
    : `${title} article cover`;
  const coverImageCaption = typeof post.coverImageCaption === 'string' && post.coverImageCaption.trim()
    ? post.coverImageCaption.trim()
    : typeof post.coverCaption === 'string' && post.coverCaption.trim()
      ? post.coverCaption.trim()
      : '';
  const articleContent = sanitizeArticleEditorHtml(post.content);
  const readingTime = getArticleReadingTime(articleContent);

  container.innerHTML = `
    <header class="article-header${coverSource ? ' has-cover' : ''}">
      <div class="article-intro-copy">
        ${renderArticleBreadcrumbs(post)}
        <div class="article-header-meta">
          ${categories.map(category => `<a href="/category.html?category=${encodeURIComponent(category)}" class="badge-category">${escapeHtml(category)}</a>`).join('')}
          ${isValidAnimeSlug(post.animeSlug) ? `
            <a href="${getAnimePath({ slug: post.animeSlug, title: post.animeTitle })}" class="badge-category">
              ${escapeHtml(post.animeTitle || 'Anime')}
            </a>
          ` : ''}
        </div>
        <h1 class="article-page-title">${escapeHtml(title)}</h1>
        ${post.excerpt ? `<p class="article-excerpt-lead">${escapeHtml(post.excerpt)}</p>` : ''}
      </div>
      ${coverSource ? `<figure class="article-featured-media">
        <div class="article-cover-wrap">
          <img class="article-cover-img" alt="${escapeHtml(coverImageAlt)}" width="1600" height="900" loading="eager" fetchpriority="high" decoding="async" referrerpolicy="no-referrer" />
        </div>
        ${coverImageCaption ? `<figcaption>${escapeHtml(coverImageCaption)}</figcaption>` : ''}
      </figure>` : ''}
      <div class="article-info-row">
        ${authorName ? `<div class="article-author-bar"><div class="article-author-details">
            ${getCoverImageSource(post.authorProfileImage)
              ? `<img class="article-author-avatar-lg" src="${escapeHtml(getCoverImageSource(post.authorProfileImage))}" alt="" width="40" height="40" loading="lazy">`
              : `<span class="article-author-avatar-lg" aria-hidden="true">${escapeHtml(authorName.charAt(0).toUpperCase())}</span>`}
            <span class="article-author-byline">By <span class="article-author-name">${typeof post.authorSlug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.authorSlug)
              ? `<a href="/author/${encodeURIComponent(post.authorSlug)}">${escapeHtml(authorName)}</a>`
              : escapeHtml(authorName)}</span></span>
          </div></div>` : ''}
        <div class="article-info-meta">
          ${visiblePublishedDate ? `<span class="article-published-date">Published <time${isoPublishedDate ? ` datetime="${escapeHtml(isoPublishedDate)}"` : ''}>${escapeHtml(visiblePublishedDate)}</time></span>` : ''}
          ${visibleModifiedDate ? `<span class="article-updated-date">Updated <time datetime="${escapeHtml(modifiedDate)}">${escapeHtml(visibleModifiedDate)}</time></span>` : ''}
          <span class="article-reading-time">${readingTime} min read</span>
        </div>
        ${renderArticleActions(title, currentUrl, articleSlug)}
        <p class="article-action-status" id="articleActionStatus" role="status" aria-live="polite" hidden></p>
      </div>
    </header>
    <div class="article-reading-progress" role="progressbar" aria-label="Article reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-valuetext="0% read">
      <span class="article-reading-progress-label">Reading progress</span>
      <span class="article-reading-progress-value">0%</span>
      <div class="article-reading-progress-track"><span></span></div>
    </div>
    <div class="article-reading-layout" id="articleReadingLayout">
      <div class="article-content-container" id="articleBody">${articleContent}
        ${tagsHtml ? `<div class="article-tags-wrap"><span class="article-tags-label">Topics</span>${tagsHtml}</div>` : ''}
      </div>
    </div>
    ${renderAuthorProfile(post)}
    <section class="article-related-section" id="articleRelatedSection" aria-labelledby="articleRelatedHeading" hidden>
      <h2 id="articleRelatedHeading">You May Also Like</h2>
      <div class="article-related-grid" id="relatedArticlesContainer"></div>
    </section>
    ${renderArticleFooter(title, currentUrl, articleSlug)}
  `;

  const coverImg = container.querySelector('.article-cover-img');
  if (coverImg) {
    coverImg.src = coverSource;
    coverImg.onerror = () => {
      const wrap = coverImg.closest('.article-cover-wrap');
      renderCoverImageFallback(wrap);
    };
  }

  container.querySelectorAll('.article-content-container img').forEach(image => {
    image.loading = 'lazy';
    image.decoding = 'async';
  });
  enhanceArticleLayout(container);
  initArticleInteractions(container);
}

function initArticleInteractions(container) {
  if (container.dataset.articleInteractionsReady === 'true') return;
  container.dataset.articleInteractionsReady = 'true';

  const status = container.querySelector('#articleActionStatus');
  const setStatus = message => {
    if (!status) return;
    status.textContent = message;
    status.hidden = !message;
  };
  const updateBookmarkButtons = saved => {
    container.querySelectorAll('[data-article-bookmark]').forEach(button => {
      button.setAttribute('aria-pressed', String(saved));
      button.setAttribute('aria-label', saved ? 'Remove article from saved articles' : 'Save article');
      const label = button.querySelector('[data-bookmark-label]');
      if (label) label.textContent = saved ? 'Saved' : 'Save';
    });
  };

  try {
    const storedValue = window.localStorage.getItem(ARTICLE_BOOKMARKS_STORAGE_KEY);
    const bookmarks = storedValue ? JSON.parse(storedValue) : [];
    if (!Array.isArray(bookmarks)) throw new TypeError('Saved article data is not a list.');
    const currentUrl = container.querySelector('[data-article-bookmark]')?.dataset.articleUrl;
    updateBookmarkButtons(bookmarks.some(bookmark => bookmark?.url === currentUrl));
  } catch (error) {
    console.error('Could not read Animoro article bookmarks:', error);
    setStatus('Saved articles are unavailable in this browser.');
  }

  container.querySelectorAll('[data-article-bookmark]').forEach(button => {
    button.addEventListener('click', () => {
      try {
        const storedValue = window.localStorage.getItem(ARTICLE_BOOKMARKS_STORAGE_KEY);
        const bookmarks = storedValue ? JSON.parse(storedValue) : [];
        if (!Array.isArray(bookmarks)) throw new TypeError('Saved article data is not a list.');
        const url = button.dataset.articleUrl;
        const existingIndex = bookmarks.findIndex(bookmark => bookmark?.url === url);
        const isSaved = existingIndex !== -1;
        if (isSaved) {
          bookmarks.splice(existingIndex, 1);
        } else {
          bookmarks.push({
            slug: button.dataset.articleSlug,
            title: button.dataset.articleTitle,
            url,
          });
        }
        window.localStorage.setItem(ARTICLE_BOOKMARKS_STORAGE_KEY, JSON.stringify(bookmarks));
        updateBookmarkButtons(!isSaved);
        setStatus(isSaved ? 'Removed from saved articles.' : 'Added to saved articles on this device.');
      } catch (error) {
        console.error('Could not update Animoro article bookmarks:', error);
        setStatus('Could not update saved articles. Check browser storage and try again.');
      }
    });
  });

  container.querySelectorAll('[data-share-article]').forEach(button => {
    button.addEventListener('click', async () => {
      const { articleTitle, articleUrl } = button.dataset;
      try {
        if (typeof navigator.share === 'function') {
          await navigator.share({ title: articleTitle, url: articleUrl });
          setStatus('Article shared.');
          return;
        }
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
        await navigator.clipboard.writeText(articleUrl);
        setStatus('Article link copied to clipboard.');
      } catch (error) {
        if (error?.name === 'AbortError') return;
        console.error('Could not share the article:', error);
        setStatus('Sharing is unavailable. Use the article link in your browser address bar.');
      }
    });
  });

  const copyButton = container.querySelector('#copyShareBtn');
  const copyButtonText = container.querySelector('#copyBtnText');
  if (copyButton && copyButtonText) {
    copyButton.addEventListener('click', async () => {
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable.');
        await navigator.clipboard.writeText(copyButton.dataset.articleUrl ||
          container.querySelector('[data-share-article]')?.dataset.articleUrl ||
          window.location.href);
        copyButtonText.textContent = 'Copied!';
        setStatus('Article link copied to clipboard.');
        window.setTimeout(() => { copyButtonText.textContent = 'Copy link'; }, 2500);
      } catch (error) {
        console.error('Could not copy the article link:', error);
        setStatus('Could not copy the link. Copy it from your browser address bar.');
      }
    });
  }
}

function enhanceArticleLayout(container) {
  const articleBody = container.querySelector('#articleBody');
  if (!articleBody || articleBody.dataset.editorialLayout === 'true') return;
  articleBody.dataset.editorialLayout = 'true';

  enhanceFaqSections(articleBody);
  const articleTitle = container.querySelector('.article-page-title')?.textContent.trim().toLocaleLowerCase();
  const headings = Array.from(articleBody.querySelectorAll('h2, h3, [role="heading"][aria-level="3"]'))
    .filter(heading => {
      const text = heading.textContent.trim();
      return text && text.toLocaleLowerCase() !== articleTitle;
    });
  if (headings.length) {
    const headingSet = new Set(headings);
    const usedIds = new Set(Array.from(document.querySelectorAll('[id]'))
      .filter(element => !headingSet.has(element))
      .map(element => element.id));
    const items = headings.map((heading, index) => {
      const text = heading.textContent.trim();
      const slug = text.toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `section-${index + 1}`;
      const existingId = /^[a-z0-9][a-z0-9_-]{0,79}$/i.test(heading.id) ? heading.id : '';
      const baseId = existingId && !usedIds.has(existingId) ? existingId : slug;
      let id = baseId;
      let suffix = 2;
      while (usedIds.has(id)) id = `${baseId}-${suffix++}`;
      usedIds.add(id);
      heading.id = id;

      const item = document.createElement('li');
      if (heading.tagName === 'H3' || heading.getAttribute('aria-level') === '3') item.className = 'article-toc-subitem';
      const link = document.createElement('a');
      link.href = `#${id}`;
      link.textContent = text;
      item.appendChild(link);
      return item;
    });

    const details = document.createElement('details');
    details.className = 'article-toc-panel';
    const summary = document.createElement('summary');
    summary.textContent = 'In This Article';
    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', 'Table of contents');
    const list = document.createElement('ol');
    items.forEach(item => list.appendChild(item));
    nav.appendChild(list);
    details.append(summary, nav);

    const layout = container.querySelector('#articleReadingLayout');
    if (layout) {
      layout.insertBefore(details, articleBody);
    }

    const links = Array.from(details.querySelectorAll('a'));
    let activeFrame = false;
    const updateActiveHeading = () => {
      activeFrame = false;
      let activeIndex = 0;
      headings.forEach((heading, index) => {
        if (heading.getBoundingClientRect().top <= 120) activeIndex = index;
      });
      links.forEach((link, index) => {
        if (index === activeIndex) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    };
    const scheduleActiveHeading = () => {
      if (activeFrame) return;
      activeFrame = true;
      window.requestAnimationFrame(updateActiveHeading);
    };
    window.addEventListener('scroll', scheduleActiveHeading, { passive: true });
    window.addEventListener('resize', scheduleActiveHeading);
    links.forEach(link => link.addEventListener('click', event => {
      details.open = true;
      if (event.defaultPrevented || event.button !== 0 ||
          event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = document.getElementById(link.hash.slice(1));
      if (!target) return;
      event.preventDefault();
      window.history.pushState(null, '', link.hash);
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    }));
    scheduleActiveHeading();
  }

  initReadingProgress(articleBody);
}

function enhanceFaqSections(articleBody) {
  const faqHeading = Array.from(articleBody.querySelectorAll('h2')).find(heading =>
    /\bfaq\b|frequently asked questions/i.test(heading.textContent)
  );
  if (!faqHeading) return;

  let node = faqHeading.nextElementSibling;
  let enhancedCount = 0;
  while (node && node.tagName !== 'H2') {
    if (node.tagName !== 'H3') {
      node = node.nextElementSibling;
      continue;
    }

    const question = node;
    const answerNodes = [];
    let answer = question.nextElementSibling;
    while (answer && !['H2', 'H3'].includes(answer.tagName)) {
      answerNodes.push(answer);
      answer = answer.nextElementSibling;
    }
    const hasAnswer = answerNodes.some(answerNode =>
      answerNode.textContent.trim() || answerNode.querySelector('img, iframe, table')
    );
    if (!hasAnswer) {
      node = answer;
      continue;
    }

    const details = document.createElement('details');
    details.className = 'article-faq-item';
    const summary = document.createElement('summary');
    const label = document.createElement('span');
    label.setAttribute('role', 'heading');
    label.setAttribute('aria-level', '3');
    label.textContent = question.textContent.trim();
    if (question.id) label.id = question.id;
    summary.appendChild(label);
    details.appendChild(summary);
    question.replaceWith(details);
    answerNodes.forEach(answerNode => details.appendChild(answerNode));
    node = answer;
    enhancedCount += 1;
    details.addEventListener('toggle', () => {
      summary.setAttribute('aria-expanded', String(details.open));
    });
    summary.setAttribute('aria-expanded', String(details.open));
  }
  if (!enhancedCount) faqHeading.remove();
}

function initReadingProgress(articleBody) {
  if (articleBody.dataset.progressReady === 'true') return;
  articleBody.dataset.progressReady = 'true';

  const article = articleBody.closest('.article-page-wrap');
  const progress = article?.querySelector('.article-reading-progress');
  const fill = progress?.querySelector('.article-reading-progress-track > span');
  const value = progress?.querySelector('.article-reading-progress-value');
  if (!progress || !fill || !value) return;

  let scheduled = false;
  const update = () => {
    scheduled = false;
    const articleStart = article.querySelector('.article-header');
    const articleEnd = articleBody;
    if (!articleStart || !articleEnd) return;
    const articleTop = articleStart.getBoundingClientRect().top + window.scrollY;
    const articleBottom = articleEnd.getBoundingClientRect().bottom + window.scrollY;
    const scrollableHeight = Math.max(1, articleBottom - articleTop - window.innerHeight);
    const percent = Math.max(0, Math.min(100,
      Math.round(((window.scrollY - articleTop) / scrollableHeight) * 100)
    ));
    fill.style.transform = `scaleX(${percent / 100})`;
    progress.setAttribute('aria-valuenow', String(percent));
    progress.setAttribute('aria-valuetext', `${percent}% read`);
    value.textContent = `${percent}%`;
  };
  const scheduleUpdate = () => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(update);
  };

  window.addEventListener('scroll', scheduleUpdate, { passive: true });
  window.addEventListener('resize', scheduleUpdate);
  if ('ResizeObserver' in window) new ResizeObserver(scheduleUpdate).observe(article);
  scheduleUpdate();
}

async function loadRelatedArticles(currentPost, currentId) {
  const container = document.getElementById('relatedArticlesContainer');
  const section = document.getElementById('articleRelatedSection');
  const categories = getArticleCategories(currentPost);
  if (!container || !section) return;

  const hideSection = () => { section.hidden = true; };

  try {
    const { db, collection, limit, orderBy, query, where } = await getFirestoreRuntime();
    if (!db) return;
    const tags = Array.isArray(currentPost.tags)
      ? currentPost.tags.filter(tag => typeof tag === 'string' && tag.trim()).slice(0, 10)
      : [];
    const keywords = [
      currentPost.primaryKeyword,
      ...(Array.isArray(currentPost.secondaryKeywords) ? currentPost.secondaryKeywords : []),
      ...(Array.isArray(currentPost.keywords) ? currentPost.keywords : []),
    ].filter(keyword => typeof keyword === 'string' && keyword.trim()).slice(0, 10);
    const queries = [];
    if (categories.length) {
      for (let index = 0; index < categories.length; index += 30) {
        queries.push(loadRelatedCandidates(query(
          collection(db, 'posts'),
          where('status', '==', 'published'),
          where('categories', 'array-contains-any', categories.slice(index, index + 30)),
          orderBy('publishedAt', 'desc'),
          limit(18)
        )));
      }
      for (let index = 0; index < categories.length; index += 30) {
        queries.push(loadRelatedCandidates(query(
          collection(db, 'posts'),
          where('status', '==', 'published'),
          where('category', 'in', categories.slice(index, index + 30)),
          orderBy('publishedAt', 'desc'),
          limit(18)
        )));
      }
    }
    if (isValidAnimeSlug(currentPost.animeSlug)) {
      queries.push(loadRelatedCandidates(query(
        collection(db, 'posts'),
        where('status', '==', 'published'),
        where('animeSlug', '==', currentPost.animeSlug),
        limit(12)
      )));
    }
    if (tags.length) {
      queries.push(loadRelatedCandidates(query(
        collection(db, 'posts'),
        where('status', '==', 'published'),
        where('tags', 'array-contains-any', tags),
        limit(12)
      )));
    }
    if (keywords.length) {
      queries.push(loadRelatedCandidates(query(
        collection(db, 'posts'),
        where('status', '==', 'published'),
        where('secondaryKeywords', 'array-contains-any', keywords),
        limit(12)
      )));
      queries.push(loadRelatedCandidates(query(
        collection(db, 'posts'),
        where('status', '==', 'published'),
        where('keywords', 'array-contains-any', keywords),
        limit(12)
      )));
    }

    const candidateGroups = await Promise.all(queries);
    const candidatePosts = new Map();
    candidateGroups.flat().forEach(item => {
      if (item.status === 'published' && item.id !== currentId) candidatePosts.set(item.id, item);
    });
    const currentTags = new Set(tags.map(tag => tag.toLowerCase()));
    const currentTitleWords = new Set(
      String(currentPost.title || '').toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 3)
    );
    const seenRelatedSlugs = new Set();
    const related = [...candidatePosts.values()]
      .filter(post => post.id !== currentId)
      .map(post => {
        const postTags = Array.isArray(post.tags) ? post.tags : [];
        const matchingTags = postTags.filter(tag => currentTags.has(String(tag).toLowerCase())).length;
        const postKeywords = [
          ...(Array.isArray(post.secondaryKeywords) ? post.secondaryKeywords : []),
          ...(Array.isArray(post.keywords) ? post.keywords : []),
        ].map(keyword => String(keyword).toLowerCase());
        const currentKeywords = new Set(keywords.map(keyword => keyword.toLowerCase()));
        const matchingKeywords = postKeywords.filter(keyword => currentKeywords.has(keyword)).length;
        const sameAnime = currentPost.animeSlug && post.animeSlug === currentPost.animeSlug;
        const keywordMatch = [...currentTitleWords].some(word =>
          String(post.title || '').toLowerCase().includes(word)
        );
        const sharedCategory = categories.some(category => getArticleCategories(post).includes(category));
        const score = (sameAnime ? 100 : 0) + matchingKeywords * 15 + matchingTags * 10 +
          (sharedCategory ? 5 : 0) + (keywordMatch ? 1 : 0);
        return { post, score };
      })
      .filter(item => item.score > 0 && isValidArticleSlug(item.post.slug) &&
        typeof item.post.title === 'string' && item.post.title.trim())
      .sort((a, b) => b.score - a.score)
      .filter(({ post }) => {
        if (seenRelatedSlugs.has(post.slug)) return false;
        seenRelatedSlugs.add(post.slug);
        return true;
      })
      .slice(0, 4)
      .map(item => item.post);

    if (related.length === 0) {
      hideSection();
      return;
    }

    container.replaceChildren();
    related.forEach(post => {
      const card = document.createElement('a');
      card.className = 'article-related-card';
      card.href = getArticlePath(post);
      const titleText = post.title.trim();

      const imageSource = getCoverImageSource(post.coverImage);
      if (imageSource) {
        const image = document.createElement('img');
        image.src = imageSource;
        image.alt = `${titleText} article cover`;
        image.width = 800;
        image.height = 450;
        image.loading = 'lazy';
        image.decoding = 'async';
        card.appendChild(image);
      } else {
        card.classList.add('article-related-card-no-image');
      }

      const copy = document.createElement('span');
      copy.className = 'article-related-copy';
      const title = document.createElement('span');
      title.className = 'article-related-title';
      title.textContent = titleText;
      copy.appendChild(title);

      const category = getArticleCategories(post)[0];
      if (category) {
        const categoryLabel = document.createElement('span');
        categoryLabel.className = 'article-related-category';
        categoryLabel.textContent = category;
        copy.insertBefore(categoryLabel, title);
      }

      const dateValue = post.publishedAt;
      const dateTime = toIsoDateTime(dateValue);
      const visibleDate = formatDate(dateValue);
      const meta = document.createElement('span');
      meta.className = 'article-related-meta';
      if (dateTime && visibleDate) {
        const time = document.createElement('time');
        time.dateTime = dateTime;
        time.textContent = visibleDate;
        meta.appendChild(time);
      }
      const minutes = getArticleReadingTime(post.content || '');
      const readingTime = document.createElement('span');
      readingTime.textContent = `${minutes} min read`;
      meta.appendChild(readingTime);
      copy.appendChild(meta);

      card.appendChild(copy);
      container.appendChild(card);
    });
    if (container.childElementCount) {
      section.hidden = false;
    } else {
      hideSection();
    }
  } catch (err) {
    console.warn("Could not load related articles:", err);
    hideSection();
  }
}

async function loadRelatedCandidates(candidateQuery) {
  try {
    const { getDocs } = await getFirestoreRuntime();
    const snapshot = await getDocs(candidateQuery);
    return snapshot.docs.map(document => ({ id: document.id, ...document.data() }));
  } catch (error) {
    console.warn('A targeted related-article query was unavailable:', error);
    return [];
  }
}

function renderArticleError(container, message) {
  container.innerHTML = `
    <div class="empty-state" style="margin: 60px auto; max-width: 600px;">
      <div class="empty-state-icon">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
      </div>
      <h2 class="empty-state-title">Article Not Available</h2>
      <p class="empty-state-desc">${message}</p>
      <div style="margin-top: 24px;">
        <a href="index.html" class="btn-cta">Return to Homepage</a>
      </div>
    </div>
  `;
}

const notifyArticlePageReady = () => window.dispatchEvent(new Event('animoro:page-ready'));
void initBlogPage().then(notifyArticlePageReady, error => {
  console.error('Article page initialization failed.', error);
  notifyArticlePageReady();
});
