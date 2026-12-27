import { createArticleCard, setupMobileNav } from './ui.js';
import { isValidArticleSlug } from './article-url.js';
import { isValidAnimeSlug } from './anime-url.js';
import {
  articleMatchesCategory,
  getBlogArticlePage,
  normalizeBlogCategory,
  sortBlogArticles,
} from './article-listing-core.js';

let firestoreRuntime = null;
let publishedPostsPromise = null;
let publishedPostsCache = null;
let selectedCategory = 'all';
let selectedAnimeSlug = '';
let currentSort = 'latest';
let displayedArticleCount = 0;
let renderGeneration = 0;
let clientListingActive = false;
const PAGE_SIZE = 9;
const VALID_SORTS = new Set(['latest', 'popular', 'oldest', 'az', 'za']);

async function getFirestoreRuntime() {
  if (!firestoreRuntime) {
    firestoreRuntime = Promise.all([
      import('firebase/firestore'),
      import('./firebase-init.js'),
    ]).then(([firestore, firebase]) => ({
      ...firebase,
      collection: firestore.collection,
      getDocs: firestore.getDocs,
      query: firestore.query,
      where: firestore.where,
    }));
  }
  return firestoreRuntime;
}

async function getPublishedPosts() {
  if (publishedPostsCache) return publishedPostsCache;
  if (!publishedPostsPromise) {
    publishedPostsPromise = (async () => {
      const runtime = await getFirestoreRuntime();
      const { collection, db, getDocs, isConfigured, query, where } = runtime;
      if (!isConfigured || !db) {
        throw new Error('Firebase is not configured for this page.');
      }

      const snapshot = await getDocs(query(
        collection(db, 'posts'),
        where('status', '==', 'published')
      ));
      publishedPostsCache = snapshot.docs
        .map(document => ({ id: document.id, ...document.data() }))
        .filter(post => post.status === 'published' && isValidArticleSlug(post.slug));
      return publishedPostsCache;
    })().catch(error => {
      publishedPostsPromise = null;
      throw error;
    });
  }
  return publishedPostsPromise;
}

function setActiveCategoryButton() {
  document.querySelectorAll('.filter-pill').forEach(pill => {
    const active = normalizeBlogCategory(pill.getAttribute('data-category')) === selectedCategory;
    pill.classList.toggle('active', active);
    pill.setAttribute('aria-pressed', String(active));
  });
}

function renderListing(container, { append = false } = {}) {
  const loadMoreButton = document.getElementById('loadMoreBlogsBtn');
  if (!append) {
    container.innerHTML = '';
    displayedArticleCount = 0;
  }
  const filteredAndSorted = sortBlogArticles(
    publishedPostsCache.filter(post =>
      articleMatchesCategory(post, selectedCategory) &&
      (!selectedAnimeSlug || post.animeSlug === selectedAnimeSlug)),
    currentSort
  );
  const page = Math.floor(displayedArticleCount / PAGE_SIZE) + 1;
  const posts = getBlogArticlePage(filteredAndSorted, page, PAGE_SIZE);

  if (!posts.length && !displayedArticleCount) {
    container.innerHTML = `
      <div class="empty-state" style="grid-column: 1 / -1;">
        <h3 class="empty-state-title">${selectedAnimeSlug ? 'No related articles found' : 'No stories found'}</h3>
        <p class="empty-state-desc">${selectedAnimeSlug ? 'There are no published Animoro articles linked to this anime yet.' : 'There are no articles published in this category yet. Check back soon!'}</p>
      </div>
    `;
  } else {
    posts.forEach(post => container.appendChild(createArticleCard(post.id, post)));
    displayedArticleCount += posts.length;
  }

  if (loadMoreButton) {
    loadMoreButton.textContent = 'Load More Articles';
    loadMoreButton.style.display = displayedArticleCount < filteredAndSorted.length
      ? 'inline-flex'
      : 'none';
  }
}

function renderListingError(container, error, runtime) {
  if (runtime?.handleFirestoreError) {
    runtime.handleFirestoreError(error, 'list', 'posts');
  } else {
    console.error('Could not load Firestore for the article listing.', error);
  }
  const loadMoreButton = document.getElementById('loadMoreBlogsBtn');
  if (loadMoreButton) loadMoreButton.style.display = 'none';
  const errorMessage = error instanceof Error ? error.message : String(error);
  container.innerHTML = `
    <div class="empty-state" style="grid-column: 1 / -1;">
      <h3 class="empty-state-title">Unable to load stories</h3>
      <p class="empty-state-desc" role="alert" data-listing-error>
        Could not load articles: ${escapeText(errorMessage)}
      </p>
    </div>
  `;
}

function escapeText(value) {
  const element = document.createElement('span');
  element.textContent = value;
  return element.innerHTML;
}

async function activateClientListing({ append = false } = {}) {
  const container = document.getElementById('blogsGridContainer');
  if (!container) return;

  clientListingActive = true;
  document.querySelector('.anime-pagination')?.remove();
  const generation = ++renderGeneration;
  if (publishedPostsCache) {
    renderListing(container, { append });
    container.removeAttribute('aria-busy');
    return;
  }

  if (!append) {
    container.innerHTML = '<div class="home-loading-state" role="status" aria-label="Loading articles"><span class="home-loading-line"></span><span class="home-loading-line"></span><span class="home-loading-line"></span></div>';
  }
  container.setAttribute('aria-busy', 'true');
  const runtime = await getFirestoreRuntime().catch(() => null);

  try {
    await getPublishedPosts();
    if (generation !== renderGeneration) return;
    renderListing(container, { append });
  } catch (error) {
    if (generation !== renderGeneration) return;
    renderListingError(container, error, runtime);
  } finally {
    if (generation === renderGeneration) {
      container.removeAttribute('aria-busy');
    }
  }
}

function setupFilterEvents() {
  document.querySelectorAll('.filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      const category = normalizeBlogCategory(pill.getAttribute('data-category'));
      if (!category) return;
      selectedCategory = category;
      displayedArticleCount = 0;
      setActiveCategoryButton();
      void activateClientListing();
    });
  });

  const sortSelect = document.getElementById('sortFilterSelect');
  if (sortSelect) {
    sortSelect.addEventListener('change', event => {
      const sort = event.target.value;
      if (!VALID_SORTS.has(sort)) return;
      currentSort = sort;
      displayedArticleCount = 0;
      void activateClientListing();
    });
  }

  const loadMoreButton = document.getElementById('loadMoreBlogsBtn');
  if (loadMoreButton) {
    loadMoreButton.addEventListener('click', () => {
      if (clientListingActive) {
        void activateClientListing({ append: true });
      }
    });
  }
}

function initBlogsPage() {
  setupMobileNav();
  const params = new URLSearchParams(window.location.search);
  selectedCategory = normalizeBlogCategory(params.get('category')) || 'all';
  const anime = params.get('anime');
  selectedAnimeSlug = isValidAnimeSlug(anime) ? anime : '';

  const sortSelect = document.getElementById('sortFilterSelect');
  if (sortSelect) sortSelect.value = currentSort;
  setActiveCategoryButton();
  setupFilterEvents();

  const container = document.getElementById('blogsGridContainer');
  if (container && !container.querySelector('.article-card, .empty-state')) {
    void activateClientListing();
  }
}

initBlogsPage();
