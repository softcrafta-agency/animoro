import {
  getManhwaSlug,
  getManhwaPath,
  getOfficialPlatforms,
  getOfficialPlatformButtonText,
} from './manhwa-service.js';
import { attachMyListToggle } from './my-list.js';
import { renderManhwaDetailsHtml } from './manhwa-detail-html.js';

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function safeImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function addCover(parent, manhwa, className, loading = 'lazy') {
  const imageUrl = safeImageUrl(manhwa.coverImage);
  if (!imageUrl) {
    parent.appendChild(element('div', 'manhwa-cover-placeholder', 'Cover image unavailable'));
    return null;
  }
  const image = element('img', className);
  image.src = imageUrl;
  image.alt = `Cover art for ${manhwa.title}`;
  image.width = 600;
  image.height = 900;
  image.loading = loading;
  image.decoding = 'async';
  image.addEventListener('error', () => {
    image.replaceWith(element('div', 'manhwa-cover-placeholder', 'Cover image unavailable'));
  }, { once: true });
  parent.appendChild(image);
  return image;
}

function createTagList(labels, className = 'manhwa-tag-list') {
  const list = element('ul', className);
  labels.forEach(label => {
    const item = element('li', 'manhwa-tag', label);
    list.appendChild(item);
  });
  return list;
}

function createExternalLinkIcon() {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('class', 'manhwa-external-link-icon');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M14 3h7v7m-1-6L10 14M19 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6');
  icon.appendChild(path);
  return icon;
}

function addExternalPlatformButtons(parent, manhwa) {
  getOfficialPlatforms(manhwa).forEach(platform => {
    if (!platform.verified) return;
    const label = getOfficialPlatformButtonText(platform);
    const link = element('a', 'btn-outline manhwa-platform-link', label);
    link.href = platform.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', `${label} for ${manhwa.title}`);
    link.appendChild(createExternalLinkIcon());
    parent.appendChild(link);
  });
}

function hasVerifiedRating(manhwa) {
  return manhwa.provider === 'anilist' &&
    Number.isFinite(Number(manhwa.rating)) &&
    Number(manhwa.rating) > 0 &&
    Number(manhwa.rating) <= 100;
}

function addPosterBadges(parent, manhwa, rank = 0) {
  const badges = element('div', 'manhwa-poster-badges');
  if (rank > 0) {
    const ranking = element('span', 'manhwa-poster-rank', String(rank).padStart(2, '0'));
    ranking.setAttribute('aria-label', `AniList trending position ${rank}`);
    badges.appendChild(ranking);
  }
  const type = element('span', 'manhwa-poster-type', manhwa.contentType || 'Comic');
  badges.appendChild(type);
  if (hasVerifiedRating(manhwa)) {
    const rating = element('span', 'manhwa-poster-rating', `${Math.round(manhwa.rating)}/100`);
    rating.setAttribute('aria-label', `AniList rating ${Math.round(manhwa.rating)} out of 100`);
    badges.appendChild(rating);
  }
  parent.appendChild(badges);
}

export function createManhwaCard(manhwa, { rank = 0, editorial = false } = {}) {
  const card = element('article', `manhwa-card${editorial ? ' manhwa-card--editorial' : ''}`);
  const link = element('a', 'manhwa-card-cover-link');
  link.href = getManhwaPath(manhwa);
  link.setAttribute('aria-label', `View details for ${manhwa.title}`);
  addCover(link, manhwa, 'manhwa-card-cover');
  addPosterBadges(link, manhwa, rank);
  card.appendChild(link);

  const body = element('div', 'manhwa-card-body');
  const title = element('h3', 'manhwa-card-title');
  const titleLink = element('a', '', manhwa.title);
  titleLink.href = getManhwaPath(manhwa);
  title.appendChild(titleLink);
  body.appendChild(title);
  const metadata = [
    manhwa.countryName ? `Origin: ${manhwa.countryName}` : 'Unknown origin',
  ].filter(Boolean);
  body.appendChild(element('p', 'manhwa-card-metadata', metadata.join(' · ')));
  if (editorial && manhwa.synopsis) body.appendChild(element('p', 'manhwa-card-synopsis', manhwa.synopsis));
  if (manhwa.genres.length) body.appendChild(createTagList(manhwa.genres.slice(0, 3)));
  if (manhwa.status && editorial) body.appendChild(element('p', 'manhwa-card-status', manhwa.status));
  addExternalPlatformButtons(body, manhwa);
  const details = element('a', 'btn-outline manhwa-card-link', 'Explore Details');
  details.href = getManhwaPath(manhwa);
  body.appendChild(details);
  card.appendChild(body);
  return card;
}

export function renderManhwaCards(container, entries, emptyMessage = 'No comic recommendations are available here yet.', options = {}) {
  container.replaceChildren();
  if (!entries.length) {
    const message = element('p', 'manhwa-empty-inline', emptyMessage);
    container.appendChild(message);
    return;
  }
  container.append(...entries.map((entry, index) => createManhwaCard(entry, {
    ...options,
    rank: options.ranked ? index + 1 : 0,
  })));
}

export function renderFeaturedManhwa(container, manhwa, { linkToDetails = true, eager = false } = {}) {
  container.replaceChildren();
  const card = element('article', 'manhwa-featured-card');
  const bannerUrl = safeImageUrl(manhwa.bannerImage || manhwa.coverImage);
  if (bannerUrl) {
    const backdrop = element('img', 'manhwa-featured-backdrop');
    backdrop.src = bannerUrl;
    backdrop.alt = '';
    backdrop.width = 1920;
    backdrop.height = 1080;
    backdrop.loading = eager ? 'eager' : 'lazy';
    backdrop.decoding = 'async';
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.addEventListener('error', () => backdrop.remove(), { once: true });
    card.appendChild(backdrop);
  }
  const cover = element('div', 'manhwa-featured-cover');
  addCover(cover, manhwa, 'manhwa-featured-poster-image', eager ? 'eager' : 'lazy');
  card.appendChild(cover);

  const content = element('div', 'manhwa-featured-content');
  content.appendChild(element('p', 'manhwa-featured-label', 'Animoro spotlight'));
  const heading = element('h3', 'manhwa-featured-title', manhwa.title);
  content.appendChild(heading);
  if (manhwa.synopsis) content.appendChild(element('p', 'manhwa-featured-synopsis', manhwa.synopsis));
  if (manhwa.genres.length) {
    const genres = element('div', 'manhwa-fact-block');
    genres.appendChild(element('h3', '', 'Genres'));
    genres.appendChild(createTagList(manhwa.genres));
    content.appendChild(genres);
  }

  const credits = element('dl', 'manhwa-featured-facts');
  const facts = [
    ['Content type', manhwa.contentType],
    ['Country of origin', manhwa.countryName],
    ['Original language', manhwa.originalLanguageName],
    ...(hasVerifiedRating(manhwa) ? [['AniList rating', `${Math.round(manhwa.rating)}/100`]] : []),
    ['Author', manhwa.authors.join(', ')],
    ['Artist', manhwa.artists.join(', ')],
    ['Publication status', manhwa.status],
  ].filter(([, value]) => value);
  facts.forEach(([label, value]) => {
    credits.append(element('dt', '', label), element('dd', '', value));
  });
  if (facts.length) content.appendChild(credits);

  const actions = element('div', 'manhwa-actions');
  if (linkToDetails) {
    const details = element('a', 'btn-cta', 'Explore Details');
    details.href = getManhwaPath(manhwa);
    actions.appendChild(details);
  }
  addExternalPlatformButtons(actions, manhwa);
  content.appendChild(actions);
  card.appendChild(content);
  container.appendChild(card);
}

export function renderManhwaDetails(container, manhwa) {
  container.innerHTML = renderManhwaDetailsHtml(manhwa);
  hydrateManhwaDetails(container, manhwa);
}

export function hydrateManhwaDetails(container, manhwa) {
  const save = container.querySelector('[data-manhwa-my-list]');
  attachMyListToggle(save, {
    ...manhwa,
    slug: getManhwaSlug(manhwa),
    kind: 'comic',
    releaseYear: manhwa.releaseYear,
  });
}

export function renderLoading(container, label) {
  container.replaceChildren();
  const state = element('div', 'home-loading-state');
  state.setAttribute('role', 'status');
  state.setAttribute('aria-label', label);
  state.append(element('span', 'home-loading-line'), element('span', 'home-loading-line'));
  container.appendChild(state);
}

export function renderMessage(container, message, retry = null) {
  container.replaceChildren();
  const state = element('div', 'empty-state manhwa-empty-state');
  state.appendChild(element('p', 'empty-state-desc', message));
  if (retry) {
    const button = element('button', 'btn-outline', 'Retry');
    button.type = 'button';
    button.addEventListener('click', retry);
    state.appendChild(button);
  }
  container.appendChild(state);
}
