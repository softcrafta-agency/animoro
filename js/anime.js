/**
 * /anime-list (catalogue) and /anime/:slug (detail) — ANIMORO 2.0.
 * Catalogue uses the shared browse controller; detail renders a cinematic profile
 * from the cached Tenrai service, with Firestore-managed records as fallback.
 */
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db, isConfigured, handleFirestoreError } from './firebase-init.js';
import { getAnimeCanonicalUrl, getAnimePath, getAnimeSlug, isValidAnimeDetailSlug } from './anime-url.js';
import { createArticleCard, setupMobileNav } from './ui.js';
import { attachMyListToggle, isFavorite, toggleFavorite } from './my-list.js';
import {
  getAnimeDetails, getAnimeCharacters, getAnimeStaff, getAnimeRecommendations, getAnimeDirectory,
} from './anime-api.js';
import { createAnimeListStructuredData } from './anime-page-seo.js';
import { createAnimeStructuredData } from './anime-structured-data.js';
import {
  el, icon, enhanceRail, fillPosters, showLoading, showError, formatScore, statusLabel, safeList, toast, setPageMeta,
} from './components.js';
import { createBrowser } from './browse.js';
import { getSimilarAnime } from './discovery-profiles.js';
import { loadPublishedPosts, postsAboutAnime } from './editorial-data.js';
import { getGenre, getGenrePath } from './genre-data.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';
import { attachSuggestions } from './shell.js';
import { mergeManualAnimeDetail } from './anime-detail-core.js';
import { initAnimeCollectionPage } from './anime-collection-page.js';

const ANIME_ID_PATTERN = /^(?<slug>[a-z0-9]+(?:-[a-z0-9]+)*)--(?<id>[1-9]\d*)$/i;
const $ = id => document.getElementById(id);

function getRequestedAnimeSlug() {
  const pathname = window.location.pathname;
  const prefix = pathname.startsWith('/anime/') ? '/anime/' : pathname.startsWith('/anime.html/') ? '/anime.html/' : '';
  if (!prefix) return '';
  const encoded = pathname.slice(prefix.length);
  if (!encoded || encoded.includes('/')) return '';
  try {
    const slug = decodeURIComponent(encoded);
    return slug.includes('\\') || !isValidAnimeDetailSlug(slug) ? '' : slug;
  } catch {
    return '';
  }
}

function setJsonLd(id, value) {
  let script = $(id);
  if (!script) {
    script = el('script', { id, type: 'application/ld+json' });
    document.head.append(script);
  }
  script.textContent = JSON.stringify(value);
}

/* ===================== Catalogue ===================== */
async function loadTopAnime() {
  const rail = $('topAnimeRail');
  showLoading(rail, 6);
  try {
    const { items } = await getAnimeDirectory({ orderBy: 'score', sort: 'desc', limit: 15 });
    fillPosters(rail, items, { limit: 10, ranked: true });
  } catch (error) {
    showError(rail, null, loadTopAnime);
  }
}

function initCatalogue() {
  const root = $('animeCatalogue');
  const input = $('animeSearchInput');
  attachSuggestions(input, { onSubmit: query => {
    window.location.assign(query ? `/search.html?q=${encodeURIComponent(query)}` : '/search.html');
  } });
  const popular = $('popularAnimeSection');
  const browser = createBrowser({
    root,
    searchInput: input,
    pageSize: 24,
    onState(state, items, response) {
      const filtered = Boolean(state.q || state.genre || state.type || state.status || state.year || state.season || state.minScore || state.letter || state.page > 1);
      popular.hidden = filtered;
      const methodology = $('indiaRankingMethodology');
      if (methodology) {
        if (state.sort === 'india') {
          const timestamp = response?.lastUpdatedAt
            ? new Date(response.lastUpdatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
            : 'provider snapshot';
          methodology.textContent = `Estimated popularity in India — ${timestamp}. ${response?.methodology?.[0] || 'Combines available provider and community signals.'}`;
          methodology.hidden = false;
        } else {
          methodology.hidden = true;
        }
      }
      setJsonLd('animeListJsonLd', createAnimeListStructuredData(items));
    },
  });
  $('animeSearchForm')?.addEventListener('submit', event => {
    event.preventDefault();
    browser.search(input.value);
  });
  enhanceRail(popular.querySelector('.rail'));
  loadTopAnime();
}

/* ===================== Detail ===================== */
async function loadManualAnimeDetail(slug) {
  if (!isConfigured || !db) return null;
  const snapshot = await getDocs(query(collection(db, 'anime'), where('visibility', '==', 'published')));
  const matches = snapshot.docs.filter(document => {
    const record = document.data();
    return typeof record.slug === 'string' &&
      record.deleted !== true && record.isDeleted !== true && record.deletedAt == null &&
      getAnimeSlug(record) === slug;
  });
  if (matches.length !== 1) return null;
  const manual = matches[0].data();
  const rating = Number(manual.rating);
  return {
    id: matches[0].id,
    source: 'manual',
    ...manual,
    ratingProvider: Number.isFinite(rating) && rating > 0 ? 'Animoro editorial' : '',
    ratingScale: Number.isFinite(rating) && rating > 0 ? 10 : null,
  };
}

function youtubeEmbed(url) {
  try {
    const parsed = new URL(url);
    const id = parsed.hostname.includes('youtu.be') ? parsed.pathname.slice(1) : parsed.searchParams.get('v') || parsed.pathname.split('/embed/')[1];
    return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : '';
  } catch {
    return '';
  }
}

function fact(label, value) {
  if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) return '';
  return `<div><dt>${escapeHtml(label)}</dt><dd>${value}</dd></div>`;
}

function genreChip(name) {
  const slug = String(name).toLowerCase().replace(/\s+/g, '-');
  const known = getGenre(slug);
  return known
    ? `<a class="chip chip-sm" href="${getGenrePath(known)}">${escapeHtml(name)}</a>`
    : `<a class="chip chip-sm" href="/discover?q=${encodeURIComponent(name)}">${escapeHtml(name)}</a>`;
}

function renderDetail(anime) {
  const app = $('animeDetailApp');
  const canonical = getAnimeCanonicalUrl(anime);
  const cover = getSafeImageUrl(anime.coverImage, '/favicon.svg');
  const score = formatScore(anime.rating);
  const themes = new Set((anime.themes || []).map(theme => theme.toLowerCase()));
  const genres = (anime.genres || []).filter(name => !themes.has(String(name).toLowerCase()));
  const altTitles = [anime.englishTitle && anime.englishTitle !== anime.title ? anime.englishTitle : '', anime.japaneseTitle, ...(anime.alternativeTitles || [])]
    .filter((value, index, list) => value && value !== anime.title && list.indexOf(value) === index).slice(0, 4);
  const trailer = youtubeEmbed(anime.trailerUrl);
  const synopsis = anime.synopsis || anime.description || anime.shortDescription || '';

  app.innerHTML = `
    <section class="detail-hero">
      <div class="detail-backdrop" aria-hidden="true"><img src="${escapeHtml(cover)}" alt="" /></div>
      <div class="container">
        <nav aria-label="Breadcrumb"><ol class="breadcrumb"><li><a href="/">Home</a></li><li><a href="/anime-list">Anime List</a></li><li><span aria-current="page">${escapeHtml(anime.title)}</span></li></ol></nav>
        <div class="detail-top">
          <div class="detail-poster"><img src="${escapeHtml(cover)}" alt="${escapeHtml(anime.title)} poster" width="300" height="450" /></div>
          <div class="detail-heading">
            <h1>${escapeHtml(anime.title || 'Anime')}</h1>
            ${altTitles.length ? `<p class="detail-alt">${altTitles.map(escapeHtml).join(' / ')}</p>` : ''}
            <div class="detail-stats">
              ${score ? `<span class="score" title="${escapeHtml(anime.ratingProvider ? `Score supplied by ${anime.ratingProvider}, normalized to a 10-point scale` : 'Rating provider not listed')}">${icon('star')}${escapeHtml(score)}<small>${anime.ratingProvider ? `Source: ${escapeHtml(anime.ratingProvider)}` : 'Source: not listed'}${anime.scoredBy ? ` · ${Number(anime.scoredBy).toLocaleString()} votes` : ''}</small></span>` : '<span class="muted">No supplied rating</span>'}
              ${anime.status ? `<span class="status-dot" data-status="${escapeHtml(anime.status)}">${escapeHtml(statusLabel(anime.status))}</span>` : ''}
              ${[anime.type, anime.releaseYear, anime.episodes ? `${anime.episodes} episodes` : ''].filter(Boolean).map(value => `<span>${escapeHtml(value)}</span>`).join('')}
            </div>
            ${genres.length ? `<div class="chip-row detail-genres">${genres.slice(0, 6).map(genreChip).join('')}</div>` : ''}
            <div class="detail-actions">
              <button class="btn btn-primary" id="detailListButton" type="button"></button>
              <button class="btn btn-ghost" id="detailFavButton" type="button" aria-pressed="false">${icon('heart')}<span>Favourite</span></button>
              <button class="btn btn-ghost" id="detailShareButton" type="button">${icon('share')}<span>Share</span></button>
              <a class="btn btn-quiet" href="#similarSection">${icon('spark')}<span>Similar anime</span></a>
            </div>
          </div>
        </div>
      </div>
    </section>
    <div class="container">
      <div class="detail-body">
        <div>
          <section aria-labelledby="synopsisHeading">
            <h2 id="synopsisHeading">Synopsis</h2>
            <p class="synopsis">${synopsis ? escapeHtml(synopsis) : 'No synopsis is available for this title yet.'}</p>
          </section>
          ${trailer ? `<section class="detail-section" aria-labelledby="trailerHeading"><h2 id="trailerHeading">Trailer</h2><div class="trailer"><iframe src="${escapeHtml(trailer)}" title="${escapeHtml(anime.title)} trailer" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div></section>` : ''}
          <section class="detail-section" id="charactersSection" aria-labelledby="charactersHeading" hidden><h2 id="charactersHeading">Characters &amp; voice cast</h2><div class="people-grid" id="charactersGrid"></div></section>
          <section class="detail-section" id="staffSection" aria-labelledby="staffHeading" hidden><h2 id="staffHeading">Staff</h2><div class="people-grid" id="staffGrid"></div></section>
          ${anime.relations?.length ? `<section class="detail-section" aria-labelledby="relatedHeading"><h2 id="relatedHeading">Related anime</h2><ul class="relation-list">${anime.relations.slice(0, 8).map(relation =>
            `<li><span>${escapeHtml(relation.relation)}</span><div>${relation.entries.slice(0, 4).map(entry =>
              `<a href="${escapeHtml(getAnimePath({ title: entry.title, malId: entry.malId }))}">${escapeHtml(entry.title)}</a>`).join(', ')}</div></li>`).join('')}</ul></section>` : ''}
        </div>
        <aside aria-label="Anime information">
          <div class="facts"><dl>
            ${fact('Format', escapeHtml(anime.type))}
            ${fact('Episodes', escapeHtml(anime.episodes))}
            ${fact('Duration', escapeHtml(anime.duration))}
            ${fact('Status', escapeHtml(statusLabel(anime.status)))}
            ${fact('Aired', escapeHtml(anime.airedLabel || anime.releaseYear))}
            ${fact('Season', anime.season && anime.releaseYear ? `<a href="/discover?season=${encodeURIComponent(anime.season.toLowerCase())}&year=${encodeURIComponent(anime.releaseYear)}">${escapeHtml(`${anime.season} ${anime.releaseYear}`)}</a>` : '')}
            ${fact('Studios', escapeHtml(anime.studio))}
            ${fact('Source', escapeHtml(anime.sourceMaterial))}
            ${fact('Themes', (anime.themes || []).map(escapeHtml).join(', '))}
            ${fact('Rating', escapeHtml(anime.ageRating))}
            ${fact('Popularity', anime.popularity ? `#${Number(anime.popularity).toLocaleString()}` : '')}
            ${fact('Watch', (anime.streaming || []).slice(0, 4).map(stream => `<a href="${escapeHtml(stream.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(stream.name)}</a>`).join(', '))}
          </dl></div>
        </aside>
      </div>

      <section class="section detail-section" id="similarSection" aria-labelledby="similarHeading">
        <div class="section-head"><div><h2 id="similarHeading">Similar anime</h2><p>Recommended by fans who watched ${escapeHtml(anime.title)}, plus titles sharing its genres.</p></div>
          <a class="section-link" href="/recommendations">More recommendations</a></div>
        <div class="rail"><div class="rail-track" id="similarRail"></div></div>
      </section>
      <section class="section" id="articlesSection" aria-labelledby="articlesHeading" hidden>
        <div class="section-head"><div><h2 id="articlesHeading">From the Animoro editors</h2></div><a class="section-link" href="/blogs.html">All articles</a></div>
        <div class="articles-grid" id="detailArticles"></div>
      </section>
    </div>`;

  app.hidden = false;
  $('animeCatalogue').hidden = true;
  window.dispatchEvent(new Event('animoro:page-ready'));

  // Metadata (server already rendered these for crawlers; keep the client in sync).
  const summary = synopsis || `Details for ${anime.title || 'this anime'} on Animoro.`;
  setPageMeta({ title: `${anime.title || 'Anime'}${anime.releaseYear ? ` (${anime.releaseYear})` : ''} | Animoro`, description: summary.slice(0, 180), canonical });
  if (cover.startsWith('https:')) {
    document.querySelector('meta[property="og:image"]')?.setAttribute('content', cover);
    document.querySelector('meta[name="twitter:image"]')?.setAttribute('content', cover);
  }
  $('animeListJsonLd')?.remove();
  $('animeFaqJsonLd')?.remove();
  setJsonLd('animeDetailJsonLd', createAnimeStructuredData(anime));

  // Actions
  const listItem = { ...anime, kind: 'anime' };
  attachMyListToggle($('detailListButton'), listItem, {
    render(button, state) {
      const saved = state === 'in' || state === 'removing';
      button.innerHTML = `${icon(saved ? 'check' : 'plus')}<span>${state === 'saving' ? 'Saving…' : state === 'removing' ? 'Removing…' : saved ? 'In My List' : 'Add to My List'}</span>`;
      button.setAttribute('aria-pressed', String(saved));
    },
    onError: message => toast(message, { href: `/login.html?redirect=${encodeURIComponent(window.location.pathname)}`, label: 'Log in' }),
  });
  const fav = $('detailFavButton');
  const syncFav = () => fav.setAttribute('aria-pressed', String(isFavorite(listItem)));
  syncFav();
  document.addEventListener('animoro-favorites-change', syncFav);
  fav.addEventListener('click', async () => {
    fav.disabled = true;
    try {
      const { favorite } = await toggleFavorite(listItem);
      toast(favorite ? `Added ${anime.title} to favourites.` : 'Removed from favourites.');
    } catch (error) {
      toast(error?.code === 'auth/no-current-user' ? 'Log in to save favourites.' : 'Could not update favourites. Try again.',
        error?.code === 'auth/no-current-user' ? { href: `/login.html?redirect=${encodeURIComponent(window.location.pathname)}`, label: 'Log in' } : {});
    } finally {
      fav.disabled = false;
      syncFav();
    }
  });
  $('detailShareButton').addEventListener('click', async () => {
    const data = { title: anime.title, text: `${anime.title} on Animoro`, url: canonical };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(canonical); toast('Link copied.'); }
    } catch (error) {
      if (error?.name !== 'AbortError') toast('Could not share. Copy the address bar link instead.');
    }
  });

  enhanceRail(app.querySelector('#similarSection .rail'));
  if (anime.malId) void loadPeople(anime).catch(error => console.warn('Character/staff data unavailable.', error));
  void loadSimilar(anime).catch(error => console.warn('Similar anime unavailable.', error));
  void loadRelatedArticles(anime).catch(error => console.warn('Related articles unavailable.', error));
}

function personCard(image, name, role, href) {
  const card = el(href ? 'a' : 'div', { className: 'person', href: href || undefined, target: href ? '_blank' : undefined, rel: href ? 'noopener noreferrer' : undefined });
  card.innerHTML = `<img src="${escapeHtml(getSafeImageUrl(image, '/favicon.svg'))}" alt="" width="52" height="72" loading="lazy" /><span><strong>${escapeHtml(name)}</strong><span>${escapeHtml(role)}</span></span>`;
  return card;
}

async function loadPeople(anime) {
  const [characters, staff] = await Promise.allSettled([getAnimeCharacters(anime.malId), getAnimeStaff(anime.malId)]);
  if (characters.status === 'fulfilled' && characters.value.items.length) {
    const list = characters.value.items
      .sort((a, b) => (a.role === 'Main' ? -1 : 0) - (b.role === 'Main' ? -1 : 0))
      .slice(0, 12)
      .map(entry => {
        const voice = (entry.voice_actors || []).find(actor => actor.language === 'Japanese') || entry.voice_actors?.[0];
        return personCard(entry.character?.images?.webp?.image_url || entry.character?.images?.jpg?.image_url,
          entry.character?.name || 'Unknown', [entry.role, voice?.person?.name ? `Voiced by ${voice.person.name}` : ''].filter(Boolean).join(' · '));
      });
    $('charactersGrid').replaceChildren(...list);
    $('charactersSection').hidden = false;
  }
  if (staff.status === 'fulfilled' && staff.value.items.length) {
    const list = staff.value.items.slice(0, 8).map(entry =>
      personCard(entry.person?.images?.jpg?.image_url, entry.person?.name || 'Unknown', (entry.positions || []).slice(0, 2).join(', ')));
    $('staffGrid').replaceChildren(...list);
    $('staffSection').hidden = false;
  }
}

async function loadSimilar(anime) {
  const rail = $('similarRail');
  showLoading(rail, 6);
  try {
    let items = [];
    if (anime.malId) {
      try {
        const { items: recs } = await getAnimeRecommendations(anime.malId);
        items = recs.slice(0, 14).map(entry => ({
          malId: entry.entry?.mal_id, title: entry.entry?.title || 'Anime', source: 'tenrai',
          coverImage: entry.entry?.images?.webp?.large_image_url || entry.entry?.images?.jpg?.large_image_url || entry.entry?.images?.jpg?.image_url,
          genres: [],
        })).filter(item => Number.isInteger(item.malId));
      } catch (error) {
        console.warn('Community recommendations unavailable; using genre similarity.', error);
      }
    }
    if (items.length < 6) items = [...items, ...await getSimilarAnime(anime, { limit: 14 })];
    fillPosters(rail, safeList(items).filter(item => item.malId !== anime.malId), {
      limit: 14,
      empty: { title: 'No similar titles yet', message: 'Browse this anime’s genres to find more like it.' },
    });
  } catch (error) {
    showError(rail, null, () => loadSimilar(anime));
  }
}

async function loadRelatedArticles(anime) {
  try {
    const posts = postsAboutAnime(await loadPublishedPosts(100), anime, 3);
    if (!posts.length) return;
    $('detailArticles').replaceChildren(...posts.map(post => createArticleCard(post.id, post)));
    $('articlesSection').hidden = false;
  } catch (error) {
    handleFirestoreError?.(error, 'list', 'posts');
  }
}

async function loadDetail(slug) {
  const catalogue = $('animeCatalogue');
  ['animeDirectoryControls', 'popularAnimeSection', 'animeDirectorySection', 'animePagination', 'animeListGuide', 'animeListFaq', 'animeListFreshness']
    .forEach(id => { const node = $(id); if (node) node.hidden = true; });
  try {
    const match = ANIME_ID_PATTERN.exec(slug);
    let anime = null;
    const renderedData = $('animeDetailData')?.textContent;
    if (renderedData) {
      try {
        const record = JSON.parse(renderedData);
        if (record && getAnimeSlug(record) === (match ? getAnimeSlug({ slug }) : slug)) anime = record;
      } catch (error) {
        console.warn('Server-rendered anime data was invalid.', error);
      }
    }
    const cleanSlug = getAnimeSlug({ slug });
    const manual = await loadManualAnimeDetail(cleanSlug).catch(manualError => {
      handleFirestoreError?.(manualError, 'fetch', `anime/${slug}`);
      return null;
    });
    if (!anime && match?.groups?.id) {
      ({ anime } = await getAnimeDetails(match.groups.id));
      if (Number(anime.malId) !== Number(match.groups.id)) {
        window.location.replace('/404.html');
        return;
      }
      anime = mergeManualAnimeDetail(anime, manual);
    } else if (!anime && manual) {
      anime = manual;
    } else if (!anime) {
      const { items } = await getAnimeDirectory({ query: slug, limit: 50 });
      const matches = items.filter(item => getAnimeSlug(item) === slug);
      if (matches.length === 1 && matches[0].malId) {
        const result = await getAnimeDetails(matches[0].malId);
        if (getAnimeSlug(result.anime) === slug) {
          anime = mergeManualAnimeDetail(result.anime, manual);
        }
      }
    }
    if (!anime) { window.location.replace('/404.html'); return; }
    try {
      renderDetail(anime);
    } catch (renderError) {
      console.warn('Could not enhance anime detail.', renderError);
      $('animeDetailApp').hidden = true;
      $('animeCatalogue').hidden = false;
      const detail = $('animeDetail');
      if (detail) detail.hidden = false;
    }
  } catch (error) {
    console.warn('Could not load anime detail.', error);
    let fallback = null;
    try { fallback = await loadManualAnimeDetail(slug); } catch (manualError) { handleFirestoreError(manualError, 'fetch', `anime/${slug}`); }
    if (fallback) {
      try {
        renderDetail(fallback);
        return;
      } catch (renderError) {
        console.warn('Could not render fallback anime detail.', renderError);
        $('animeDetailApp').hidden = true;
        $('animeCatalogue').hidden = false;
        const detail = $('animeDetail');
        if (detail) detail.hidden = false;
        return;
      }
    }
    if (Number(error?.status) === 404) { window.location.replace('/404.html'); return; }
    // Keep the server-rendered facts visible and offer a retry.
    const detail = $('animeDetail');
    detail.hidden = false;
    const retry = el('div', { className: 'state is-error', role: 'alert' }, `${icon('alert')}<h3>Full profile unavailable</h3><p>The anime service did not respond. Basic details are shown where available.</p>`);
    const button = el('button', { className: 'btn btn-ghost btn-sm', type: 'button', text: 'Try again' });
    button.addEventListener('click', () => { retry.remove(); loadDetail(slug); });
    retry.append(button);
    catalogue.append(retry);
  }
}

function initAnimePage() {
  setupMobileNav();
  if (document.body.dataset.animeCollection) {
    initAnimeCollectionPage();
    return;
  }
  const isDetailPath = window.location.pathname.startsWith('/anime/') || window.location.pathname.startsWith('/anime.html/');
  if (!isDetailPath) { initCatalogue(); return; }
  $('animeListJsonLd')?.remove();
  const slug = getRequestedAnimeSlug();
  if (!slug) { window.location.replace('/404.html'); return; }
  const canonical = getAnimeCanonicalUrl({ title: slug, slug });
  if (window.location.pathname !== new URL(canonical).pathname) {
    window.history.replaceState(window.history.state, '', new URL(canonical).pathname);
  }
  loadDetail(slug);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initAnimePage, { once: true });
else initAnimePage();
