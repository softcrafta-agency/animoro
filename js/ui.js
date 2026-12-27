import { getArticlePath } from './article-url.js';
import { getAnimePath } from './anime-url.js';
import { getUpcomingAnimePath } from './upcoming-url.js';
import { initShell } from './shell.js';
import { createPosterCard } from './components.js';
import { initializeVisitorAnalytics, trackAnimeInteraction } from './visitor-analytics.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';
import { formatUpcomingReleaseDate, getUpcomingReleaseDescription } from './upcoming-date.js';
import { getArticleCategories } from './article-editor-fields.js';
import { formatAuthorDisplayName } from './author-data.js';
import { attachArticleBookmark } from './my-list.js';

initializeVisitorAnalytics();

export function formatDate(timestamp) {
  if (!timestamp) return 'Recent';
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

export function formatViews(views) {
  const num = views || 0;
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num.toString();
}

export function createArticleCard(id, post) {
  const card = document.createElement('article');
  card.className = 'article-card';
  const articlePath = getArticlePath(post);
  const title = escapeHtml(post.title || 'Untitled article');
  const categories = getArticleCategories(post);
  const category = escapeHtml(categories[0] || 'General');
  const categoryLinks = categories.map(name =>
    `<a class="badge-category" href="/category.html?category=${encodeURIComponent(name)}">${escapeHtml(name)}</a>`
  ).join('');
  const excerpt = escapeHtml(post.excerpt || '');
  const rawAuthorName = typeof post.authorName === 'string' ? post.authorName.trim() : '';
  const displayAuthorName = formatAuthorDisplayName(rawAuthorName);
  const authorName = displayAuthorName
    ? escapeHtml(displayAuthorName)
    : '';
  const authorSlug = typeof post.authorSlug === 'string' &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(post.authorSlug)
    ? post.authorSlug
    : '';
  const authorInitial = rawAuthorName ? escapeHtml(rawAuthorName[0].toUpperCase()) : '';
  const publishedAt = post.publishedAt;
  const imageUrl = escapeHtml(getSafeImageUrl(
    post.coverImage,
    'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?auto=format&fit=crop&w=800&q=80'
  ));
  card.innerHTML = `
    <a href="${articlePath}" class="card-img-wrap">
      <img class="card-img" src="${imageUrl}" alt="${title}" width="800" height="450" loading="lazy" decoding="async" />
      <span class="card-category-badge">${category}</span>
    </a>
    <div class="card-body">
      ${publishedAt ? `<div class="card-meta"><span>${escapeHtml(formatDate(publishedAt))}</span></div>` : ''}
      ${categoryLinks ? `<div class="card-category-list">${categoryLinks}</div>` : ''}
      <h3 class="card-title">
        <a href="${articlePath}">${title}</a>
      </h3>
      <p class="card-excerpt">${excerpt}</p>
      <div class="card-footer">
        <div class="author-info">
          ${authorName ? `<div class="author-avatar">${authorInitial}</div><span>${authorSlug
    ? `<a href="/author/${encodeURIComponent(authorSlug)}">${authorName}</a>`
    : authorName}</span>` : ''}
        </div>
        <div class="article-card-actions">
          <button class="article-card-save" type="button" aria-label="Save article" aria-pressed="false" data-article-library-action="saved"><span data-article-action-label>Save</span></button>
          <a href="${articlePath}" class="card-read" aria-label="Read ${title}">Read Article</a>
        </div>
      </div>
      <p class="article-card-action-status" data-article-action-status role="status" aria-live="polite" hidden></p>
    </div>
  `;
  attachArticleBookmark(card.querySelector('[data-article-library-action="saved"]'), post);
  return card;
}

/** Compact headline row used in editorial side lists. */
export function createSideStory(post) {
  const href = getArticlePath(post);
  const item = document.createElement('article');
  item.className = 'side-story';
  item.innerHTML = `<a href="${escapeHtml(href)}" tabindex="-1" aria-hidden="true"><img src="${escapeHtml(getSafeImageUrl(post.coverImage, '/animoro-logo-circle.png'))}" alt="" width="140" height="88" loading="lazy" /></a>
    <div><h3><a href="${escapeHtml(href)}">${escapeHtml(post.title || 'Untitled article')}</a></h3><p>${escapeHtml(formatDate(post.publishedAt))}</p></div>`;
  return item;
}

export function createAnimeCard(anime) {
  const card = createPosterCard(anime);
  if (anime?.featured) {
    card.querySelectorAll('a').forEach(link => link.addEventListener('click', () =>
      trackAnimeInteraction('anime_featured_click', anime.title || anime.slug || 'anime')));
  }
  return card;
}

export function createUpcomingAnimeCard(item) {
  const releaseText = formatUpcomingReleaseDate(item?.releaseDate);
  const card = createPosterCard({ ...item, kind: 'upcoming' }, {
    meta: [releaseText, [item?.season, item?.releaseYear].filter(Boolean).join(' ')].filter(Boolean),
    note: getUpcomingReleaseDescription(item) || '',
  });
  card.classList.add('upcoming-anime-card');
  if (item?.featured) {
    card.querySelectorAll('a').forEach(link => link.addEventListener('click', () =>
      trackAnimeInteraction('anime_featured_click', item.title || item.slug || 'upcoming anime')));
  }
  return card;
}

/** Kept for every page module that already calls it; now boots the ANIMORO 2.0 shell. */
export function setupMobileNav() {
  initShell();
}
