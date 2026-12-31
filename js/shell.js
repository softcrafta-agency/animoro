/**
 * ANIMORO 2.0 shell behaviour: drawer, bottom nav, quick search overlay,
 * account menu and active-link sync for server-rendered routes.
 * Markup lives in scripts/shell-template.mjs and is static in every page.
 */
import { initializeAuthNavigation } from './auth-nav.js';
import { debounce, el, icon, formatScore } from './components.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';
import { searchGlobal } from './global-search.js';

export const POPULAR_SEARCHES = ['Frieren', 'Solo Leveling', 'Jujutsu Kaisen', 'One Piece', 'Spy x Family', 'Attack on Titan', 'Dandadan', 'Vinland Saga'];

function activeKeyForPath(pathname) {
  if (pathname === '/' || pathname === '/index.html') return 'home';
  if (pathname.startsWith('/search')) return 'search';
  if (pathname.startsWith('/discover')) return 'discover';
  if (pathname.startsWith('/anime-list') || pathname.startsWith('/anime/') || pathname.startsWith('/anime.html')) return 'anime';
  if (pathname.startsWith('/manhwa')) return 'manhwa';
  if (pathname.startsWith('/genre')) return 'genres';
  if (pathname.startsWith('/recommendations')) return 'recommendations';
  if (pathname.startsWith('/schedule') || pathname.startsWith('/upcoming-anime') || pathname.startsWith('/anime-calendar') || pathname.startsWith('/anime-airing-today')) return 'schedule';
  if (pathname.startsWith('/live')) return 'live';
  if (pathname.startsWith('/news')) return 'news';
  if (pathname.startsWith('/blogs') || pathname.startsWith('/blog') || pathname.startsWith('/category') || pathname.startsWith('/author/')) return 'articles';
  if (pathname.startsWith('/my-list')) return 'my-list';
  return '';
}

function syncActiveLinks() {
  const key = activeKeyForPath(window.location.pathname);
  if (!key) return;
  document.querySelectorAll('[data-nav]').forEach(link => {
    const activeKey = key === 'search' && !link.closest('.bottom-nav') ? 'discover' : key;
    if (link.dataset.nav === activeKey) link.setAttribute('aria-current', 'page');
    else if (link.getAttribute('aria-current') === 'page') link.removeAttribute('aria-current');
  });
}

function setupDrawer() {
  const opener = document.getElementById('hamburgerBtn');
  const more = document.getElementById('mobileMoreNavButton');
  const drawer = document.getElementById('mobileNavDrawer');
  const backdrop = document.getElementById('mobileBackdrop');
  const close = document.getElementById('drawerCloseBtn');
  if (!drawer || !backdrop) return;
  let returnFocus = null;
  let previousOverflow = '';

  const setOpen = open => {
    drawer.classList.toggle('is-open', open);
    backdrop.classList.toggle('is-open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    drawer.inert = !open;
    [opener, more].forEach(button => button?.setAttribute('aria-expanded', String(open)));
    if (open) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      close?.focus();
    } else {
      document.body.style.overflow = previousOverflow;
      returnFocus?.focus();
    }
  };
  const toggle = event => {
    returnFocus = event.currentTarget;
    setOpen(!drawer.classList.contains('is-open'));
  };
  opener?.addEventListener('click', toggle);
  more?.addEventListener('click', toggle);
  close?.addEventListener('click', () => setOpen(false));
  backdrop.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', event => {
    if (!drawer.classList.contains('is-open')) return;
    if (event.key === 'Escape') setOpen(false);
    if (event.key !== 'Tab') return;
    const focusable = [...drawer.querySelectorAll('a[href]:not([hidden]), button:not([disabled])')];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  matchMedia('(min-width: 1025px)').addEventListener('change', event => { if (event.matches) setOpen(false); });
}

/**
 * Attach live suggestions to an <input>. Used by the overlay, hero and discover search.
 * onSubmit(query) runs for Enter without a highlighted suggestion.
 */
export function attachSuggestions(input, { container, onSubmit, limit = 6 } = {}) {
  if (!input || input.dataset.suggestReady) return null;
  input.dataset.suggestReady = 'true';
  const host = container || input.closest('.searchbar')?.parentElement || input.parentElement;
  const listId = `${input.id || 'search'}-suggestions`;
  const list = el('div', { className: 'suggest', id: listId, role: 'listbox', 'aria-label': 'Anime suggestions', hidden: true });
  host.append(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', listId);
  input.setAttribute('aria-expanded', 'false');
  let active = -1;
  let requestId = 0;

  const options = () => [...list.querySelectorAll('[role="option"]')];
  const hide = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; input.removeAttribute('aria-activedescendant'); };
  const highlight = index => {
    const items = options();
    items.forEach((item, position) => item.setAttribute('aria-selected', String(position === index)));
    active = index;
    if (items[index]) input.setAttribute('aria-activedescendant', items[index].id);
    else input.removeAttribute('aria-activedescendant');
  };

  const search = debounce(async query => {
    const current = ++requestId;
    if (query.length < 2) { hide(); return; }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    list.innerHTML = '<p class="suggest-empty">Searching…</p>';
    try {
      const globalResult = await searchGlobal(query, { animeLimit: limit, articleLimit: 4 });
      if (current !== requestId) return;
      const animeItems = globalResult.anime;
      let index = 0;
      const animeHtml = animeItems.map(anime => `
        <a class="suggest-item" role="option" id="${listId}-${index++}" aria-selected="false" href="${escapeHtml(anime.href)}">
          <img src="${escapeHtml(getSafeImageUrl(anime.image, '/favicon.svg'))}" alt="" width="38" height="54" loading="lazy" />
          <span><strong>${escapeHtml(anime.title)}</strong><span>${escapeHtml([anime.category, anime.rating ? `★ ${formatScore(anime.rating)}` : ''].filter(Boolean).join('  ·  '))}</span></span>
        </a>`).join('');
      const articleHtml = globalResult.articles.map(article => `
        <a class="suggest-item" role="option" id="${listId}-${index++}" aria-selected="false" href="${escapeHtml(article.href)}">
          <img src="${escapeHtml(getSafeImageUrl(article.image, '/animoro-logo-circle.png'))}" alt="" width="38" height="54" loading="lazy" />
          <span><strong>${escapeHtml(article.title)}</strong><span>Article · ${escapeHtml(article.category)}</span></span>
        </a>`).join('');
      list.innerHTML = `${animeHtml}${articleHtml}` ||
        `<p class="suggest-empty">No titles or articles match “${escapeHtml(query)}”. Try another title or topic.</p>`;
      list.insertAdjacentHTML('beforeend', `<a class="suggest-foot" href="/search.html?q=${encodeURIComponent(query)}">See all anime and article results for “${escapeHtml(query)}”</a>`);
    } catch {
      if (current !== requestId) return;
      list.innerHTML = `<p class="suggest-empty">Suggestions are unavailable right now. Press Enter to search.</p>`;
    }
  }, 280);

  input.addEventListener('input', () => search(input.value.trim()));
  input.addEventListener('keydown', event => {
    const items = options();
    if (event.key === 'ArrowDown' && items.length) { event.preventDefault(); highlight((active + 1) % items.length); }
    else if (event.key === 'ArrowUp' && items.length) { event.preventDefault(); highlight((active - 1 + items.length) % items.length); }
    else if (event.key === 'Escape') hide();
    else if (event.key === 'Enter') {
      if (active >= 0 && items[active]) { event.preventDefault(); window.location.assign(items[active].getAttribute('href')); }
      else if (onSubmit) { event.preventDefault(); hide(); onSubmit(input.value.trim()); }
    }
  });
  document.addEventListener('click', event => { if (!host.contains(event.target)) hide(); });
  return { hide };
}

function setupSearchOverlay() {
  let overlay = null;
  let returnFocus = null;
  const open = trigger => {
    returnFocus = trigger;
    if (!overlay) {
      overlay = el('div', { className: 'search-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search anime' });
      overlay.innerHTML = `<div class="search-overlay-inner">
        <form class="search-overlay-top" action="/search.html" role="search">
          <div class="searchbar searchbar-lg">${icon('search')}<label class="sr-only" for="overlaySearchInput">Search anime</label>
            <input id="overlaySearchInput" name="q" type="search" placeholder="Search by title, e.g. Frieren" autocomplete="off" enterkeyhint="search" /></div>
          <button class="icon-btn" type="button" data-close-search aria-label="Close search">${icon('close')}</button>
        </form>
        <div data-suggest-host></div>
        <div class="search-overlay-hints"><h2>Popular searches</h2><div class="chip-row">${POPULAR_SEARCHES.map(term =>
          `<a class="chip" href="/discover?q=${encodeURIComponent(term)}">${escapeHtml(term)}</a>`).join('')}</div>
          <h2 style="margin-top:24px">Browse instead</h2><div class="chip-row">
          <a class="chip" href="/recommendations">Find by mood</a><a class="chip" href="/genres">All genres</a><a class="chip" href="/schedule">Airing this week</a></div></div>
      </div>`;
      document.body.append(overlay);
      const input = overlay.querySelector('input');
      attachSuggestions(input, { container: overlay.querySelector('[data-suggest-host]'), onSubmit: query => {
        window.location.assign(query ? `/search.html?q=${encodeURIComponent(query)}` : '/search.html');
      } });
      overlay.querySelector('[data-close-search]').addEventListener('click', close);
      overlay.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
      overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    }
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';
    overlay.querySelector('input').focus();
  };
  const close = () => {
    if (!overlay) return;
    overlay.hidden = true;
    document.body.style.overflow = '';
    returnFocus?.focus();
  };
  document.addEventListener('click', event => {
    const trigger = event.target.closest('[data-open-search]');
    if (!trigger || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    open(trigger);
  });
  document.addEventListener('keydown', event => {
    const typing = /input|textarea|select/i.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
    if ((event.key === '/' && !typing) || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k')) {
      event.preventDefault();
      open(document.activeElement);
    }
  });
}

let initialized = false;
export function initShell() {
  if (initialized) return;
  initialized = true;
  try { if (localStorage.getItem('animoro_pref_reduced_motion') === '1') document.documentElement.classList.add('reduce-motion'); } catch { /* storage unavailable */ }
  document.querySelectorAll('.main-nav, .drawer-nav[aria-label="Mobile navigation"]').forEach(nav => {
    if (nav.querySelector('a[href="/live"], a[href="/live.html"]')) return;
    const liveLink = document.createElement('a');
    liveLink.href = '/live';
    liveLink.dataset.nav = 'live';
    liveLink.textContent = 'LIVE';
    const discoverLink = nav.querySelector('a[data-nav="discover"]');
    if (discoverLink) discoverLink.after(liveLink);
    else nav.append(liveLink);
  });
  syncActiveLinks();
  setupDrawer();
  setupSearchOverlay();
  document.querySelectorAll('[data-year]').forEach(node => { node.textContent = String(new Date().getFullYear()); });
  try { initializeAuthNavigation(); } catch (error) { console.warn('Account menu unavailable.', error); }
}
