/** /genres index and /genre/:slug landing pages (ANIMORO 2.0). */
import { setupMobileNav } from './ui.js';
import { createBrowser } from './browse.js';
import { getAnimeDirectory } from './anime-api.js';
import { el, enhanceRail, fillPosters, showError, showLoading, setPageMeta } from './components.js';
import { GENRES, getGenre, getGenrePath, getGenreSeo, getRelatedGenres } from './genre-data.js';
import { escapeHtml } from './html-utils.js';

function renderIndex(container) {
  container.replaceChildren(...GENRES.map(genre => {
    const card = el('a', { className: 'genre-index-card', href: getGenrePath(genre), style: `--tint:${genre.tint}` });
    card.innerHTML = `<h2>${escapeHtml(genre.name)}</h2><p>${escapeHtml(genre.short)}</p>`;
    return card;
  }));
}

function genreSlugFromPath() {
  const match = window.location.pathname.match(/^\/genre\/([a-z0-9-]+)\/?$/i);
  if (match) return match[1].toLowerCase();
  return new URLSearchParams(window.location.search).get('slug') || '';
}

async function loadTop(genre) {
  const rail = document.getElementById('genreTopRail');
  showLoading(rail, 6);
  try {
    const { items } = await getAnimeDirectory({ genre: genre.slug, orderBy: 'score', sort: 'desc', limit: 15 });
    fillPosters(rail, items, { limit: 10, ranked: true, eager: true });
  } catch (error) {
    showError(rail, null, () => loadTop(genre));
  }
}

function renderGenre(genre) {
  const seo = getGenreSeo(genre);
  setPageMeta({ title: seo.title, description: seo.description, canonical: seo.canonical });
  document.getElementById('genreTitle').textContent = seo.heading;
  document.getElementById('genreCrumb').textContent = genre.name;
  document.getElementById('genreIntro').innerHTML = `<p>${escapeHtml(genre.intro)}</p>`;
  document.getElementById('genreGuide').innerHTML = `<p>${escapeHtml(genre.guide)}</p>`;
  document.getElementById('genreTopHeading').textContent = `Highest rated ${genre.name.toLowerCase()} anime`;
  document.getElementById('genreAllHeading').textContent = `All ${genre.name.toLowerCase()} anime`;
  const related = document.getElementById('genreRelated');
  related.replaceChildren(el('span', { className: 'muted', text: 'Pairs well with' }), ...getRelatedGenres(genre.slug).map(item =>
    el('a', { className: 'chip chip-sm', href: getGenrePath(item), text: item.name })));
  related.style.alignItems = 'center';
  enhanceRail(document.querySelector('#genreTopSection .rail'));
  loadTop(genre);
  createBrowser({ root: document.getElementById('genreRoot'), fixed: { genre: genre.slug }, showGenres: false });
}

function init() {
  setupMobileNav();
  const index = document.getElementById('genreIndex');
  if (index) { renderIndex(index); return; }
  const genre = getGenre(genreSlugFromPath());
  if (!genre) { window.location.replace('/404.html'); return; }
  renderGenre(genre);
}

init();
