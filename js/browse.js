/**
 * Shared browse controller: filter panel, results grid, pagination and URL sync.
 * Used by /discover, /anime-list and /genre/:slug with different configs.
 */
import { getAnimeDirectory } from './anime-api.js';
import {
  el, icon, createPosterCard, showLoading, showState, showError, renderPagination, safeList,
} from './components.js';
import { GENRES, getGenre } from './genre-data.js';
import {
  SORTS, TYPES, STATUSES, SEASONS, MIN_SCORES, LETTERS, DEFAULT_STATE,
  parseState, serializeState, toDirectoryOptions, matchesState, activeFilterChips, yearOptions,
} from './browse-state.js';
import { escapeHtml } from './html-utils.js';

function chipGroup(name, legend, options, current) {
  return `<fieldset class="filter-group"><legend>${escapeHtml(legend)}</legend><div class="chip-row">${options.map(option =>
    `<button type="button" class="chip" data-filter="${name}" data-value="${escapeHtml(option.id)}" aria-pressed="${option.id === current}">${escapeHtml(option.label)}</button>`).join('')}</div></fieldset>`;
}

function selectGroup(name, label, options, current, emptyLabel) {
  const id = `filter-${name}`;
  return `<div class="filter-group field"><label for="${id}">${escapeHtml(label)}</label><select class="select" id="${id}" data-filter-select="${name}">
    <option value="">${escapeHtml(emptyLabel)}</option>${options.map(option =>
      `<option value="${escapeHtml(option.id)}"${option.id === current ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}</select></div>`;
}

/**
 * config: {
 *   root: Element containing [data-browse-panel], [data-browse-results], [data-browse-pagination],
 *         [data-browse-count], [data-browse-active], optional [data-browse-sort], [data-browse-alpha], [data-browse-toggle]
 *   fixed: state keys that cannot change (e.g. { genre: 'action' })
 *   showGenres, showAlpha: booleans
 *   onState(state): optional hook after each load (SEO/meta updates)
 *   searchInput: optional <input> bound to state.q
 *   pageSize
 * }
 */
export function createBrowser(config) {
  const { root, fixed = {}, pageSize = 24 } = config;
  const panel = root.querySelector('[data-browse-panel]');
  const results = root.querySelector('[data-browse-results]');
  const pagination = root.querySelector('[data-browse-pagination]');
  const count = root.querySelector('[data-browse-count]');
  const active = root.querySelector('[data-browse-active]');
  const sortSelect = root.querySelector('[data-browse-sort]');
  const alpha = root.querySelector('[data-browse-alpha]');
  const toggle = root.querySelector('[data-browse-toggle]');
  const genreSlugs = GENRES.map(genre => genre.slug);
  let state = parseState(window.location.search, { genres: genreSlugs, fixed });
  let requestId = 0;
  let initialLoadPending = true;

  function signalInitialLoad() {
    if (!initialLoadPending) return;
    initialLoadPending = false;
    config.onInitialLoad?.();
  }

  const genreName = slug => getGenre(slug)?.name || slug;

  function renderPanel() {
    if (!panel) return;
    const years = yearOptions().map(year => ({ id: year, label: year }));
    panel.innerHTML = `
      <div class="filter-panel-head"><h2>Filters</h2>
        <button class="icon-btn filter-close" type="button" data-close-filters aria-label="Close filters">${icon('close')}</button></div>
      ${config.showGenres !== false && !('genre' in fixed) ? chipGroup('genre', 'Genre', GENRES.map(genre => ({ id: genre.slug, label: genre.name })), state.genre) : ''}
      ${chipGroup('type', 'Format', TYPES, state.type)}
      ${chipGroup('status', 'Status', STATUSES, state.status)}
      ${selectGroup('year', 'Year', years, state.year, 'Any year')}
      ${chipGroup('season', 'Season', SEASONS, state.season)}
      ${chipGroup('minScore', 'Minimum score', MIN_SCORES.map(score => ({ id: score, label: `${score}+` })), state.minScore)}
      <div class="filter-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-reset-filters>Clear filters</button>
        <button class="btn btn-primary btn-sm filter-close" type="button" data-close-filters>Show results</button>
      </div>`;
  }

  function renderSort() {
    if (!sortSelect) return;
    sortSelect.innerHTML = SORTS.map(sort => `<option value="${sort.id}"${sort.id === state.sort ? ' selected' : ''}>${escapeHtml(sort.label)}</option>`).join('');
  }

  function renderAlpha() {
    if (!alpha) return;
    alpha.innerHTML = `<button type="button" data-letter="" aria-pressed="${!state.letter}" aria-label="All titles">All</button>${LETTERS.map(letter =>
      `<button type="button" data-letter="${letter}" aria-pressed="${state.letter === letter}" aria-label="Titles starting with ${letter.toUpperCase()}">${letter.toUpperCase()}</button>`).join('')}`;
    alpha.firstElementChild.style.width = 'auto';
    alpha.firstElementChild.style.padding = '0 12px';
  }

  function renderActive() {
    if (!active) return;
    const chips = activeFilterChips(state, { genreName, fixed });
    active.replaceChildren(...chips.map(chip => {
      const button = el('button', { type: 'button', className: 'chip', 'data-remove': chip.key, 'aria-label': `Remove filter ${chip.label}` }, `${escapeHtml(chip.label)}${icon('close')}`);
      return button;
    }));
    active.hidden = !chips.length;
    if (toggle) {
      const filterCount = chips.filter(chip => chip.key !== 'q').length;
      toggle.querySelector('[data-count]')?.replaceChildren(document.createTextNode(filterCount ? ` (${filterCount})` : ''));
    }
  }

  function setPanelOpen(open) {
    panel?.classList.toggle('is-open', open);
    toggle?.setAttribute('aria-expanded', String(open));
    if (open) panel?.querySelector('button, select')?.focus();
  }

  function update(changes, { resetPage = true, scroll = true } = {}) {
    state = { ...state, ...changes, ...fixed };
    if (resetPage && !('page' in changes)) state.page = 1;
    const query = serializeState(state, { fixed });
    const url = `${window.location.pathname}${query ? `?${query}` : ''}`;
    if (url !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, '', url);
    render();
    load();
    if (scroll) root.querySelector('[data-browse-top]')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  function render() {
    renderPanel();
    renderSort();
    renderAlpha();
    renderActive();
    if (config.searchInput && document.activeElement !== config.searchInput) config.searchInput.value = state.q;
  }

  async function load() {
    const current = ++requestId;
    showLoading(results, Math.min(pageSize, 12));
    if (count) count.textContent = 'Loading…';
    try {
      const response = await getAnimeDirectory(toDirectoryOptions(state, { limit: pageSize }));
      if (current !== requestId) return;
      const items = safeList(response.items).filter(anime => matchesState(anime, state));
      const total = Number(response.pagination?.items?.total);
      const lastPage = Number(response.pagination?.last_visible_page);
      if (!items.length) {
        showState(results, {
          title: state.q ? `No anime match “${state.q}”` : 'No anime match these filters',
          message: 'Remove a filter or try a broader search.',
          actionLabel: 'Clear filters',
          onAction: () => update({ ...DEFAULT_STATE }),
        });
        if (count) count.textContent = '0 results';
      } else {
        results.removeAttribute('aria-busy');
        results.replaceChildren(...items.map((anime, index) => createPosterCard(anime, { eager: index < 4 })));
        if (count) {
          count.textContent = Number.isFinite(total) && total > 0
            ? `${total.toLocaleString()} anime · page ${state.page}`
            : `Page ${state.page}`;
        }
      }
      renderPagination(pagination, {
        page: state.page,
        hasNext: Boolean(response.pagination?.has_next_page),
        lastPage: Number.isInteger(lastPage) && lastPage > 0 ? Math.min(lastPage, 2000) : undefined,
        onPage: page => update({ page }, { resetPage: false }),
      });
      config.onState?.(state, items, response);
      signalInitialLoad();
    } catch (error) {
      if (current !== requestId) return;
      console.error('Browse request failed.', error);
      showError(results, 'The anime catalogue did not respond. Your filters are saved in the address bar, so you can retry.', () => load());
      if (count) count.textContent = '';
      pagination?.replaceChildren();
      signalInitialLoad();
    }
  }

  root.addEventListener('click', event => {
    const chip = event.target.closest('[data-filter]');
    if (chip) {
      const key = chip.dataset.filter;
      update({ [key]: state[key] === chip.dataset.value ? '' : chip.dataset.value }, { scroll: false });
      panel?.querySelector(`[data-filter="${key}"][data-value="${CSS.escape(chip.dataset.value)}"]`)?.focus();
      return;
    }
    const remove = event.target.closest('[data-remove]');
    if (remove) { update({ [remove.dataset.remove]: '' }); return; }
    const letter = event.target.closest('[data-letter]');
    if (letter) { update({ letter: letter.dataset.letter, q: '' }); return; }
    if (event.target.closest('[data-reset-filters]')) { update({ ...DEFAULT_STATE }, { scroll: false }); return; }
    if (event.target.closest('[data-close-filters]')) { setPanelOpen(false); toggle?.focus(); return; }
    if (event.target.closest('[data-browse-toggle]')) setPanelOpen(!panel.classList.contains('is-open'));
  });
  root.addEventListener('change', event => {
    const select = event.target.closest('[data-filter-select]');
    if (select) update({ [select.dataset.filterSelect]: select.value }, { scroll: false });
    if (event.target === sortSelect) update({ sort: sortSelect.value }, { scroll: false });
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && panel?.classList.contains('is-open')) setPanelOpen(false); });
  window.addEventListener('popstate', () => {
    state = parseState(window.location.search, { genres: genreSlugs, fixed });
    render();
    load();
  });

  render();
  load();

  return {
    get state() { return state; },
    search(q) { update({ q: String(q || '').trim(), letter: '' }); },
    update,
  };
}
