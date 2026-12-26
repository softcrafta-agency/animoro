import {
  getIndiaDate,
  isChristmasAnimationDate,
  millisecondsUntilIndiaMidnight,
} from './christmas-season.js';

export const CARD_SNOW_SELECTOR = [
  '.poster-card',
  '.wide-card',
  '.article-card',
  '.article-related-card',
  '.mood-tile',
  '.collection-card',
  '.genre-index-card',
  '.manhwa-card',
  '.manhwa-featured-card',
  '.event-card',
  '.video-card',
  '.stage-block',
  '.today-item',
  '.auth-card',
].join(',');

function mediaTarget(card) {
  const target = card.querySelector(
    '.poster-frame, .card-img-wrap, .manhwa-card-cover-link, .manhwa-featured-cover, .collection-stack, .youtube-lazy',
  );
  if (target) return { element: target, type: 'media' };

  if (card.matches('.wide-card')) {
    const imageLink = Array.from(card.children).find(child =>
      child.tagName === 'A' && child.querySelector('img'),
    );
    if (imageLink) return { element: imageLink, type: 'media' };
  }

  if (card.matches('.event-card') && card.firstElementChild?.tagName === 'IMG') {
    return { element: card, type: 'event' };
  }

  if (card.matches('.article-related-card') && card.querySelector('img')) {
    return { element: card, type: 'top-media' };
  }

  return { element: card, type: 'surface' };
}

export function initializeCardSnow(
  documentRef = document,
  windowRef = window,
  nowProvider = () => new Date(),
  random = Math.random,
) {
  let cards = new Map();
  let visibleCards = new Set();
  let mutationObserver = null;
  let intersectionObserver = null;
  let visibilityHandler = null;
  let reducedMotionHandler = null;
  let dateTimer = null;
  let active = false;
  const reducedMotion = windowRef.matchMedia?.('(prefers-reduced-motion: reduce)') || null;

  function updateCard(card) {
    const entry = cards.get(card);
    if (!entry) return;
    const isVisible = visibleCards.has(card);
    const shouldAnimate = isVisible && !documentRef.hidden && !reducedMotion?.matches;
    entry.layer.classList.toggle('is-active', shouldAnimate);
  }

  function removeCard(card) {
    const entry = cards.get(card);
    if (!entry) return;
    intersectionObserver?.unobserve(card);
    visibleCards.delete(card);
    entry.layer.remove();
    entry.element.classList.remove(entry.hostClass);
    cards.delete(card);
  }

  function registerCard(card) {
    if (!active || cards.has(card)) return;

    const { element, type } = mediaTarget(card);
    const layer = documentRef.createElement('span');
    layer.className = 'card-snow-layer';
    layer.setAttribute('aria-hidden', 'true');
    layer.style.setProperty('--snow-offset', `${Math.floor(random() * 120)}px`);

    const fastDuration = 9 + random() * 5;
    const slowDuration = 15 + random() * 9;
    layer.style.setProperty('--snow-fast-duration', `${fastDuration.toFixed(2)}s`);
    layer.style.setProperty('--snow-slow-duration', `${slowDuration.toFixed(2)}s`);
    layer.style.setProperty('--snow-fast-delay', `${(-random() * fastDuration).toFixed(2)}s`);
    layer.style.setProperty('--snow-slow-delay', `${(-random() * slowDuration).toFixed(2)}s`);

    const hostClass = type === 'media' ? 'card-snow-media-host'
      : type === 'event' ? 'card-snow-event-host'
        : type === 'top-media' ? 'card-snow-top-media-host'
          : 'card-snow-host';
    element.classList.add(hostClass);
    element.prepend(layer);
    cards.set(card, { element, layer, hostClass });

    if (intersectionObserver) {
      intersectionObserver.observe(card);
    } else {
      visibleCards.add(card);
      updateCard(card);
    }
  }

  function scan(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.matches(CARD_SNOW_SELECTOR)) registerCard(node);
    node.querySelectorAll(CARD_SNOW_SELECTOR).forEach(registerCard);
  }

  function cleanupRemoved(node) {
    if (!node || node.nodeType !== 1 || documentRef.body.contains(node)) return;
    if (cards.has(node)) removeCard(node);
    node.querySelectorAll(CARD_SNOW_SELECTOR).forEach(card => {
      if (!documentRef.body.contains(card)) removeCard(card);
    });
  }

  function start() {
    if (active || !documentRef.body) return;
    active = true;

    if (windowRef.IntersectionObserver) {
      intersectionObserver = new windowRef.IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) visibleCards.add(entry.target);
          else visibleCards.delete(entry.target);
          updateCard(entry.target);
        });
      }, { rootMargin: '100px' });
    }

    scan(documentRef.body);
    if (windowRef.MutationObserver) {
      mutationObserver = new windowRef.MutationObserver(records => {
        records.forEach(record => {
          record.addedNodes.forEach(scan);
          record.removedNodes.forEach(cleanupRemoved);
        });
      });
      mutationObserver.observe(documentRef.body, { childList: true, subtree: true });
    }

    visibilityHandler = () => cards.forEach((_entry, card) => updateCard(card));
    documentRef.addEventListener('visibilitychange', visibilityHandler);
    if (reducedMotion?.addEventListener) {
      reducedMotionHandler = () => cards.forEach((_entry, card) => updateCard(card));
      reducedMotion.addEventListener('change', reducedMotionHandler);
    }
  }

  function stop() {
    if (!active) return;
    active = false;
    mutationObserver?.disconnect();
    intersectionObserver?.disconnect();
    if (visibilityHandler) documentRef.removeEventListener('visibilitychange', visibilityHandler);
    if (reducedMotionHandler) reducedMotion?.removeEventListener('change', reducedMotionHandler);
    Array.from(cards.keys()).forEach(removeCard);
    mutationObserver = null;
    intersectionObserver = null;
    visibilityHandler = null;
    reducedMotionHandler = null;
  }

  function update() {
    const now = nowProvider();
    const indiaDate = getIndiaDate(now);
    if (isChristmasAnimationDate(indiaDate)) start();
    else stop();

    if (indiaDate.startsWith('2026-12')) {
      dateTimer = windowRef.setTimeout(update, millisecondsUntilIndiaMidnight(now));
    }
  }

  update();
  return () => {
    if (dateTimer !== null) windowRef.clearTimeout(dateTimer);
    stop();
  };
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  initializeCardSnow();
}
