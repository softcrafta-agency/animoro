/**
 * Pure filter-state helpers shared by Discover, the catalogue and genre pages.
 * State lives in the URL so every filtered view is shareable and back/forward works.
 */
export const SORTS = [
  { id: 'popularity', label: 'Most popular', orderBy: 'popularity', sort: 'asc' },
  { id: 'india', label: 'Trending in India — estimated', orderBy: 'india', sort: 'desc' },
  { id: 'score', label: 'Top rated', orderBy: 'score', sort: 'desc' },
  { id: 'newest', label: 'Newest', orderBy: 'start_date', sort: 'desc' },
  { id: 'title', label: 'A to Z', orderBy: 'title', sort: 'asc' },
];
export const TYPES = [
  { id: 'tv', label: 'TV' }, { id: 'movie', label: 'Movie' }, { id: 'ova', label: 'OVA' },
  { id: 'ona', label: 'ONA' }, { id: 'special', label: 'Special' },
];
export const STATUSES = [
  { id: 'airing', label: 'Airing' }, { id: 'completed', label: 'Finished' }, { id: 'upcoming', label: 'Upcoming' },
];
export const SEASONS = [
  { id: 'winter', label: 'Winter' }, { id: 'spring', label: 'Spring' }, { id: 'summer', label: 'Summer' }, { id: 'fall', label: 'Fall' },
];
export const MIN_SCORES = ['6', '7', '8', '9'];
export const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');

const SORT_IDS = new Set(SORTS.map(item => item.id));
const TYPE_IDS = new Set(TYPES.map(item => item.id));
const STATUS_IDS = new Set(STATUSES.map(item => item.id));
const SEASON_IDS = new Set(SEASONS.map(item => item.id));

export const DEFAULT_STATE = Object.freeze({
  q: '', genre: '', type: '', status: '', year: '', season: '', minScore: '', letter: '', sort: 'popularity', page: 1,
});

export function yearOptions(now = new Date()) {
  const latest = now.getFullYear() + 1;
  return Array.from({ length: latest - 1969 }, (_, index) => String(latest - index));
}

/** Parse URLSearchParams (or a query string) into a validated state object. */
export function parseState(search, { genres = [], fixed = {} } = {}) {
  const params = search instanceof URLSearchParams ? search : new URLSearchParams(search || '');
  const genreSlugs = new Set(genres);
  const get = key => String(params.get(key) || '').trim();
  const state = { ...DEFAULT_STATE };
  state.q = get('q').slice(0, 120);
  const genre = get('genre').toLowerCase();
  state.genre = genreSlugs.has(genre) ? genre : '';
  state.type = TYPE_IDS.has(get('type').toLowerCase()) ? get('type').toLowerCase() : '';
  const status = get('status').toLowerCase();
  state.status = STATUS_IDS.has(status) ? status : '';
  const year = get('year');
  state.year = /^(19[7-9]\d|20\d{2})$/.test(year) ? year : '';
  const season = get('season').toLowerCase();
  state.season = SEASON_IDS.has(season) ? season : '';
  state.minScore = MIN_SCORES.includes(get('score')) ? get('score') : '';
  const letter = get('letter').toLowerCase();
  state.letter = /^[a-z]$/.test(letter) ? letter : '';
  const sort = get('sort').toLowerCase();
  state.sort = SORT_IDS.has(sort) ? sort : (state.q ? 'popularity' : DEFAULT_STATE.sort);
  const page = Number.parseInt(get('page'), 10);
  state.page = Number.isInteger(page) && page > 0 && page <= 2000 ? page : 1;
  return { ...state, ...fixed };
}

/** Serialize state to a query string, omitting defaults and fixed keys. */
export function serializeState(state, { fixed = {} } = {}) {
  const params = new URLSearchParams();
  const put = (key, value, fallback = '') => {
    if (key in fixed) return;
    if (value !== undefined && value !== null && String(value) !== String(fallback)) params.set(key, String(value));
  };
  put('q', state.q);
  put('genre', state.genre);
  put('type', state.type);
  put('status', state.status);
  put('year', state.year);
  put('season', state.season);
  if (!('minScore' in fixed)) put('score', state.minScore);
  put('letter', state.letter);
  put('sort', state.sort, DEFAULT_STATE.sort);
  put('page', state.page, 1);
  return params.toString();
}

/** Translate UI state into getAnimeDirectory() options. */
export function toDirectoryOptions(state, { limit = 25 } = {}) {
  const sort = SORTS.find(item => item.id === state.sort) || SORTS[0];
  return {
    page: state.page,
    limit,
    query: state.q,
    genre: state.genre || '',
    type: state.type,
    status: state.status,
    year: state.year,
    season: state.season,
    minScore: state.minScore,
    letter: state.q ? '' : state.letter,
    orderBy: sort.orderBy,
    sort: sort.sort,
  };
}

/** Client-side guard for filters an upstream catalogue may ignore. */
export function matchesState(anime, state) {
  if (state.minScore && Number(anime.rating || 0) < Number(state.minScore)) return false;
  if (state.year && anime.releaseYear && anime.releaseYear !== state.year) return false;
  if (state.season && anime.season && anime.season.toLowerCase() !== state.season) return false;
  if (state.letter && !state.q) {
    const first = String(anime.title || '').trim().charAt(0).toLowerCase();
    if (first && first !== state.letter) return false;
  }
  return true;
}

export function activeFilterChips(state, { genreName = slug => slug, fixed = {} } = {}) {
  const chips = [];
  const add = (key, label) => { if (state[key] && !(key in fixed)) chips.push({ key, label }); };
  add('q', `“${state.q}”`);
  add('genre', genreName(state.genre));
  add('type', TYPES.find(item => item.id === state.type)?.label);
  add('status', STATUSES.find(item => item.id === state.status)?.label);
  add('year', state.year);
  add('season', SEASONS.find(item => item.id === state.season)?.label);
  add('minScore', state.minScore ? `${state.minScore}+ score` : '');
  add('letter', state.letter ? `Starts with ${state.letter.toUpperCase()}` : '');
  return chips.filter(chip => chip.label);
}
