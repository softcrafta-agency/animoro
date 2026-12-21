/**
 * ANIMORO 2.0 component library (DOM builders).
 * Every public page renders anime, articles and states through these helpers so
 * cards, skeletons and empty/error states stay identical across the site.
 */
import { getAnimePath } from './anime-url.js';
import { getUpcomingAnimePath } from './upcoming-url.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';
import { attachMyListToggle } from './my-list.js';

export const ICON_PATHS = {
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>',
  bookmark: '<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/>',
  share: '<path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  empty: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 14h8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  play: '<path d="M7 4v16l13-8z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
};

export function icon(name, className = '') {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"${className ? ` class="${className}"` : ''} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON_PATHS[name] || ''}</svg>`;
}

export function el(tag, attributes = {}, html = '') {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  if (html) node.innerHTML = html;
  return node;
}

const FALLBACK_POSTER = '/favicon.svg';

export { isSafeForDiscovery, safeList } from './anime-filters.js';
import { safeList } from './anime-filters.js';

export function formatScore(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number.toFixed(number >= 10 ? 0 : 2).replace(/0$/, '') : '';
}

export function titleCase(value) {
  return String(value || '').replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
}

export function statusLabel(status) {
  const value = String(status || '').toLowerCase();
  if (value === 'airing') return 'Airing';
  if (value === 'completed') return 'Finished';
  if (value === 'upcoming') return 'Upcoming';
  return titleCase(value);
}

export function animeHref(anime) {
  if (anime?.malId || anime?.source === 'tenrai') return getAnimePath(anime);
  if (anime?.kind === 'upcoming') return getUpcomingAnimePath(anime);
  return getAnimePath(anime);
}

function posterImage(src, alt, eager = false) {
  const image = el('img', {
    src: getSafeImageUrl(src, FALLBACK_POSTER),
    alt,
    width: 300,
    height: 450,
    loading: eager ? 'eager' : 'lazy',
    decoding: 'async',
  });
  image.addEventListener('error', () => { image.src = FALLBACK_POSTER; }, { once: true });
  return image;
}

function saveButtonRender(button, state) {
  const saved = state === 'in' || state === 'removing';
  button.innerHTML = icon('bookmark');
  button.setAttribute('aria-label', state === 'saving' ? 'Saving to My List'
    : state === 'removing' ? 'Removing from My List'
      : saved ? 'Remove from My List' : 'Add to My List');
  button.title = saved ? 'In My List' : 'Add to My List';
}

/**
 * Poster card used on every anime surface.
 * options: { rank, note, eager, meta: string[] , save: boolean }
 */
export function createPosterCard(anime, options = {}) {
  const href = animeHref(anime);
  const title = anime?.title || 'Untitled anime';
  const card = el('article', { className: `poster-card${options.rank ? ' is-ranked' : ''}` });
  const link = el('a', { className: 'poster-link', href, 'aria-label': title });
  const frame = el('div', { className: 'poster-frame' });
  frame.append(posterImage(anime?.coverImage || anime?.poster, `${title} poster`, options.eager));

  const score = formatScore(anime?.rating ?? anime?.score);
  const badges = el('div', { className: 'poster-badges' });
  if (score) {
    const provider = anime?.ratingProvider || anime?.sourceLabel || '';
    const ratingLabel = provider ? `${score} out of ${anime?.ratingScale || 10}, supplied by ${provider}` : `${score} rating`;
    const ratingBadge = el('span', { className: 'poster-badge score', title: ratingLabel, 'aria-label': ratingLabel });
    ratingBadge.innerHTML = `${icon('star')}<span>${escapeHtml(score)}</span>`;
    badges.append(ratingBadge);
  }
  else badges.append(el('span'));
  if (anime?.type) badges.append(el('span', { className: 'poster-badge', text: anime.type }));
  frame.append(badges);
  link.append(frame);
  if (options.rank) link.append(el('span', { className: 'poster-rank', 'aria-hidden': 'true', text: String(options.rank) }));
  card.append(link);

  if (options.save !== false) {
    const save = el('button', { className: 'poster-save', type: 'button' });
    attachMyListToggle(save, { ...anime, kind: anime?.kind === 'upcoming' && !anime?.malId ? 'upcoming' : 'anime' }, {
      render: saveButtonRender,
      onError: message => toast(message, { href: '/login.html', label: 'Log in' }),
    });
    frame.append(save);
  }

  const heading = el('h3', { className: 'poster-title' });
  heading.append(el('a', { href, text: title }));
  card.append(heading);

  const meta = options.meta || [anime?.releaseYear || anime?.season, statusLabel(anime?.status)].filter(Boolean);
  if (meta.length) {
    const metaRow = el('p', { className: 'poster-meta' });
    meta.slice(0, 3).forEach(value => metaRow.append(el('span', { text: value })));
    card.append(metaRow);
  }
  if (options.note) card.append(el('p', { className: 'poster-note', text: options.note }));
  return card;
}

export function createWideCard(anime, { note = '' } = {}) {
  const href = animeHref(anime);
  const card = el('article', { className: 'wide-card' });
  const imageLink = el('a', { href, tabindex: '-1', 'aria-hidden': 'true' });
  imageLink.append(posterImage(anime?.coverImage || anime?.poster, ''));
  const body = el('div', { className: 'wide-card-body' });
  const heading = el('h3');
  heading.append(el('a', { href, text: anime?.title || 'Untitled anime' }));
  const meta = el('p', { className: 'poster-meta' });
  const score = formatScore(anime?.rating);
  if (score) meta.append(el('span', { className: 'score' }, `${icon('star')}${escapeHtml(score)}`));
  [anime?.type, anime?.releaseYear, (anime?.genres || []).slice(0, 2).join(', ')].filter(Boolean)
    .forEach(value => meta.append(el('span', { text: value })));
  body.append(heading, meta);
  const text = note || anime?.synopsis || anime?.shortDescription || '';
  if (text) body.append(el('p', { text }));
  card.append(imageLink, body);
  return card;
}

export function skeletonPosters(count = 6) {
  return Array.from({ length: count }, () => {
    const card = el('div', { className: 'poster-card', 'aria-hidden': 'true' });
    card.append(el('div', { className: 'skeleton skeleton-poster' }), el('div', { className: 'skeleton skeleton-line' }), el('div', { className: 'skeleton skeleton-line short' }));
    return card;
  });
}

export function skeletonArticles(count = 3) {
  return Array.from({ length: count }, () => {
    const card = el('div', { className: 'skeleton-card', 'aria-hidden': 'true' });
    card.append(el('div', { className: 'skeleton skeleton-media' }), el('div', { className: 'skeleton skeleton-line' }), el('div', { className: 'skeleton skeleton-line short' }));
    return card;
  });
}

export function showLoading(container, count = 6, kind = 'poster') {
  if (!container) return;
  container.setAttribute('aria-busy', 'true');
  container.replaceChildren(...(kind === 'article' ? skeletonArticles(count) : skeletonPosters(count)));
}

export function stateBlock({ title, message, kind = 'empty', actionLabel, onAction, href }) {
  const block = el('div', { className: `state${kind === 'error' ? ' is-error' : ''}`, role: kind === 'error' ? 'alert' : 'status' });
  block.innerHTML = `${icon(kind === 'error' ? 'alert' : 'empty')}<h3>${escapeHtml(title)}</h3>${message ? `<p>${escapeHtml(message)}</p>` : ''}`;
  if (actionLabel && href) block.append(el('a', { className: 'btn btn-ghost btn-sm', href, text: actionLabel }));
  else if (actionLabel && onAction) {
    const button = el('button', { className: 'btn btn-ghost btn-sm', type: 'button', text: actionLabel });
    button.addEventListener('click', onAction);
    block.append(button);
  }
  return block;
}

export function showState(container, options) {
  if (!container) return;
  container.removeAttribute('aria-busy');
  container.replaceChildren(stateBlock(options));
}

export function showError(container, message, onRetry) {
  showState(container, {
    kind: 'error',
    title: 'This section did not load',
    message: message || 'The anime service did not respond. Check your connection and try again.',
    actionLabel: onRetry ? 'Try again' : undefined,
    onAction: onRetry,
  });
}

export function fillPosters(container, items, options = {}) {
  if (!container) return [];
  const list = safeList(items).slice(0, options.limit || Infinity);
  container.removeAttribute('aria-busy');
  if (!list.length) {
    showState(container, options.empty || { title: 'Nothing here yet', message: 'Try a different filter or check back soon.' });
    return list;
  }
  container.replaceChildren(...list.map((anime, index) => createPosterCard(anime, {
    rank: options.ranked ? index + 1 : undefined,
    note: options.note ? options.note(anime) : undefined,
    eager: options.eager && index < 4,
  })));
  return list;
}

/** Horizontal rail with keyboard-friendly previous/next controls. */
export function enhanceRail(rail) {
  const track = rail?.querySelector('.rail-track');
  if (!track || rail.dataset.railReady) return;
  rail.dataset.railReady = 'true';
  const controls = rail.closest('section')?.querySelector('.rail-controls');
  const previous = controls?.querySelector('[data-rail="prev"]');
  const next = controls?.querySelector('[data-rail="next"]');
  const update = () => {
    if (!previous || !next) return;
    previous.disabled = track.scrollLeft <= 4;
    next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
  };
  const scrollBy = direction => track.scrollBy({ left: direction * track.clientWidth * 0.85, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  previous?.addEventListener('click', () => scrollBy(-1));
  next?.addEventListener('click', () => scrollBy(1));
  track.addEventListener('scroll', update, { passive: true });
  new ResizeObserver(update).observe(track);
  new MutationObserver(update).observe(track, { childList: true });
  update();
}

export function railControls(label) {
  return `<div class="rail-controls"><button class="icon-btn" type="button" data-rail="prev" aria-label="Scroll ${escapeHtml(label)} left">${icon('chevronLeft')}</button><button class="icon-btn" type="button" data-rail="next" aria-label="Scroll ${escapeHtml(label)} right">${icon('chevronRight')}</button></div>`;
}

export function debounce(callback, wait = 300) {
  let timer;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => callback(...args), wait);
  };
}

let toastRegion;
export function toast(message, { href, label, timeout = 4200 } = {}) {
  if (!toastRegion) {
    toastRegion = el('div', { className: 'toast-region', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastRegion);
  }
  const item = el('div', { className: 'toast' });
  item.append(el('span', { text: message }));
  if (href && label) item.append(el('a', { href, text: label }));
  toastRegion.append(item);
  window.setTimeout(() => item.remove(), timeout);
}

/** Numbered pagination. onPage(page) is called with the requested page. */
export function renderPagination(container, { page, hasNext, lastPage, onPage, label = 'Results pages' }) {
  if (!container) return;
  container.replaceChildren();
  container.setAttribute('aria-label', label);
  if (page <= 1 && !hasNext) return;
  const last = Number.isInteger(lastPage) && lastPage > 0 ? lastPage : (hasNext ? page + 1 : page);
  const button = (text, target, attributes = {}) => {
    const node = el('button', { type: 'button', ...attributes }, text);
    if (target === page) node.setAttribute('aria-current', 'page');
    node.addEventListener('click', () => onPage(target));
    return node;
  };
  container.append(button(icon('chevronLeft'), page - 1, { 'aria-label': 'Previous page', disabled: page <= 1 }));
  const pages = new Set([1, page - 1, page, page + 1, last].filter(value => value >= 1 && value <= last));
  let previous = 0;
  [...pages].sort((a, b) => a - b).forEach(value => {
    if (value - previous > 1) container.append(el('span', { className: 'gap', 'aria-hidden': 'true', text: '…' }));
    container.append(button(String(value), value, { 'aria-label': `Page ${value}` }));
    previous = value;
  });
  container.append(button(icon('chevronRight'), page + 1, { 'aria-label': 'Next page', disabled: !hasNext && page >= last }));
}

export function setPageMeta({ title, description, canonical, robots }) {
  if (title) {
    document.title = title;
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', title);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute('content', title);
  }
  if (description) {
    document.querySelector('meta[name="description"]')?.setAttribute('content', description);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', description);
    document.querySelector('meta[name="twitter:description"]')?.setAttribute('content', description);
  }
  if (canonical) {
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', canonical);
    document.querySelector('meta[property="og:url"]')?.setAttribute('content', canonical);
  }
  if (robots) document.querySelector('meta[name="robots"]')?.setAttribute('content', robots);
}
