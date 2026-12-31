/**
 * ANIMORO 2.0 homepage.
 * Every section loads from existing services (Tenrai proxy, Firestore posts) and
 * sections below the fold load only when scrolled near, to respect API rate limits.
 */
import { setupMobileNav, createArticleCard, createSideStory } from './ui.js';
import {
  getAnimeDirectory, getCurrentSeasonAnime, getSeasonalAnime, getUpcomingAnime, getAnimeSchedules,
  getAnimeDetails, getRegionalTrending,
} from './anime-api.js';
import {
  createPosterCard, enhanceRail, fillPosters, showError, showLoading, showState, safeList, el,
} from './components.js';
import { attachSuggestions } from './shell.js';
import { FEATURED_GENRE_SLUGS, getGenre, getGenrePath } from './genre-data.js';
import { getProfile, getProfilesByGroup, getProfileRecommendations, getSimilarAnime } from './discovery-profiles.js';
import { loadPublishedPosts, postsInCategory } from './editorial-data.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';
import { formatDate } from './ui.js';
import { initializeAdaptiveTheme } from './adaptive-theme.js';

const $ = id => document.getElementById(id);
let trendingCache = [];
let similarWaiting = false;
const periodLabels = { today: 'Today', week: 'This week', month: 'This month', all: 'All time' };

/* ---------- Season helpers (pure) ---------- */
const SEASONS = ['winter', 'spring', 'summer', 'fall'];
export function seasonFor(date = new Date(), offset = 0) {
  const index = Math.floor(date.getMonth() / 3) + offset;
  const year = date.getFullYear() + Math.floor(index / 4);
  return { season: SEASONS[((index % 4) + 4) % 4], year: String(year) };
}
const seasonName = ({ season, year }) => `${season.charAt(0).toUpperCase()}${season.slice(1)} ${year}`;

/* ---------- Hero ---------- */
function renderHeroWall(items) {
  const wall = $('heroWall');
  if (!wall) return;
  const images = safeList(items).map(anime => anime.coverImage).filter(Boolean);
  const columns = 5;
  const perColumn = 5;
  wall.replaceChildren(...Array.from({ length: columns }, (_, column) => {
    const col = el('div', { className: 'hero-col' });
    for (let row = 0; row < perColumn; row += 1) {
      const src = images[(column * perColumn + row) % Math.max(images.length, 1)];
      col.append(src
        ? el('img', { src: getSafeImageUrl(src, ''), alt: '', width: 225, height: 338, loading: column < 2 && row < 2 ? 'eager' : 'lazy', decoding: 'async' })
        : el('div', { className: 'hero-tile skeleton' }));
    }
    return col;
  }));
}

function renderHeroFeature(anime, period = 'week', label = '') {
  const link = $('heroFeature');
  if (!link) return;
  if (!anime) {
    link.hidden = true;
    return;
  }
  link.href = createPosterCard(anime, { save: false }).querySelector('a').getAttribute('href');
  link.innerHTML = `<img src="${escapeHtml(getSafeImageUrl(anime.coverImage, '/favicon.svg'))}" alt="" width="44" height="62" />
    <span><small>${escapeHtml(label || `Most watched ${periodLabels[period].toLowerCase()}`)}</small><strong>${escapeHtml(anime.title)}</strong></span>`;
  link.hidden = false;
}

export function getFirstRankingItem(ranking) {
  const items = safeList(ranking?.items);
  return items.find(item => item && typeof item === 'object' && (item.animeId || item.slug)) || null;
}

async function hydrateRankingItem(item) {
  const malMatch = /^mal:(\d+)$/.exec(item?.animeId || '');
  if (malMatch) {
    try {
      const detail = await getAnimeDetails(Number(malMatch[1]));
      return { ...detail.anime, rankingViews: item.views };
    } catch {}
  }
  const search = await getAnimeDirectory({ query: item?.title || item?.slug, limit: 5 }).catch(() => ({ items: [] }));
  const match = safeList(search.items).find(anime =>
    anime.title?.toLowerCase() === item?.title?.toLowerCase() ||
    anime.slug === item?.slug
  );
  return match ? { ...match, rankingViews: item.views } : {
    id: item.animeId,
    malId: malMatch ? Number(malMatch[1]) : null,
    slug: item.slug,
    title: item.title || '',
    coverImage: '/favicon.svg',
    rankingViews: item.views,
  };
}

async function loadWeeklyHeroFeature() {
  const link = $('heroFeature');
  const activePeriod = 'week';
  try {
    const response = await fetch('/api/jikan?provider=unified&resource=global-popular-week&page=1&limit=20', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Global popular anime request failed (${response.status}).`);
    const ranking = await response.json();
    const first = safeList(ranking.data)[0];
    if (!first) {
      renderHeroFeature(null, activePeriod);
      return;
    }
    const anime = normalizeGlobalPopularHeroItem(first);
    if (!anime?.title) {
      renderHeroFeature(null, activePeriod);
      return;
    }
    renderHeroFeature(anime, activePeriod, ranking.label || `Most Popular ${periodLabels[activePeriod]}`);
  } catch (error) {
    console.warn('Weekly global popular anime could not be loaded.', error);
    if (link) link.hidden = true;
  }
}

function normalizeGlobalPopularHeroItem(item) {
  if (!item || typeof item !== 'object') return null;
  const malId = Number(item.malId);
  const anilistId = Number(item.anilistId);
  return {
    ...item,
    malId: Number.isInteger(malId) && malId > 0 ? malId : null,
    anilistId: Number.isInteger(anilistId) && anilistId > 0 ? anilistId : null,
    coverImage: item.coverImage || item.poster || item.image || '',
  };
}

/* ---------- Trending, popular, seasonal ---------- */
async function loadTrending() {
  const rail = $('trendingRail');
  showLoading(rail, 6);
  renderHeroWall([]);

  try {
    const ranking = await getRegionalTrending({ region: 'IN', page: 1, limit: 25 });
    const items = ranking.items;

    trendingCache = safeList(items);

    const subtitle = document.querySelector('#trendingHeading')?.nextElementSibling;
    if (subtitle) {
      const timestamp = ranking.lastUpdatedAt
        ? new Date(ranking.lastUpdatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
        : 'provider snapshot';
      const label = ranking.estimatedRegionalRanking === false
        ? ranking.label || 'Global provider fallback'
        : 'Estimated Indian popularity';
      subtitle.textContent = `${label} — ${timestamp}${ranking.stale ? ' (cached results)' : ''}. ${ranking.methodology?.[0] || 'Based on available provider and community signals.'}`;
    }

    fillPosters(rail, trendingCache, {
      limit: 10,
      ranked: true,
      eager: true,
    });

    renderHeroWall(trendingCache);
    renderSimilarSeeds(trendingCache);

    if (similarWaiting) { similarWaiting = false; loadSimilar(trendingCache[0]); }
  } catch (error) {
    console.error('Trending anime failed to load.', error);
    showError(rail, error?.message || null, loadTrending);
  }
}

async function loadPopular() {
  const rail = $('popularRail');
  showLoading(rail, 6);
  try {
    const { items } = await getAnimeDirectory({ orderBy: 'popularity', limit: 20 });
    fillPosters(rail, items, { limit: 18 });
  } catch (error) {
    console.error('Popular anime failed to load.', error);
    showError(rail, null, loadPopular);
  }
}

async function loadSeason(which = 'now') {
  const rail = $('seasonRail');
  const subtitle = $('seasonSubtitle');
  showLoading(rail, 6);
  const offset = which === 'previous' ? -1 : which === 'next' ? 1 : 0;
  const period = seasonFor(new Date(), offset);
  subtitle.textContent = which === 'next'
    ? `${seasonName(period)}: announced series, most anticipated first.`
    : `${seasonName(period)}: best rated first.`;
  try {
    const { items } = which === 'now'
      ? await getCurrentSeasonAnime({ limit: 24, orderBy: 'score', sort: 'desc' })
      : await getSeasonalAnime({ ...period, limit: 24, orderBy: which === 'next' ? 'members' : 'score', sort: 'desc' });
    fillPosters(rail, items, {
      limit: 18,
      empty: { title: `No ${seasonName(period)} listings yet`, message: 'The catalogue has not published this season. Try another tab.' },
    });
  } catch (error) {
    console.error('Seasonal anime failed to load.', error);
    showError(rail, null, () => loadSeason(which));
  }
}

function setupSeasonTabs() {
  const tabs = [...document.querySelectorAll('#seasonTabs [role="tab"]')];
  tabs.forEach(tab => tab.addEventListener('click', () => {
    tabs.forEach(other => other.setAttribute('aria-selected', String(other === tab)));
    loadSeason(tab.dataset.season);
  }));
  $('seasonTabs')?.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const index = tabs.indexOf(document.activeElement);
    if (index < 0) return;
    const next = tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });
}

/* ---------- Static discovery blocks ---------- */
function renderMoods() {
  const grid = $('moodGrid');
  if (!grid) return;
  grid.replaceChildren(...getProfilesByGroup('mood').map(profile => {
    const tile = el('a', { className: 'mood-tile', href: `/recommendations?profile=${profile.id}`, style: `--mood:${profile.color}` });
    tile.innerHTML = `<span class="mood-glyph" aria-hidden="true">${profile.glyph}</span><strong>${escapeHtml(profile.label)}</strong><span>${escapeHtml(profile.blurb)}</span>`;
    return tile;
  }));
}

function renderGenreCloud() {
  const cloud = $('genreCloud');
  if (!cloud) return;
  const arrow = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
  cloud.replaceChildren(...FEATURED_GENRE_SLUGS.map(getGenre).filter(Boolean).map(genre => {
    const link = el('a', { className: 'genre-link', href: getGenrePath(genre) });
    link.innerHTML = `<strong>${escapeHtml(genre.name)}</strong>${arrow}`;
    return link;
  }));
}

/* ---------- Lazy sections ---------- */
async function loadGems() {
  const rail = $('gemsRail');
  showLoading(rail, 6);
  try {
    const items = await getProfileRecommendations(getProfile('hidden-gems'), { limit: 18 });
    fillPosters(rail, items, { empty: { title: 'No hidden gems found', message: 'The catalogue did not return enough lesser-known titles. Try again later.' } });
  } catch (error) {
    showError(rail, null, loadGems);
  }
}

function renderSimilarSeeds(items) {
  const seeds = $('similarSeeds');
  if (!seeds || seeds.childElementCount) return;
  safeList(items).slice(0, 4).forEach(anime => {
    const chip = el('button', { className: 'chip', type: 'button', 'aria-pressed': 'false', text: anime.title });
    chip.addEventListener('click', () => loadSimilar(anime));
    seeds.append(chip);
  });
}

async function loadSimilar(seed) {
  const rail = $('similarRail');
  const because = $('similarBecause');
  if (!seed) {
    showState(rail, { title: 'Pick an anime to start', message: 'Choose one of the suggestions or search for a title you enjoyed.' });
    return;
  }
  document.querySelectorAll('#similarSeeds .chip').forEach(chip => chip.setAttribute('aria-pressed', String(chip.textContent === seed.title)));
  because.innerHTML = `Because you liked <strong>${escapeHtml(seed.title)}</strong>`;
  showLoading(rail, 6);
  try {
    const items = await getSimilarAnime(seed, { limit: 14 });
    fillPosters(rail, items, { empty: { title: 'No close matches', message: 'This title has unusual tags. Try another anime.' } });
  } catch (error) {
    showError(rail, null, () => loadSimilar(seed));
  }
}

function setupSimilarPicker() {
  const input = $('similarInput');
  const form = $('similarForm');
  form?.addEventListener('submit', event => event.preventDefault());
  const pick = async query => {
    if (!query) return;
    try {
      const { items } = await getAnimeDirectory({ query, limit: 5, orderBy: 'popularity' });
      const seed = safeList(items)[0];
      if (seed) loadSimilar(seed);
      else showState($('similarRail'), { title: `No anime called “${query}”`, message: 'Check the spelling or try the English title.' });
    } catch (error) {
      showError($('similarRail'), null, () => pick(query));
    }
  };
  attachSuggestions(input, { onSubmit: pick });
  // Selecting a suggestion would navigate to the detail page; on this picker we use it as the seed instead.
  input?.closest('.similar-picker')?.addEventListener('click', event => {
    const option = event.target.closest('.suggest-item');
    if (!option) return;
    event.preventDefault();
    input.value = option.querySelector('strong')?.textContent || '';
    pick(input.value);
  });
}

const COLLECTIONS = [
  { profile: 'reincarnation', title: 'Second lives', text: 'Heroes reborn with memories of a past life.' },
  { profile: 'revenge', title: 'Revenge stories', text: 'Betrayal, grudges and the long road to payback.' },
  { profile: 'intelligent', title: 'Big-brain protagonists', text: 'Strategists who win with plans, not power.' },
  { profile: 'survival', title: 'Survival games', text: 'Death games and disasters where only some make it out.' },
  { profile: 'relaxing', title: 'Comfort watches', text: 'Cosy, gentle series for winding down.' },
  { profile: 'weak-to-strong', title: 'Underdog rises', text: 'From weakest to strongest, one fight at a time.' },
];

async function loadCollections() {
  const grid = $('collectionsGrid');
  if (!grid) return;
  grid.replaceChildren(...COLLECTIONS.map(collection => {
    const card = el('a', { className: 'collection-card', href: `/recommendations?profile=${collection.profile}` });
    card.innerHTML = `<div class="collection-stack" aria-hidden="true">${'<span class="skeleton"></span>'.repeat(4)}</div>
      <div><h3>${escapeHtml(collection.title)}</h3><p>${escapeHtml(collection.text)}</p></div>`;
    return card;
  }));
  // Posters for each collection load one after another to stay within API limits.
  for (const [index, collection] of COLLECTIONS.entries()) {
    const stack = grid.children[index]?.querySelector('.collection-stack');
    try {
      const items = await getProfileRecommendations(getProfile(collection.profile), { limit: 4 });
      if (items.length) {
        stack.innerHTML = items.slice(0, 4).map(anime =>
          `<img src="${escapeHtml(getSafeImageUrl(anime.coverImage, '/favicon.svg'))}" alt="" width="88" height="132" loading="lazy" />`).join('');
      }
    } catch {
      stack.replaceChildren();
    }
  }
}

async function loadUpcoming() {
  const rail = $('upcomingRail');
  showLoading(rail, 6);
  try {
    const { items } = await getUpcomingAnime({ limit: 20 });
    fillPosters(rail, items, {
      limit: 16,
      note: anime => anime.releaseDate ? `Premieres ${formatDate(anime.releaseDate)}` : (anime.season ? `${anime.season} ${anime.releaseYear}` : 'Date to be announced'),
    });
  } catch (error) {
    showError(rail, null, loadUpcoming);
  }
}

/* Broadcast times from the catalogue are in Japan Standard Time (UTC+9). */
export function broadcastToLocal(broadcast, reference = new Date()) {
  const match = String(broadcast?.time || '').match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const days = ['sundays', 'mondays', 'tuesdays', 'wednesdays', 'thursdays', 'fridays', 'saturdays'];
  const dayIndex = days.indexOf(String(broadcast?.day || '').toLowerCase());
  if (dayIndex < 0) return null;
  const jstNow = new Date(reference.getTime() + 9 * 3600 * 1000);
  const diff = (dayIndex - jstNow.getUTCDay() + 7) % 7;
  const utc = Date.UTC(jstNow.getUTCFullYear(), jstNow.getUTCMonth(), jstNow.getUTCDate() + diff, Number(match[1]) - 9, Number(match[2]));
  return new Date(utc);
}

async function loadToday() {
  const list = $('todayList');
  list.innerHTML = '<div class="home-loading-state"><span class="home-loading-line"></span><span class="home-loading-line"></span><span class="home-loading-line"></span></div>';
  const weekday = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Tokyo' }).toLowerCase();
  try {
    const { items } = await getAnimeSchedules({ filter: weekday, limit: 25 });
    const entries = safeList(items)
      .map(anime => ({ anime, at: broadcastToLocal(anime.broadcast) }))
      .sort((a, b) => (a.at?.getTime() || Infinity) - (b.at?.getTime() || Infinity))
      .slice(0, 9);
    if (!entries.length) {
      showState(list, { title: 'Nothing scheduled today', message: 'Check the weekly schedule for upcoming episodes.', actionLabel: 'Open schedule', href: '/schedule' });
      return;
    }
    list.replaceChildren(...entries.map(({ anime, at }) => {
      const href = createPosterCard(anime, { save: false }).querySelector('a').getAttribute('href');
      const item = el('a', { className: 'today-item', href });
      const time = at ? at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'TBA';
      item.innerHTML = `<span class="today-time">${escapeHtml(time)}<small>${at ? escapeHtml(at.toLocaleDateString([], { weekday: 'short' })) : ''}</small></span>
        <img src="${escapeHtml(getSafeImageUrl(anime.coverImage, '/favicon.svg'))}" alt="" width="54" height="76" loading="lazy" />
        <span><strong>${escapeHtml(anime.title)}</strong><span>${escapeHtml([anime.type, anime.episodes ? `${anime.episodes} eps` : '', anime.studio].filter(Boolean).join(' · '))}</span></span>`;
      return item;
    }));
    $('todayNote').textContent = `Japanese ${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} broadcasts, shown in your local time.`;
  } catch (error) {
    showError(list, null, loadToday);
  }
}

async function loadEditorial() {
  const split = $('newsSplit');
  const grid = $('articlesGrid');
  if (!grid.querySelector('.article-card')) showLoading(grid, 3, 'article');
  try {
    const posts = await loadPublishedPosts(100);
    const news = postsInCategory(posts, 'Anime News').slice(0, 5);
    const used = new Set(news.map(post => post.id));
    if (news.length) {
      const lead = createArticleCard(news[0].id, news[0]);
      lead.classList.add('is-lead');
      const side = el('div', { className: 'side-list' });
      side.append(...news.slice(1).map(createSideStory));
      split.replaceChildren(lead, side);
    } else {
      showState(split, { title: 'No anime news yet', message: 'New announcements and release updates will appear here when published.' });
    }
    const editorial = posts.filter(post => !used.has(post.id)).slice(0, 6);
    if (editorial.length) grid.replaceChildren(...editorial.map(post => createArticleCard(post.id, post)));
    else showState(grid, { title: 'No articles yet', message: 'New reviews and guides appear here as soon as they are published.' });
  } catch (error) {
    console.error('Editorial sections failed to load.', error);
    if (!split.querySelector('.article-card')) {
      showError(split, 'Published anime news could not be loaded. Check the connection and try again.', loadEditorial);
    }
    if (!grid.querySelector('.article-card')) {
      showError(grid, 'Published editorial articles could not be loaded. Check the connection and try again.', loadEditorial);
    }
  }
}

const LAZY = { gems: loadGems, similar: () => (trendingCache.length ? loadSimilar(trendingCache[0]) : (similarWaiting = true)), collections: loadCollections, upcoming: loadUpcoming, today: loadToday, editorial: loadEditorial };

function setupLazySections() {
  const sections = [...document.querySelectorAll('[data-lazy]')];
  const run = section => {
    const loader = LAZY[section.dataset.lazy];
    delete section.dataset.lazy;
    loader?.();
  };
  if (!('IntersectionObserver' in window)) { sections.forEach(run); return; }
  const observer = new IntersectionObserver(entries => entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    observer.unobserve(entry.target);
    run(entry.target);
  }), { rootMargin: '600px 0px' });
  sections.forEach(section => observer.observe(section));
}

function init() {
  initializeAdaptiveTheme();
  setupMobileNav();
  attachSuggestions($('homeSearchInput'), { onSubmit: query => window.location.assign(query ? `/search.html?q=${encodeURIComponent(query)}` : '/search.html') });
  renderMoods();
  renderGenreCloud();
  setupSeasonTabs();
  setupSimilarPicker();
  document.querySelectorAll('.rail').forEach(enhanceRail);
  loadWeeklyHeroFeature();
  loadTrending().then(() => { loadPopular(); loadSeason('now'); });
  setupLazySections();
}

if (document.getElementById('homeTitle')) init();
