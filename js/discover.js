/** /discover — search-first discovery with full filters (ANIMORO 2.0). */
import { setupMobileNav } from './ui.js';
import { createBrowser } from './browse.js';
import { attachSuggestions, POPULAR_SEARCHES } from './shell.js';
import { el, setPageMeta } from './components.js';
import { getGenre } from './genre-data.js';

function describe(state) {
  const parts = [];
  if (state.genre) parts.push(getGenre(state.genre)?.name || state.genre);
  if (state.season) parts.push(state.season.charAt(0).toUpperCase() + state.season.slice(1));
  if (state.year) parts.push(state.year);
  return parts.join(' ');
}

function init() {
  setupMobileNav();
  const input = document.getElementById('discoverSearchInput');
  const browser = createBrowser({
    root: document.getElementById('discoverRoot'),
    searchInput: input,
    onInitialLoad() {
      window.dispatchEvent(new Event('animoro:page-ready'));
    },
    onState(state) {
      const label = state.q ? `“${state.q}”` : describe(state);
      // Filtered views share one canonical URL so query permutations are not indexed as duplicates.
      setPageMeta({
        title: label ? `${label} anime: search results | Animoro` : 'Discover Anime: Search & Filter by Genre, Year, Season | Animoro',
        canonical: 'https://www.animoro.in/discover',
        robots: window.location.search ? 'noindex, follow' : 'index, follow',
      });
    },
  });
  document.getElementById('discoverSearchForm').addEventListener('submit', event => {
    event.preventDefault();
    window.location.assign(input.value.trim()
      ? `/search.html?q=${encodeURIComponent(input.value.trim())}`
      : '/search.html');
  });
  attachSuggestions(input, { onSubmit: query => window.location.assign(query ? `/search.html?q=${encodeURIComponent(query)}` : '/search.html') });
  const chips = document.getElementById('popularSearches');
  chips.replaceChildren(...POPULAR_SEARCHES.map(term => {
    const chip = el('button', { className: 'chip', type: 'button', text: term });
    chip.addEventListener('click', () => { input.value = term; browser.search(term); });
    return chip;
  }));
}

init();
