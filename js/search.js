import { 
  collection, 
  query, 
  where, 
  getDocs, 
  orderBy,
  limit,
  startAfter
} from 'firebase/firestore';
import { db, isConfigured, handleFirestoreError } from './firebase-init.js';
import { createAnimeCard, createArticleCard, setupMobileNav } from './ui.js';
import { getArticlePath } from './article-url.js';
import { getAnimePath } from './anime-url.js';
import { normalizeArticleSearchText, scoreArticleSearch } from './article-search.js';
import { getArticleCategories } from './article-editor-fields.js';
import { searchGlobal } from './global-search.js';

let allPublishedPosts = [];
let lastPostDoc = null;
let hasMorePosts = true;
let pendingPageRequest = null;
let usingFallback = false;
let isLoaded = false;
let animeResults = [];
let isAnimeLoaded = false;
let searchSuggestions = [];
let activeSuggestionIndex = -1;
let searchRequestId = 0;
const PAGE_SIZE = 50;

function ensureMetaTag(attribute, name, value) {
  const selector = `meta[${attribute}="${name}"]`;
  let tag = document.head.querySelector(selector);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attribute, name);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', value);
}

function ensureCanonical(url) {
  let canonical = document.head.querySelector('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = url;
}

function initSearchPage() {
  setupMobileNav();

  const searchInput = document.getElementById('searchInput');
  const searchForm = document.getElementById('searchForm');
  const suggestions = document.getElementById('searchSuggestions');
  const resultsContainer = document.getElementById('searchResultsContainer');

  const params = new URLSearchParams(window.location.search);
  const initialQuery = params.get('q') || '';
  const canonicalUrl = new URL('/search.html', 'https://www.animoro.in').toString();

  document.title = 'Search Anime Articles — Animoro';
  ensureMetaTag('name', 'description', 'Search Animoro for anime article titles, categories, authors, and topic coverage across the latest guides and reviews.');
  ensureMetaTag('name', 'robots', 'noindex, nofollow');
  ensureMetaTag('property', 'og:title', 'Search Anime Articles — Animoro');
  ensureMetaTag('property', 'og:description', 'Search Animoro for anime article titles, categories, authors, and topic coverage across the latest guides and reviews.');
  ensureMetaTag('property', 'og:url', canonicalUrl);
  ensureCanonical(canonicalUrl);

  if (searchInput) {
    searchInput.value = initialQuery;
    let debounceTimer;
    searchInput.addEventListener('input', (e) => {
      clearTimeout(debounceTimer);
      const term = e.target.value.trim();
      updateSearchUrl(term);
      debounceTimer = setTimeout(() => searchArticles(term), 180);
    });
    const clearButton = document.getElementById('searchClearBtn');
    if (clearButton) {
      clearButton.hidden = !initialQuery;
      clearButton.addEventListener('click', () => {
        searchInput.value = '';
        clearButton.hidden = true;
        updateSearchUrl('');
        searchArticles('');
        searchInput.focus();
      });
      searchInput.addEventListener('input', () => {
        clearButton.hidden = !searchInput.value.trim();
      });
    }
    searchInput.addEventListener('keydown', handleSearchKeydown);
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim()) renderSuggestions(searchInput.value.trim());
    });
  }

  if (searchForm) {
    searchForm.addEventListener('submit', event => {
      event.preventDefault();
      const term = searchInput?.value.trim() || '';
      if (term) {
        updateSearchUrl(term);
        searchArticles(term);
        closeSuggestions();
      }
    });
  }

  if (suggestions) {
    document.addEventListener('click', event => {
      if (!searchForm?.contains(event.target)) closeSuggestions();
    });
  }

  const loadMoreBtn = document.getElementById('loadMoreSearchResultsBtn');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', async () => {
      loadMoreBtn.disabled = true;
      loadMoreBtn.textContent = 'Searching older articles...';
      await loadNextPublishedPage();
      renderSearchResults();
      loadMoreBtn.disabled = false;
      loadMoreBtn.textContent = 'Search Older Articles';
    });
  }

  if (initialQuery) {
    searchArticles(initialQuery);
  }
}

async function searchArticles(term) {
  const resultsContainer = document.getElementById('searchResultsContainer');
  if (!resultsContainer) return;
  const requestId = ++searchRequestId;

  if (!term) {
    resultsContainer.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <p class="empty-state-desc">Type keywords above to search across titles, categories, authors, and tags.</p>
      </div>
    `;
    const animeContainer = document.getElementById('animeSearchResults');
    const animeSection = document.getElementById('animeSearchSection');
    if (animeContainer && animeSection) {
      animeContainer.replaceChildren();
      animeSection.hidden = true;
    }
    const resultsCount = document.getElementById('searchResultsCount');
    if (resultsCount) resultsCount.textContent = '';
    updateLoadMoreButton();
    return;
  }

  renderSearchLoading(term);

  await Promise.all([loadNextPublishedPage(), loadAnimePage()]);
  if (requestId !== searchRequestId) return;
  let globalResults = null;
  try {
    globalResults = await searchGlobal(term, { animeLimit: 24, articleLimit: 50 });
  } catch (error) {
    console.warn('Global search request failed.', error);
  }
  if (requestId !== searchRequestId) return;
  if (globalResults) renderGlobalSearchResults(term, globalResults);
  else renderSearchResults(term);
  renderSuggestions(term);
}

function updateSearchUrl(term) {
  const url = new URL(window.location.href);
  if (term) url.searchParams.set('q', term);
  else url.searchParams.delete('q');
  window.history.replaceState({}, '', url);
}

async function loadAnimePage() {
  if (isAnimeLoaded || !db) return;

  try {
    const snapshot = await getDocs(query(
      collection(db, 'anime'),
      where('visibility', '==', 'published'),
      limit(50)
    ));
    animeResults = snapshot.docs.map(document => ({
      id: document.id,
      ...document.data()
    }));
    isAnimeLoaded = true;
  } catch (error) {
    handleFirestoreError(error, 'list', 'anime');
    isAnimeLoaded = true;
  }
}

function loadNextPublishedPage() {
  if (pendingPageRequest) return pendingPageRequest;
  if (!hasMorePosts || !db) return Promise.resolve();

  pendingPageRequest = (async () => {
    try {
      let snap;
      if (!usingFallback) {
        const constraints = [
          where('status', '==', 'published'),
          orderBy('publishedAt', 'desc')
        ];
        if (lastPostDoc) constraints.push(startAfter(lastPostDoc));
        constraints.push(limit(PAGE_SIZE));

        try {
          snap = await getDocs(query(collection(db, 'posts'), ...constraints));
        } catch (orderErr) {
          console.warn('Ordered search query failed; using a limited fallback:', orderErr);
          usingFallback = true;
        }
      }

      if (usingFallback) {
        const constraints = [where('status', '==', 'published')];
        if (lastPostDoc) constraints.push(startAfter(lastPostDoc));
        constraints.push(limit(PAGE_SIZE));
        snap = await getDocs(query(collection(db, 'posts'), ...constraints));
      }

      allPublishedPosts.push(...snap.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })));
      lastPostDoc = snap.docs.at(-1) || lastPostDoc;
      hasMorePosts = snap.docs.length === PAGE_SIZE;
      isLoaded = true;
    } catch (error) {
      handleFirestoreError(error, 'list', 'posts');
      if (!isLoaded) renderSearchMessage('Unable to search articles. Please check your connection.');
      hasMorePosts = false;
    } finally {
      pendingPageRequest = null;
      updateLoadMoreButton();
    }
  })();
  return pendingPageRequest;
}

function renderSearchLoading(term) {
  const resultsContainer = document.getElementById('searchResultsContainer');
  if (!resultsContainer) return;
  const state = document.createElement('div');
  state.className = 'empty-state';
  state.style.gridColumn = '1 / -1';
  const message = document.createElement('p');
  message.className = 'empty-state-desc';
  message.textContent = `Searching for “${term}”...`;
  state.appendChild(message);
  resultsContainer.replaceChildren(state);
}

function renderGlobalSearchResults(term, globalResults) {
  const resultsContainer = document.getElementById('searchResultsContainer');
  const resultsCount = document.getElementById('searchResultsCount');
  const animeContainer = document.getElementById('animeSearchResults');
  const animeSection = document.getElementById('animeSearchSection');
  if (!resultsContainer) return;

  const animeMatches = globalResults.anime || [];
  const articleMatches = globalResults.articles || [];

  if (resultsCount) {
    resultsCount.textContent = `Found ${animeMatches.length} anime and ${articleMatches.length} matching article${articleMatches.length === 1 ? '' : 's'}.`;
  }

  if (animeContainer && animeSection) {
    animeContainer.replaceChildren();
    animeSection.hidden = animeMatches.length === 0;
    animeMatches.forEach(item => {
      animeContainer.appendChild(createAnimeCard(item.anime));
    });
  }

  resultsContainer.replaceChildren();
  if (!articleMatches.length) {
    renderSearchMessage(animeMatches.length
      ? 'No matching published articles found.'
      : 'No anime or articles found. Try another title, character, arc or topic.');
  } else {
    articleMatches.forEach(item => {
      resultsContainer.appendChild(createArticleCard(item.id, item.post));
    });
  }
  updateLoadMoreButton();
}

function renderSearchResults(term = document.getElementById('searchInput')?.value.trim() || '') {
  const resultsContainer = document.getElementById('searchResultsContainer');
  const resultsCount = document.getElementById('searchResultsCount');
  const animeContainer = document.getElementById('animeSearchResults');
  const animeSection = document.getElementById('animeSearchSection');
  if (!resultsContainer) return;

  const lower = normalizeArticleSearchText(term);
  if (!lower) {
    resultsContainer.replaceChildren();
    renderSearchMessage('Enter a search term with letters or numbers.');
    if (resultsCount) resultsCount.textContent = '';
    if (animeContainer && animeSection) {
      animeContainer.replaceChildren();
      animeSection.hidden = true;
    }
    updateLoadMoreButton();
    return;
  }

  const rankedPosts = allPublishedPosts
    .map(post => ({ post, score: scoreArticleSearch(post, lower) }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const matched = rankedPosts.map(({ post }) => post);
  const matchedAnime = animeResults.filter(anime => [
    anime.title,
    anime.slug,
    anime.synopsis,
    anime.studio,
    ...(anime.alternativeTitles || []),
    ...(anime.genres || []),
    ...(anime.tags || []),
  ].some(value => normalizeArticleSearchText(value).includes(lower)));

  if (resultsCount) {
    resultsCount.textContent = `Found ${matchedAnime.length} anime and ${matched.length} matching article${matched.length === 1 ? '' : 's'} in the loaded results.`;
  }

  if (animeContainer && animeSection) {
    animeContainer.replaceChildren();
    animeSection.hidden = matchedAnime.length === 0;
    matchedAnime.slice(0, 12).forEach(anime => {
      animeContainer.appendChild(createAnimeCard(anime));
    });
  }

  if (matched.length === 0) {
    resultsContainer.innerHTML = '';
    renderSearchMessage(matchedAnime.length > 0
      ? 'No matching articles found.'
      : hasMorePosts
      ? 'No matches in the articles loaded so far. Search older articles to continue.'
      : 'No articles found. Try another search.');
    updateLoadMoreButton();
    return;
  }

  resultsContainer.innerHTML = '';
  matched.forEach(post => {
    resultsContainer.appendChild(createArticleCard(post.id, post));
  });
  updateLoadMoreButton();
}

function renderSuggestions(term) {
  const container = document.getElementById('searchSuggestions');
  if (!container) return;
  const normalizedTerm = normalizeArticleSearchText(term);
  const anime = animeResults
    .filter(item => normalizeArticleSearchText(item.title).includes(normalizedTerm))
    .slice(0, 3)
    .map(item => ({ label: item.title, type: 'ANIME', href: getAnimePath(item) }));
  const articles = allPublishedPosts
    .filter(post => [
      post.title,
      post.slug,
      ...getArticleCategories(post),
      post.primaryKeyword,
      post.focusKeyword,
      ...(Array.isArray(post.secondaryKeywords) ? post.secondaryKeywords : []),
      ...(Array.isArray(post.keywords) ? post.keywords : []),
      ...(Array.isArray(post.relatedKeywords) ? post.relatedKeywords : []),
      ...(post.tags || []),
    ].some(value => normalizeArticleSearchText(value).includes(normalizedTerm)))
    .slice(0, 5)
    .map(post => ({ label: post.title, type: 'ARTICLE', href: getArticlePath(post) }));
  const categories = [...new Set(allPublishedPosts
    .flatMap(getArticleCategories)
    .filter(category => category.toLowerCase().includes(normalizedTerm)))]
    .slice(0, 2)
    .map(category => ({
      label: category,
      type: 'CATEGORY',
      href: `/category.html?category=${encodeURIComponent(category)}`
    }));

  searchSuggestions = [...anime, ...articles, ...categories];
  activeSuggestionIndex = -1;
  container.replaceChildren();

  if (!searchSuggestions.length) {
    closeSuggestions();
    return;
  }

  searchSuggestions.forEach((suggestion, index) => {
    const option = document.createElement('a');
    option.id = `search-suggestion-${index}`;
    option.className = 'search-suggestion';
    option.href = suggestion.href;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    const type = document.createElement('span');
    type.className = 'search-suggestion-type';
    type.textContent = suggestion.type;
    const label = document.createElement('span');
    label.textContent = suggestion.label;
    option.append(type, label);
    container.appendChild(option);
  });

  container.hidden = false;
  document.getElementById('searchInput')?.setAttribute('aria-expanded', 'true');
}

function handleSearchKeydown(event) {
  if (!searchSuggestions.length) return;

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    activeSuggestionIndex = (activeSuggestionIndex + direction + searchSuggestions.length) % searchSuggestions.length;
    updateActiveSuggestion();
  } else if (event.key === 'Escape') {
    closeSuggestions();
  } else if (event.key === 'Enter' && activeSuggestionIndex >= 0) {
    event.preventDefault();
    window.location.assign(searchSuggestions[activeSuggestionIndex].href);
  }
}

function updateActiveSuggestion() {
  const input = document.getElementById('searchInput');
  const options = document.querySelectorAll('#searchSuggestions [role="option"]');
  options.forEach((option, index) => {
    const isActive = index === activeSuggestionIndex;
    option.setAttribute('aria-selected', String(isActive));
    if (isActive) input?.setAttribute('aria-activedescendant', option.id);
  });
}

function closeSuggestions() {
  const container = document.getElementById('searchSuggestions');
  const input = document.getElementById('searchInput');
  if (container) container.hidden = true;
  input?.setAttribute('aria-expanded', 'false');
  input?.removeAttribute('aria-activedescendant');
}

function renderSearchMessage(message) {
  const resultsContainer = document.getElementById('searchResultsContainer');
  if (!resultsContainer) return;
  resultsContainer.innerHTML = `
    <div class="empty-state" style="grid-column: 1 / -1;">
      <p class="empty-state-desc">${message}</p>
    </div>
  `;
}

function updateLoadMoreButton() {
  const loadMoreBtn = document.getElementById('loadMoreSearchResultsBtn');
  if (loadMoreBtn) loadMoreBtn.style.display = hasMorePosts && isLoaded ? 'inline-flex' : 'none';
}

initSearchPage();
