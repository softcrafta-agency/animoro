import {
  COLLECTION_INDEX_MIN_ITEMS,
  filterAndSortCollectionItems,
  paginateCollectionItems,
} from './anime-collections.js';
import { createPosterCard, showState } from './components.js';
import { getAnimePath } from './anime-url.js';

const ALLOWED_SORTS = new Set(['recommended', 'rating', 'popularity', 'members', 'year', 'title']);

function getPageNumber(params) {
  const page = Number.parseInt(params.get('page') || '1', 10);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function setRobotsMeta(indexable) {
  let robots = document.querySelector('meta[name="robots"]');
  if (!robots) {
    robots = document.createElement('meta');
    robots.name = 'robots';
    document.head.append(robots);
  }
  robots.content = indexable ? 'index, follow' : 'noindex, follow';
}

function updateItemListSchema(items, page, pageSize) {
  const script = document.getElementById('animeCollectionJsonLd');
  if (!script) return;
  try {
    const schema = JSON.parse(script.textContent || '{}');
    const list = schema['@graph']?.find(node => node['@type'] === 'ItemList');
    if (!list) return;
    list.itemListElement = items.map((anime, index) => ({
      '@type': 'ListItem',
      position: (page - 1) * pageSize + index + 1,
      url: new URL(getAnimePath(anime), window.location.origin).href,
      name: anime.title,
    }));
    script.textContent = JSON.stringify(schema);
  } catch (error) {
    console.error('Could not update anime collection structured data.', error);
  }
}

function updateQuery({ genre, sort, page }, { push = true } = {}) {
  const url = new URL(window.location.href);
  ['genre', 'sort', 'page'].forEach(key => url.searchParams.delete(key));
  if (genre) url.searchParams.set('genre', genre);
  if (sort !== 'recommended') url.searchParams.set('sort', sort);
  if (page > 1) url.searchParams.set('page', String(page));
  window.history[push ? 'pushState' : 'replaceState']({}, '', url);
}

function paginationHref(genre, sort, page) {
  const params = new URLSearchParams();
  if (genre) params.set('genre', genre);
  if (sort !== 'recommended') params.set('sort', sort);
  if (page > 1) params.set('page', String(page));
  return `${window.location.pathname}${params.size ? `?${params}` : ''}`;
}

export function initAnimeCollectionPage() {
  const dataElement = document.getElementById('animeCollectionData');
  if (!dataElement) return;

  let state;
  try {
    state = JSON.parse(dataElement.textContent || '');
  } catch (error) {
    console.error('Could not read server-rendered anime collection data.', error);
    return;
  }
  if (!Array.isArray(state.items)) {
    console.error('Server-rendered anime collection data is missing its item list.');
    return;
  }

  const results = document.querySelector('[data-collection-results]');
  const count = document.querySelector('[data-collection-count]');
  const pagination = document.querySelector('[data-collection-pagination]');
  const genreSelect = document.querySelector('[data-collection-genre]');
  const sortSelect = document.querySelector('[data-collection-sort]');
  if (!results || !count || !pagination || !genreSelect || !sortSelect) {
    console.error('Anime collection controls are incomplete.');
    return;
  }

  function render({ push = true, resetPage = false } = {}) {
    const genre = genreSelect.value;
    const sort = ALLOWED_SORTS.has(sortSelect.value) ? sortSelect.value : 'recommended';
    const filtered = filterAndSortCollectionItems(state.items, { genre, sort });
    const params = new URLSearchParams(window.location.search);
    const page = resetPage ? 1 : getPageNumber(params);
    const pageResult = paginateCollectionItems(filtered, page, state.pageSize);
    if (pageResult.page !== page) updateQuery({ genre, sort, page: pageResult.page }, { push: false });

    if (pageResult.items.length) {
      results.replaceChildren(...pageResult.items.map(anime => createPosterCard(anime, {
        note: anime.hindiDubStatus === 'VERIFIED'
          ? `Hindi audio verified by ${anime.audioAvailability?.verificationSource || 'verified source'}${anime.audioAvailability?.lastVerifiedAt ? ` (${anime.audioAvailability.lastVerifiedAt.slice(0, 10)})` : ''}`
          : '',
        meta: [
          anime.releaseYear || anime.year,
          Array.isArray(anime.genres) ? anime.genres.slice(0, 2).join(', ') : '',
          Number(anime.members) > 0 ? `${Number(anime.members).toLocaleString('en-US')} members` : '',
        ].filter(Boolean),
      })));
    } else {
      const message = state.collectionId === 'best-anime-in-hindi'
        ? 'No anime with verifiable Hindi-audio evidence is available in this collection yet. Missing audio records remain unknown.'
        : genre
          ? 'No anime in this collection currently matches the selected genre.'
          : 'No titles currently meet this collection’s published criteria.';
      results.replaceChildren();
      showState(results, { title: 'No matching anime', message });
    }

    count.textContent = `${pageResult.items.length} of ${pageResult.totalItems}`;
    pagination.replaceChildren();
    if (pageResult.hasPrevious) {
      const previous = document.createElement('a');
      previous.className = 'btn btn-ghost btn-sm';
      previous.href = paginationHref(genre, sort, pageResult.page - 1);
      previous.rel = 'prev';
      previous.textContent = 'Previous';
      previous.addEventListener('click', event => {
        event.preventDefault();
        updateQuery({ genre, sort, page: pageResult.page - 1 });
        render({ push: false });
      });
      pagination.append(previous);
    }
    const pageLabel = document.createElement('span');
    pageLabel.textContent = `Page ${pageResult.page} of ${pageResult.totalPages}`;
    pageLabel.setAttribute('aria-current', 'page');
    pagination.append(pageLabel);
    if (pageResult.hasNext) {
      const next = document.createElement('a');
      next.className = 'btn btn-ghost btn-sm';
      next.href = paginationHref(genre, sort, pageResult.page + 1);
      next.rel = 'next';
      next.textContent = 'Next';
      next.addEventListener('click', event => {
        event.preventDefault();
        updateQuery({ genre, sort, page: pageResult.page + 1 });
        render({ push: false });
      });
      pagination.append(next);
    }

    const hasUnknownQuery = [...params.keys()].some(key =>
      !['genre', 'sort', 'page'].includes(key) && !/^utm_/i.test(key)
    );
    const hasQueryVariant = Boolean(genre || sort !== 'recommended' || pageResult.page > 1 || hasUnknownQuery);
    setRobotsMeta(!hasQueryVariant && filtered.length >= COLLECTION_INDEX_MIN_ITEMS);
    updateItemListSchema(pageResult.items, pageResult.page, state.pageSize);
    if (push) updateQuery({ genre, sort, page: pageResult.page });
  }

  const params = new URLSearchParams(window.location.search);
  genreSelect.value = params.get('genre') || '';
  sortSelect.value = ALLOWED_SORTS.has(params.get('sort')) ? params.get('sort') : 'recommended';
  genreSelect.addEventListener('change', () => render({ resetPage: true }));
  sortSelect.addEventListener('change', () => render({ resetPage: true }));
  window.addEventListener('popstate', () => {
    const current = new URLSearchParams(window.location.search);
    genreSelect.value = current.get('genre') || '';
    sortSelect.value = ALLOWED_SORTS.has(current.get('sort')) ? current.get('sort') : 'recommended';
    render({ push: false });
  });
  render({ push: false });
}
