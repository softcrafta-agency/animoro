import {
  ANIME_COLLECTIONS,
  COLLECTION_DIRECTORY,
  COLLECTION_PAGE_SIZE,
} from '../../js/anime-collections.js';
import { getAnimePath } from '../../js/anime-url.js';

const SITE_ORIGIN = 'https://www.animoro.in';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function animeId(anime) {
  if (Number.isInteger(Number(anime?.malId)) && Number(anime.malId) > 0) return `mal:${Number(anime.malId)}`;
  if (Number.isInteger(Number(anime?.anilistId)) && Number(anime.anilistId) > 0) return `anilist:${Number(anime.anilistId)}`;
  return '';
}

function imageUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch (error) {
    if (error instanceof TypeError) return '';
    throw error;
  }
}

function formattedScore(anime) {
  const score = Number(anime?.rating ?? anime?.score);
  return Number.isFinite(score) && score > 0 ? String(Number(score.toFixed(2))) : '';
}

function cardMeta(anime) {
  const year = anime.releaseYear || anime.year;
  const genres = Array.isArray(anime.genres) ? anime.genres.slice(0, 2).join(', ') : '';
  const members = Number(anime.members);
  return [year, genres, Number.isFinite(members) && members > 0 ? `${members.toLocaleString('en-US')} members` : '']
    .filter(Boolean)
    .slice(0, 3);
}

function verifiedAudioNote(anime) {
  if (anime.hindiDubStatus !== 'VERIFIED') return '';
  const evidence = anime.audioAvailability || {};
  const source = evidence.verificationSource ? ` by ${evidence.verificationSource}` : '';
  const date = evidence.lastVerifiedAt ? ` (${evidence.lastVerifiedAt.slice(0, 10)})` : '';
  return `Hindi audio verified${source}${date}`;
}

function renderAnimeCard(anime, rank, eager = false) {
  const title = escapeHtml(anime.title || 'Untitled anime');
  const href = escapeHtml(getAnimePath(anime));
  const image = imageUrl(anime.coverImage || anime.poster) || '/favicon.svg';
  const score = formattedScore(anime);
  const scoreBadge = score
    ? `<span class="poster-badge score" aria-label="${escapeHtml(`${score} out of ${anime.ratingScale || 10}, supplied by ${anime.ratingProvider || anime.sourceLabel || 'provider'}`)}"><span aria-hidden="true">&#9733;</span><span>${escapeHtml(score)}</span></span>`
    : '<span aria-hidden="true"></span>';
  const typeBadge = anime.type ? `<span class="poster-badge">${escapeHtml(anime.type)}</span>` : '';
  const meta = cardMeta(anime);
  const imageMarkup = `<img src="${escapeHtml(image)}" alt="${title} poster" width="300" height="420" ${eager ? 'fetchpriority="high" loading="eager"' : 'loading="lazy"'} decoding="async" />`;
  const note = verifiedAudioNote(anime);
  return `<article class="poster-card${rank ? ' is-ranked' : ''}">
    <a class="poster-link" href="${href}" aria-label="${title}">
      <div class="poster-frame">${imageMarkup}<div class="poster-badges">${scoreBadge}${typeBadge}</div>
      ${rank ? `<span class="poster-rank" aria-hidden="true">${rank}</span>` : ''}</div>
    </a>
    <h3 class="poster-title"><a href="${href}">${title}</a></h3>
    ${meta.length ? `<p class="poster-meta">${meta.map(value => `<span>${escapeHtml(value)}</span>`).join('')}</p>` : ''}
    ${note ? `<p class="poster-note">${escapeHtml(note)}</p>` : ''}
  </article>`;
}

function collectionPageHref(collection, page, genre, sort) {
  const params = new URLSearchParams();
  if (genre) params.set('genre', genre);
  if (sort !== 'recommended') params.set('sort', sort);
  if (page > 1) params.set('page', String(page));
  const query = params.toString();
  return `${collection.path}${query ? `?${query}` : ''}`;
}

function collectionStructuredData(collection, items, page) {
  const canonical = new URL(collection.path, `${SITE_ORIGIN}/`).href;
  const breadcrumbs = [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
    { '@type': 'ListItem', position: 2, name: 'Collections', item: `${SITE_ORIGIN}${COLLECTION_DIRECTORY.path}` },
    { '@type': 'ListItem', position: 3, name: collection.title, item: canonical },
  ];
  const pageStart = (page - 1) * COLLECTION_PAGE_SIZE;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonical}#page`,
        name: collection.title,
        description: collection.description,
        url: canonical,
        isPartOf: { '@type': 'WebSite', name: 'Animoro', url: `${SITE_ORIGIN}/` },
      },
      { '@type': 'BreadcrumbList', itemListElement: breadcrumbs },
      {
        '@type': 'ItemList',
        name: collection.title,
        itemListElement: items.map((anime, index) => ({
          '@type': 'ListItem',
          position: pageStart + index + 1,
          url: new URL(getAnimePath(anime), `${SITE_ORIGIN}/`).href,
          name: anime.title,
        })),
      },
    ],
  };
}

function directoryStructuredData() {
  const canonical = new URL(COLLECTION_DIRECTORY.path, `${SITE_ORIGIN}/`).href;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${canonical}#page`,
        name: COLLECTION_DIRECTORY.title,
        description: COLLECTION_DIRECTORY.description,
        url: canonical,
        isPartOf: { '@type': 'WebSite', name: 'Animoro', url: `${SITE_ORIGIN}/` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Collections', item: canonical },
        ],
      },
      {
        '@type': 'ItemList',
        name: COLLECTION_DIRECTORY.title,
        itemListElement: ANIME_COLLECTIONS.map((collection, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          url: new URL(collection.path, `${SITE_ORIGIN}/`).href,
          name: collection.title,
        })),
      },
    ],
  };
}

export function renderAnimeCollectionDirectory() {
  const links = ANIME_COLLECTIONS.map(collection => `
    <li>
      <h2><a href="${escapeHtml(collection.path)}">${escapeHtml(collection.title)}</a></h2>
      <p>${escapeHtml(collection.description)}</p>
      <p><strong>Ranking:</strong> ${escapeHtml(collection.criterion)}</p>
    </li>`).join('');
  return {
    title: `${COLLECTION_DIRECTORY.title} | Animoro`,
    description: COLLECTION_DIRECTORY.description,
    canonical: new URL(COLLECTION_DIRECTORY.path, `${SITE_ORIGIN}/`).href,
    content: `<nav aria-label="Breadcrumb"><ol class="breadcrumb"><li><a href="/">Home</a></li><li><span aria-current="page">Collections</span></li></ol></nav>
      <header class="page-hero"><h1>${escapeHtml(COLLECTION_DIRECTORY.title)}</h1><p>${escapeHtml(COLLECTION_DIRECTORY.introduction)}</p></header>
      <section class="section prose" aria-labelledby="animeCollectionsHeading">
        <h2 id="animeCollectionsHeading">Browse anime collections</h2>
        <ul>${links}</ul>
      </section>
      <section class="section prose" aria-labelledby="collectionMethodHeading">
        <h2 id="collectionMethodHeading">How these lists are made</h2>
        <p>Collection membership and ranking use catalogue fields from AniList or Jikan. Scores, votes, source material, popularity, and members are shown only when supplied by a provider. The Most Watched collection uses popularity and membership as a proxy, not as actual viewing figures.</p>
        <p>Hindi audio is included only when an explicit record identifies Hindi as an audio language and includes its verification source and date. Anime without that evidence remains unknown and is not described as Hindi dubbed.</p>
      </section>`,
    structuredData: directoryStructuredData(),
  };
}

export function renderAnimeCollectionContent({
  collection,
  items,
  allItems,
  page,
  totalItems,
  totalPages,
  selectedGenre = '',
  selectedSort = 'recommended',
  stale = false,
}) {
  const canonical = new URL(collection.path, `${SITE_ORIGIN}/`).href;
  const genres = [...new Set((allItems || []).flatMap(anime => Array.isArray(anime.genres) ? anime.genres : [])
    .filter(value => typeof value === 'string' && value.trim()))]
    .sort((left, right) => left.localeCompare(right, 'en'));
  const genreOptions = genres.map(genre =>
    `<option value="${escapeHtml(genre.toLowerCase())}"${genre.toLowerCase() === selectedGenre ? ' selected' : ''}>${escapeHtml(genre)}</option>`
  ).join('');
  const sortOptions = [
    ['recommended', 'Recommended'],
    ['rating', 'Top rated'],
    ['popularity', 'Most popular'],
    ['members', 'Most members'],
    ['year', 'Newest'],
    ['title', 'Title A to Z'],
  ].map(([value, label]) =>
    `<option value="${value}"${value === selectedSort ? ' selected' : ''}>${label}</option>`
  ).join('');
  const cards = items.map((anime, index) => renderAnimeCard(anime, page === 1 ? index + 1 : 0, page === 1 && index < 4)).join('');
  const emptyMessage = collection.strategy === 'hindi-verified'
    ? 'No anime with verifiable Hindi-audio evidence is available in this collection yet. Missing audio records remain unknown; subtitles or popularity are not evidence of a Hindi dub.'
    : selectedGenre
      ? 'No anime in this collection currently matches the selected genre.'
      : 'No titles currently meet this collection’s published criteria.';
  const pageLinks = [
    page > 1 ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(collectionPageHref(collection, page - 1, selectedGenre, selectedSort))}" rel="prev">Previous</a>` : '',
    `<span aria-current="page">Page ${page} of ${totalPages}</span>`,
    page < totalPages ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(collectionPageHref(collection, page + 1, selectedGenre, selectedSort))}" rel="next">Next</a>` : '',
  ].filter(Boolean).join('');
  const state = {
    collectionId: collection.id,
    items: allItems,
    pageSize: COLLECTION_PAGE_SIZE,
    page,
  };
  const safeState = JSON.stringify(state).replace(/</g, '\\u003c');
  const freshness = stale
    ? '<p class="anime-data-note" role="status">Showing the last successful cached collection data while a provider refresh is unavailable.</p>'
    : '';

  return {
    title: `${collection.title} | Animoro`,
    description: collection.description,
    canonical,
    content: `<nav aria-label="Breadcrumb"><ol class="breadcrumb"><li><a href="/">Home</a></li><li><a href="${escapeHtml(COLLECTION_DIRECTORY.path)}">Collections</a></li><li><span aria-current="page">${escapeHtml(collection.title)}</span></li></ol></nav>
      <header class="page-hero"><h1>${escapeHtml(collection.title)}</h1><p>${escapeHtml(collection.introduction)}</p></header>
      <section class="section prose collection-methodology" aria-labelledby="collectionCriteriaHeading">
        <h2 id="collectionCriteriaHeading">How this collection is ranked</h2>
        <p>${escapeHtml(collection.criterion)}</p>
        <p>${escapeHtml(collection.ranking)}</p>
        <p>Scores, source material, popularity, and membership are provider data; Animoro does not create ratings or infer view counts. <a href="${escapeHtml(COLLECTION_DIRECTORY.path)}">Browse all anime collections</a>.</p>
      </section>
      ${freshness}
      <section class="section" aria-labelledby="collectionResultsHeading">
        <div class="section-head"><div><h2 id="collectionResultsHeading">${escapeHtml(collection.title)} picks</h2><p><span data-collection-count>${items.length} of ${totalItems}</span> matching titles</p></div></div>
        <div class="results-bar collection-controls">
          <label for="collectionGenre">Filter by genre</label>
          <select class="select" id="collectionGenre" data-collection-genre>
            <option value="">All genres</option>${genreOptions}
          </select>
          <label for="collectionSort">Sort collection</label>
          <select class="select" id="collectionSort" data-collection-sort>${sortOptions}</select>
          <a class="btn btn-ghost btn-sm" href="${escapeHtml(collection.path)}">Reset filters</a>
        </div>
        <div class="poster-grid" data-collection-results aria-live="polite">${cards || `<p class="state collection-empty">${escapeHtml(emptyMessage)}</p>`}</div>
        <nav class="pagination" data-collection-pagination aria-label="Collection pages">${pageLinks}</nav>
      </section>
      <script id="animeCollectionData" type="application/json">${safeState}</script>`,
    structuredData: collectionStructuredData(collection, items, page),
  };
}
