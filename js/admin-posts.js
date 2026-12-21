import { 
  collection, 
  getDocs, 
  doc, 
  deleteDoc, 
  updateDoc, 
  limit,
  query,
  serverTimestamp,
  writeBatch,
  where
} from 'firebase/firestore';
import { db, isConfigured, handleFirestoreError } from './firebase-init.js';
import { auth } from './auth-init.js';
import { verifyAdminStatus } from './auth.js';
import { formatDate, formatViews } from './ui.js';
import { escapeHtml, getSafeImageUrl } from './html-utils.js';
import { getArticlePath, normalizeArticleSlug } from './article-url.js';
import { normalizeAnimeSlug } from './anime-url.js';
import { ensureLegacyArticleCategories, getRegisteredCategories } from './category-data.js';
import { sanitizeArticleEditorHtml } from './article-content.js';
import {
  getArticleCategories,
  isValidArticleCategory,
  isValidFeaturedOrder,
  isValidSearchIntent,
  normalizeArticleTags,
} from './article-editor-fields.js';
import { setupAdminBulkEdit } from './admin-bulk-edit.js';
import { createAdminTableSelection, openBulkDeleteConfirmation } from './admin-table-selection.js';

let adminPostsList = [];
let currentFilter = 'all';
let currentStatus = 'all';
let currentSearch = '';
let currentAuthor = 'all';
let currentAuthorId = '';
let currentAuthorSlug = '';
let currentAuthorName = '';
let currentCategory = 'all';
let currentDateFrom = '';
let currentDateTo = '';
let currentSort = 'updated-desc';
let postsSearchDebounce = null;
let postsTableSelection = null;
let postsStatsCallback = () => {};
let registeredArticleCategoryNames = [];
let openQuickEdit = async () => {};
export function getAdminPostsLoadError(error) {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || '');
  const permissionDenied = code === 'permission-denied' ||
    /permission-denied|permission denied/i.test(message);
  if (permissionDenied) {
    return {
      title: 'Firestore Permission Denied (firestore.rules)',
      message: "Your Firebase Firestore database rejected the read request for the 'posts' collection. Confirm that firestore.rules is deployed and that this account has an 'admins/{uid}' document with role 'admin', or is an approved super admin.",
    };
  }
  return {
    title: 'Unable to load articles',
    message: message || 'An error occurred while fetching posts from Cloud Firestore.',
  };
}
const POST_BULK_EDIT_FIELDS = [
  { key: 'title', label: 'Article Title', required: true, maxLength: 200 },
  { key: 'slug', label: 'URL Slug', required: true, maxLength: 200 },
  { key: 'excerpt', label: 'Summary / Excerpt', type: 'textarea', maxLength: 1000 },
  { key: 'content', label: 'Article Body (HTML)', type: 'html', required: true, rows: 12, hint: 'Article HTML is sanitized before it is saved.' },
  { key: 'coverImage', label: 'Cover Image URL', type: 'url', hint: 'Use a direct HTTP(S) image URL. Existing uploaded images are not deleted.' },
  { key: 'category', label: 'Category', type: 'select', options: [] },
  { key: 'animeTitle', label: 'Related Anime' },
  { key: 'animeSlug', label: 'Anime Page Slug' },
  { key: 'seoTitle', label: 'SEO Title', maxLength: 200 },
  { key: 'seoDescription', label: 'SEO Description', type: 'textarea', maxLength: 1000 },
  { key: 'searchIntent', label: 'Search Intent', type: 'select', defaultValue: 'informational', options: [
    { value: 'informational', label: 'Informational' },
    { value: 'commercial', label: 'Commercial investigation' },
    { value: 'transactional', label: 'Transactional' },
    { value: 'navigational', label: 'Navigational' },
  ] },
  { key: 'authorName', label: 'Author Name' },
  { key: 'status', label: 'Status', type: 'select', options: [
    { value: 'published', label: 'Published' },
    { value: 'draft', label: 'Draft' },
  ] },
  { key: 'featured', label: 'Featured in Hero Slider', type: 'checkbox' },
  { key: 'featuredOrder', label: 'Slider Display Order', type: 'number', min: 0, step: 1, defaultValue: '1' },
  { key: 'tags', label: 'Tags (comma separated)' },
];

function notifyPostsStats() {
  postsStatsCallback({
    total: adminPostsList.length,
    published: adminPostsList.filter(post => post.status === 'published').length,
    draft: adminPostsList.filter(post => post.status === 'draft').length,
    featured: adminPostsList.filter(post => post.featured === true).length,
    totalViews: adminPostsList.reduce((sum, post) => sum + (Number(post.views) || 0), 0),
  }, adminPostsList);
}

export async function loadAdminPosts(onStatsLoaded = () => {}) {
  postsStatsCallback = onStatsLoaded;
  const tbody = document.getElementById('adminPostsTableBody');
  if (!tbody) return;

  if (!isConfigured || !db) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" style="text-align: center; padding: 36px; color: var(--text-secondary);">
          Firebase has not been configured with VITE_FIREBASE_* environment variables. Add the values and redeploy.
        </td>
      </tr>
    `;
    onStatsLoaded(
      { total: 0, published: 0, draft: 0, featured: 0, totalViews: 0 },
      [],
      { error: 'Firebase is not configured.' }
    );
    return;
  }

  tbody.innerHTML = `
    <tr>
      <td colspan="10" style="text-align: center; padding: 28px; color: var(--text-muted);">
        Fetching articles from Cloud Firestore...
      </td>
    </tr>
  `;

  try {
    const user = auth?.currentUser;
    if (!user) {
      throw Object.assign(new Error('Authentication is required to load articles.'), {
        code: 'unauthenticated',
      });
    }
    if (!await verifyAdminStatus(user)) {
      throw Object.assign(new Error('This account is not authorized to manage articles.'), {
        code: 'permission-denied',
      });
    }

    // Do not use orderBy(createdAt): documents missing createdAt would disappear
    // and the security rules would still need to evaluate every returned document.
    const q = query(collection(db, 'posts'));
    const snap = await getDocs(q);

    adminPostsList = snap.docs.map(d => ({
      id: d.id,
      ...d.data()
    }));

    // Client-side sort by createdAt or publishedAt descending
    adminPostsList.sort((a, b) => {
      const getTime = (p) => {
        const ts = p.createdAt || p.publishedAt;
        if (!ts) return 0;
        return ts.toDate ? ts.toDate().getTime() : new Date(ts).getTime();
      };
      return getTime(b) - getTime(a);
    });
    populatePostsFilters();

    // Calculate real stats
    const stats = {
      total: adminPostsList.length,
      published: adminPostsList.filter(p => p.status === 'published').length,
      draft: adminPostsList.filter(p => p.status === 'draft').length,
      featured: adminPostsList.filter(p => p.featured === true).length,
      totalViews: adminPostsList.reduce((sum, p) => sum + (p.views || 0), 0)
    };

    onStatsLoaded(stats, adminPostsList);
    renderPostsTable();
    renderFeaturedSliderManager();

  } catch (error) {
    handleFirestoreError(error, 'list', 'posts');
    try {
      onStatsLoaded(
        { total: 0, published: 0, draft: 0, featured: 0, totalViews: 0 },
        [],
        { error: error?.message || 'Could not load articles.' }
      );
    } catch (e) {
      console.warn("Could not fire stats callback on error:", e);
    }
    const loadError = getAdminPostsLoadError(error);
    tbody.innerHTML = `
      <tr>
        <td colspan="10" style="text-align: center; padding: 36px 20px; color: var(--text-primary);">
          <div style="max-width: 620px; margin: 0 auto;">
            <div style="font-size: 1.1rem; font-weight: 700; color: #f87171; margin-bottom: 8px;">
              ${escapeHtml(loadError.title)}
            </div>
            <p style="color: var(--text-secondary); font-size: 0.9rem; line-height: 1.6; margin-bottom: 16px;">
              ${escapeHtml(loadError.message)}
            </p>
            <div style="display: flex; gap: 12px; justify-content: center; flex-wrap: wrap;">
              <a href="#settings" class="btn-cta" style="padding: 8px 16px; font-size: 0.85rem;" onclick="document.querySelector('[data-tab=settings]')?.click()">
                Copy Firestore Rules in Settings &rarr;
              </a>
              <button class="action-btn-sm" style="padding: 8px 16px; font-size: 0.85rem;" onclick="window.location.reload()">
                Retry Connection
              </button>
            </div>
          </div>
        </td>
      </tr>
    `;
  }
}

export function setupPostsTableControls() {
  const openPostsBulkEdit = setupAdminBulkEdit({
    title: 'Bulk Edit Articles',
    fields: POST_BULK_EDIT_FIELDS,
    saveRecord: savePostBulkRecord,
    onComplete: async updatedIds => {
      await loadAdminPosts(postsStatsCallback);
      postsTableSelection?.removeSelectedIds(updatedIds);
    },
  });
  const showBulkEditor = async records => {
    try {
      await ensureLegacyArticleCategories();
      const categories = await getRegisteredCategories();
      registeredArticleCategoryNames = categories.map(category => category.name);
      const categoryField = POST_BULK_EDIT_FIELDS.find(field => field.key === 'category');
      categoryField.options = categories.map(category => ({ value: category.name, label: category.name }));
      openPostsBulkEdit(records);
    } catch (error) {
      handleFirestoreError(error, 'list', 'categories');
      alert(`Could not load categories for article editing: ${error.message}`);
    }
  };
  openQuickEdit = async postId => {
    const post = adminPostsList.find(item => item.id === postId);
    if (post) await showBulkEditor([post]);
  };
  postsTableSelection = createAdminTableSelection({
    collectionName: 'posts',
    tbodyId: 'adminPostsTableBody',
    selectAllId: 'postsSelectAll',
    selectedCountId: 'postsSelectedCount',
    bulkEditButtonId: 'postsBulkEditButton',
    bulkDeleteButtonId: 'postsBulkDeleteButton',
    paginationId: 'postsPagination',
    onSelectionChange: ids => {
      const publishButton = document.getElementById('postsBulkPublishButton');
      const unpublishButton = document.getElementById('postsBulkUnpublishButton');
      if (publishButton) publishButton.disabled = ids.length === 0;
      if (unpublishButton) unpublishButton.disabled = ids.length === 0;
    },
    onBulkDelete: ids => openBulkDeleteConfirmation({
      collectionName: 'posts',
      ids,
      label: 'articles',
      onComplete: async ({ deletedCount, missingCount, failed }) => {
        const failedIds = new Set(failed.map(item => item.id));
        const removedIds = new Set(ids.filter(id => !failedIds.has(id)));
        adminPostsList = adminPostsList.filter(post => !removedIds.has(post.id));
        notifyPostsStats();
        renderPostsTable();
        renderFeaturedSliderManager();
        postsTableSelection?.clearSelection();
        return { deletedCount, missingCount };
      },
    }),
    onBulkEdit: ids => showBulkEditor(adminPostsList.filter(post => ids.includes(post.id))),
  });
  document.getElementById('postsBulkPublishButton')?.addEventListener('click', () => {
    void updateSelectedPostStatuses(postsTableSelection?.getSelectedIds() || [], 'published');
  });
  document.getElementById('postsBulkUnpublishButton')?.addEventListener('click', () => {
    void updateSelectedPostStatuses(postsTableSelection?.getSelectedIds() || [], 'draft');
  });
  const filterBtns = document.querySelectorAll('.post-filter-btn');
  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      filterBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.getAttribute('data-filter');
      postsTableSelection?.resetPage();
      renderPostsTable();
    });
  });

  const searchInput = document.getElementById('postsSearchInput');
  const clearSearchButton = document.getElementById('postsClearSearch');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      clearTimeout(postsSearchDebounce);
      postsSearchDebounce = setTimeout(() => {
        currentSearch = e.target.value.toLowerCase().trim();
        if (clearSearchButton) clearSearchButton.hidden = !currentSearch;
        postsTableSelection?.resetPage();
        renderPostsTable();
      }, 180);
    });
  }
  clearSearchButton?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    currentSearch = '';
    clearSearchButton.hidden = true;
    postsTableSelection?.resetPage();
    renderPostsTable();
  });

  const authorFilter = document.getElementById('postsAuthorFilter');
  const categoryFilter = document.getElementById('postsCategoryFilter');
  const statusFilter = document.getElementById('postsStatusFilter');
  const sortFilter = document.getElementById('postsSort');
  const dateFrom = document.getElementById('postsDateFrom');
  const dateTo = document.getElementById('postsDateTo');
  const clearFiltersButton = document.getElementById('postsClearFilters');

  authorFilter?.addEventListener('change', () => {
    currentAuthor = authorFilter.value;
    currentAuthorId = '';
    currentAuthorSlug = '';
    currentAuthorName = '';
    postsTableSelection?.resetPage();
    renderPostsTable();
  });
  categoryFilter?.addEventListener('change', () => {
    currentCategory = categoryFilter.value;
    postsTableSelection?.resetPage();
    renderPostsTable();
  });
  statusFilter?.addEventListener('change', () => {
    currentStatus = statusFilter.value;
    postsTableSelection?.resetPage();
    renderPostsTable();
  });
  sortFilter?.addEventListener('change', () => {
    currentSort = sortFilter.value;
    postsTableSelection?.resetPage();
    renderPostsTable();
  });
  dateFrom?.addEventListener('change', () => {
    currentDateFrom = dateFrom.value;
    postsTableSelection?.resetPage();
    renderPostsTable();
  });
  dateTo?.addEventListener('change', () => {
    currentDateTo = dateTo.value;
    postsTableSelection?.resetPage();
    renderPostsTable();
  });
  clearFiltersButton?.addEventListener('click', () => {
    currentFilter = 'all';
    currentStatus = 'all';
    currentAuthor = 'all';
    currentAuthorId = '';
    currentAuthorSlug = '';
    currentAuthorName = '';
    currentCategory = 'all';
    currentDateFrom = '';
    currentDateTo = '';
    if (authorFilter) authorFilter.value = 'all';
    if (categoryFilter) categoryFilter.value = 'all';
    if (statusFilter) statusFilter.value = 'all';
    if (dateFrom) dateFrom.value = '';
    if (dateTo) dateTo.value = '';
    document.querySelectorAll('.post-filter-btn').forEach(button => {
      button.classList.toggle('active', button.dataset.filter === 'all');
    });
    postsTableSelection?.resetPage();
    renderPostsTable();
  });
  window.addEventListener('animoro:filter-author-articles', event => {
    const author = event.detail;
    if (!author?.id) return;
    currentFilter = 'all';
    currentStatus = 'all';
    currentAuthor = 'all';
    currentAuthorId = author.id;
    currentAuthorSlug = author.slug || '';
    currentAuthorName = author.name || '';
    currentCategory = 'all';
    currentDateFrom = '';
    currentDateTo = '';
    currentSearch = '';
    if (searchInput) searchInput.value = '';
    if (clearSearchButton) clearSearchButton.hidden = true;
    if (authorFilter) authorFilter.value = 'all';
    if (categoryFilter) categoryFilter.value = 'all';
    if (statusFilter) statusFilter.value = 'all';
    if (dateFrom) dateFrom.value = '';
    if (dateTo) dateTo.value = '';
    document.querySelectorAll('.post-filter-btn').forEach(button => {
      button.classList.toggle('active', button.dataset.filter === 'all');
    });
    postsTableSelection?.resetPage();
    renderPostsTable();
  });
}

async function updateSelectedPostStatuses(ids, status) {
  if (!ids.length) return;
  const user = auth?.currentUser;
  if (!db || !isConfigured || !user || !await verifyAdminStatus(user)) {
    alert('Admin permission and a configured Firebase connection are required.');
    return;
  }

  const posts = ids
    .map(id => adminPostsList.find(post => post.id === id))
    .filter(post => post && post.status !== status);
  if (!posts.length) {
    alert(`All selected articles are already ${status === 'published' ? 'published' : 'drafts'}.`);
    return;
  }

  const updatedIds = [];
  try {
    for (let index = 0; index < posts.length; index += 400) {
      const batchPosts = posts.slice(index, index + 400);
      const batch = writeBatch(db);
      batchPosts.forEach(post => {
        batch.update(doc(db, 'posts', post.id), {
          status,
          publishedAt: status === 'published' ? serverTimestamp() : null,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      batchPosts.forEach(post => {
        post.status = status;
        post.publishedAt = status === 'published' ? new Date() : null;
        post.updatedAt = new Date();
        updatedIds.push(post.id);
      });
    }

    postsTableSelection?.removeSelectedIds(updatedIds);
    notifyPostsStats();
    renderPostsTable();
    renderFeaturedSliderManager();
    alert(`${updatedIds.length} article${updatedIds.length === 1 ? '' : 's'} ${status === 'published' ? 'published' : 'unpublished'}.`);
  } catch (error) {
    handleFirestoreError(error, 'bulk-status-update', 'posts');
    postsTableSelection?.removeSelectedIds(updatedIds);
    if (updatedIds.length) {
      notifyPostsStats();
    }
    renderPostsTable();
    alert(updatedIds.length
      ? `${updatedIds.length} article${updatedIds.length === 1 ? '' : 's'} updated, but the remaining selected articles could not be changed: ${error.message}`
      : `Could not update selected articles: ${error.message}`);
  }
}

async function savePostBulkRecord(post, draft) {
  const user = auth?.currentUser;
  if (!db || !isConfigured || !user || !await verifyAdminStatus(user)) {
    throw new Error('Admin permission and a configured Firebase connection are required.');
  }
  const title = draft.title.trim();
  const slug = normalizeArticleSlug(draft.slug.trim() || title);
  if (!title || title.length > 200 || !slug || slug.length > 200) {
    throw new Error('Enter an article title and a valid URL slug (maximum 200 characters).');
  }
  let slugMatches;
  try {
    slugMatches = await getDocs(query(collection(db, 'posts'), where('slug', '==', slug), limit(2)));
  } catch (error) {
    handleFirestoreError(error, 'check-slug', 'posts');
    throw error;
  }
  if (slugMatches.docs.some(document => document.id !== post.id)) {
    throw new Error(`The slug "${slug}" is already used by another article.`);
  }

  const content = draft.content === (post.content || '')
    ? post.content
    : sanitizeArticleEditorHtml(draft.content).trim();
  if (!content || /data:image\//i.test(content)) {
    throw new Error('Article body must contain sanitized content without embedded data images.');
  }
  let coverImage = draft.coverImage.trim();
  if (coverImage) {
    let coverUrl;
    try {
      coverUrl = new URL(coverImage);
    } catch {
      throw new Error('Enter a complete cover image URL.');
    }
    if (!['http:', 'https:'].includes(coverUrl.protocol) || coverUrl.username || coverUrl.password) {
      throw new Error('Cover image URLs must use HTTP or HTTPS and cannot contain credentials.');
    }
    coverImage = coverUrl.toString();
  }
  const category = draft.category;
  if (!isValidArticleCategory(category, registeredArticleCategoryNames, post.category || '')) {
    throw new Error('Choose a registered article category.');
  }
  if (!['published', 'draft'].includes(draft.status)) throw new Error('Choose Published or Draft status.');
  if (draft.authorName.trim().length > 100) throw new Error('Author name must be 100 characters or fewer.');
  if (!isValidSearchIntent(draft.searchIntent)) throw new Error('Choose a supported search intent.');
  if (draft.featured && !isValidFeaturedOrder(draft.featuredOrder)) {
    throw new Error('Slider display order must be a non-negative whole number.');
  }
  const featuredOrder = isValidFeaturedOrder(draft.featuredOrder)
    ? Number(draft.featuredOrder)
    : isValidFeaturedOrder(String(post.featuredOrder ?? ''))
      ? post.featuredOrder
      : 1;

  const plainText = new DOMParser().parseFromString(content, 'text/html').body.textContent || '';
  let excerpt = draft.excerpt.trim();
  if (!excerpt) {
    excerpt = plainText.substring(0, 200).trim();
    if (plainText.length > 200) excerpt += '...';
  }
  const payload = {
    title,
    slug,
    excerpt: excerpt.substring(0, 1000),
    content,
    coverImage,
    category,
    categories: [category],
    animeTitle: draft.animeTitle.trim(),
    animeSlug: draft.animeSlug.trim() ? normalizeAnimeSlug(draft.animeSlug.trim()) : '',
    seoTitle: draft.seoTitle.trim(),
    seoDescription: draft.seoDescription.trim(),
    searchIntent: draft.searchIntent,
    authorName: draft.authorName.trim() || post.authorName || '',
    status: draft.status,
    featured: Boolean(draft.featured),
    featuredOrder,
    tags: normalizeArticleTags(draft.tags.split(',')),
    updatedAt: serverTimestamp(),
    publishedAt: draft.status === 'published'
      ? (post.status === 'published' ? post.publishedAt || post.createdAt || serverTimestamp() : serverTimestamp())
      : null,
  };
  if (coverImage !== (post.coverImage || '')) {
    payload.coverImageType = coverImage ? 'image/url' : null;
    payload.coverImageName = null;
    payload.coverImageSize = null;
    payload.coverImageWidth = null;
    payload.coverImageHeight = null;
  }

  try {
    await updateDoc(doc(db, 'posts', post.id), payload);
  } catch (error) {
    handleFirestoreError(error, 'update', `posts/${post.id}`);
    throw error;
  }
  return payload;
}

function getPostAuthorName(post) {
  if (typeof post.authorName === 'string' && post.authorName.trim()) return post.authorName.trim();
  if (typeof post.author === 'string' && post.author.trim()) return post.author.trim();
  if (post.author && typeof post.author === 'object') {
    if (typeof post.author.name === 'string' && post.author.name.trim()) return post.author.name.trim();
  }
  return 'Unknown Author';
}

function populatePostsFilters() {
  const authorFilter = document.getElementById('postsAuthorFilter');
  const categoryFilter = document.getElementById('postsCategoryFilter');
  if (authorFilter) {
    const authors = [...new Set(adminPostsList.map(post => getPostAuthorName(post)))].sort((a, b) => a.localeCompare(b));
    authorFilter.replaceChildren(new Option('All Authors', 'all'));
    authors.forEach(author => authorFilter.add(new Option(author, author)));
    authorFilter.value = currentAuthor;
  }
  if (categoryFilter) {
    const categories = [...new Set(adminPostsList.flatMap(post => getArticleCategories(post)).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
    categoryFilter.replaceChildren(new Option('All Categories', 'all'));
    categories.forEach(category => categoryFilter.add(new Option(category, category)));
    categoryFilter.value = currentCategory;
  }
}

function updatePostsActiveFilters() {
  const clearFiltersButton = document.getElementById('postsClearFilters');
  const activeFilters = document.getElementById('postsActiveFilters');
  const filters = [];
  if (currentSearch) filters.push(`Search: ${currentSearch}`);
  if (currentAuthorId) filters.push(`Author: ${currentAuthorName}`);
  else if (currentAuthor !== 'all') filters.push(`Author: ${currentAuthor}`);
  if (currentCategory !== 'all') filters.push(`Category: ${currentCategory}`);
  if (currentFilter !== 'all') filters.push(`Status: ${currentFilter === 'featured' ? 'Featured' : currentFilter}`);
  if (currentStatus !== 'all') filters.push(`Publication: ${currentStatus}`);
  if (currentDateFrom) filters.push(`From: ${currentDateFrom}`);
  if (currentDateTo) filters.push(`To: ${currentDateTo}`);
  if (activeFilters) activeFilters.textContent = filters.join(' · ');
  if (clearFiltersButton) {
    clearFiltersButton.hidden = currentAuthor === 'all' &&
      !currentAuthorId &&
      currentCategory === 'all' &&
      currentFilter === 'all' &&
      currentStatus === 'all' &&
      !currentDateFrom &&
      !currentDateTo;
  }
}

export function renderPostsTable() {
  const tbody = document.getElementById('adminPostsTableBody');
  if (!tbody) return;

  let filtered = [...adminPostsList];

  if (currentFilter === 'published') {
    filtered = filtered.filter(p => p.status === 'published');
  } else if (currentFilter === 'draft') {
    filtered = filtered.filter(p => p.status === 'draft');
  } else if (currentFilter === 'featured') {
    filtered = filtered.filter(p => p.featured === true);
  }
  if (currentStatus !== 'all') {
    filtered = filtered.filter(post => post.status === currentStatus);
  }

  if (currentAuthorId) {
    filtered = filtered.filter(post => {
      if (typeof post.authorId === 'string' && post.authorId) return post.authorId === currentAuthorId;
      if (typeof post.authorSlug === 'string' && post.authorSlug) return post.authorSlug === currentAuthorSlug;
      return getPostAuthorName(post).toLocaleLowerCase() === currentAuthorName.toLocaleLowerCase();
    });
  } else if (currentAuthor !== 'all') {
    filtered = filtered.filter(post => getPostAuthorName(post).toLowerCase() === currentAuthor.toLowerCase());
  }
  if (currentCategory !== 'all') {
    filtered = filtered.filter(post =>
      getArticleCategories(post).some(category => category.toLowerCase() === currentCategory.toLowerCase())
    );
  }
  if (currentSearch) {
    filtered = filtered.filter(post => {
      const searchable = [
        post.title,
        getPostAuthorName(post),
        post.slug,
        post.excerpt,
        post.description,
        post.content,
        post.seoTitle,
        post.seoDescription,
        post.primaryKeyword,
        post.focusKeyword,
        ...(Array.isArray(post.tags) ? post.tags : []),
        ...getArticleCategories(post),
        post.authorName,
        typeof post.author === 'object' ? post.author?.name : post.author,
      ].filter(value => typeof value === 'string').join(' ').toLowerCase();
      return searchable.includes(currentSearch);
    });
  }
  if (currentDateFrom || currentDateTo) {
    filtered = filtered.filter(post => {
      const timestamp = post.publishedAt || post.createdAt;
      if (!timestamp) return false;
      const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
      if (Number.isNaN(date.getTime())) return false;
      const day = date.toISOString().slice(0, 10);
      return (!currentDateFrom || day >= currentDateFrom) && (!currentDateTo || day <= currentDateTo);
    });
  }

  const getTimestamp = (post, field) => {
    const value = post[field];
    const date = value?.toDate instanceof Function ? value.toDate() : value ? new Date(value) : null;
    return date instanceof Date && !Number.isNaN(date.getTime()) ? date.getTime() : 0;
  };
  filtered.sort((left, right) => {
    if (currentSort === 'title-asc') {
      return String(left.title || '').localeCompare(String(right.title || ''));
    }
    if (currentSort === 'views-desc') {
      return (Number(right.views) || 0) - (Number(left.views) || 0);
    }
    const leftDate = currentSort === 'updated-desc'
      ? getTimestamp(left, 'updatedAt') || getTimestamp(left, 'createdAt') || getTimestamp(left, 'publishedAt')
      : getTimestamp(left, 'publishedAt') || getTimestamp(left, 'createdAt');
    const rightDate = currentSort === 'updated-desc'
      ? getTimestamp(right, 'updatedAt') || getTimestamp(right, 'createdAt') || getTimestamp(right, 'publishedAt')
      : getTimestamp(right, 'publishedAt') || getTimestamp(right, 'createdAt');
    return currentSort === 'date-asc' ? leftDate - rightDate : rightDate - leftDate;
  });

  const resultCount = document.getElementById('postsResultCount');
  if (resultCount) resultCount.textContent = `${filtered.length} article${filtered.length === 1 ? '' : 's'} found`;
  updatePostsActiveFilters(filtered.length);

  if (filtered.length === 0) {
    postsTableSelection?.render([], () => document.createElement('tr'), 9, 'No articles match the current filter or search criteria.');
    if (!postsTableSelection) tbody.innerHTML = '<tr><td colspan="10" style="text-align:center;padding:40px;color:var(--text-muted);">No articles match the current filter or search criteria.</td></tr>';
    return;
  }

  const renderPostRow = post => {
    const isPublished = post.status === 'published';
    const articlePath = getArticlePath(post);
    const title = escapeHtml(post.title || 'Untitled article');
    const coverImage = escapeHtml(getSafeImageUrl(
      post.coverImage,
      'https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=120&q=80'
    ));
    const postId = String(post.id);
    const encodedPostId = encodeURIComponent(postId);
    const authorName = escapeHtml(getPostAuthorName(post));
    const row = document.createElement('tr');
    row.dataset.id = post.id;
    row.innerHTML = `
        <td>
          <img class="table-thumb" src="${coverImage}" alt="${title}" width="120" height="90" loading="lazy" decoding="async" />
        </td>
        <td>
          <div style="font-weight: 600; color: var(--text-primary); max-width: 280px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
            ${title}
          </div>
          <div style="font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono);">
            ${escapeHtml(articlePath)}
          </div>
        </td>
        <td>
          <span style="font-size: 0.82rem; font-weight: 600; color: var(--text-primary);">${authorName}</span>
        </td>
        <td>
          <span style="font-size: 0.8rem; font-weight: 600; color: var(--text-secondary);">${escapeHtml(getArticleCategories(post).join(', ') || 'Anime')}</span>
        </td>
        <td>
          <span class="status-pill ${isPublished ? 'published' : 'draft'}">
            ${escapeHtml(post.status || 'draft')}
          </span>
        </td>
        <td>
          <button class="action-btn-sm toggle-featured-btn" data-id="${escapeHtml(postId)}" data-featured="${post.featured ? 'true' : 'false'}" title="Toggle Featured in Hero Slider">
            ${post.featured ? '⭐ Yes (# ' + escapeHtml(post.featuredOrder ?? 1) + ')' : '☆ No'}
          </button>
        </td>
        <td>
          <span style="font-family: var(--font-mono); font-weight: 600;">${escapeHtml(formatViews(post.views))}</span>
        </td>
        <td>
          <span style="font-size: 0.8rem;">${formatDate(post.publishedAt || post.createdAt)}</span>
        </td>
        <td>
          <div class="table-actions">
            <a href="admin-post-editor.html?id=${encodedPostId}" class="action-btn-sm" title="Edit Article">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path></svg>
              Edit
            </a>
            <button type="button" class="action-btn-sm" data-quick-edit="${escapeHtml(postId)}" title="Quick edit article fields">Quick edit</button>
            <a href="admin-post-editor.html?duplicate=${encodedPostId}" class="action-btn-sm" title="Duplicate as a new draft">Duplicate</a>
            ${isPublished ? `
              <a href="${escapeHtml(articlePath)}" target="_blank" class="action-btn-sm" title="View Published Article">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
              </a>
            ` : ''}
            <button class="action-btn-sm toggle-post-status-btn" data-id="${escapeHtml(postId)}" data-status="${isPublished ? 'published' : 'draft'}" title="${isPublished ? 'Unpublish Article' : 'Publish Article'}">
              ${isPublished ? 'Unpublish' : 'Publish'}
            </button>
            <button class="action-btn-sm delete delete-post-btn" data-id="${escapeHtml(postId)}" data-title="${title}" title="Delete Article">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
            </button>
          </div>
        </td>
      </tr>
    `;
    return row;
  };

  postsTableSelection?.render(filtered, renderPostRow, 9, 'No articles match the current filter or search criteria.');
  if (!postsTableSelection) tbody.replaceChildren(...filtered.map(renderPostRow));
  attachTableEventHandlers();
}

function attachTableEventHandlers() {
  document.querySelectorAll('[data-quick-edit]').forEach(button => {
    button.addEventListener('click', () => {
      void openQuickEdit(button.dataset.quickEdit);
    });
  });
  // Delete buttons
  document.querySelectorAll('.delete-post-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = e.currentTarget.getAttribute('data-id');
      const title = e.currentTarget.getAttribute('data-title');
      openDeleteConfirmationModal(id, title);
    });
  });

  // Featured toggle
  document.querySelectorAll('.toggle-featured-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const id = e.currentTarget.getAttribute('data-id');
      const current = e.currentTarget.getAttribute('data-featured') === 'true';
      await toggleFeaturedStatus(id, !current);
    });
  });

  document.querySelectorAll('.toggle-post-status-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const id = e.currentTarget.dataset.id;
      const currentStatus = e.currentTarget.dataset.status;
      await togglePostStatus(id, currentStatus === 'published' ? 'draft' : 'published');
    });
  });
}

async function togglePostStatus(id, newStatus) {
  if (!db) return;
  try {
    const user = auth?.currentUser;
    if (!user || !await verifyAdminStatus(user)) {
      throw new Error('Admin permission is required.');
    }
    await updateDoc(doc(db, 'posts', id), {
      status: newStatus,
      publishedAt: newStatus === 'published' ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
    const post = adminPostsList.find(item => item.id === id);
    if (post) {
      post.status = newStatus;
      post.publishedAt = newStatus === 'published' ? new Date() : null;
      post.updatedAt = new Date();
    }
    notifyPostsStats();
    renderPostsTable();
  } catch (error) {
    handleFirestoreError(error, 'update', `posts/${id}`);
    alert(error?.message || 'Could not update article status.');
  }
}

async function toggleFeaturedStatus(id, newStatus) {
  if (!db) return;
  try {
    await updateDoc(doc(db, 'posts', id), {
      featured: newStatus,
      featuredOrder: newStatus ? 1 : 99
    });
    // Update local state
    const post = adminPostsList.find(p => p.id === id);
    if (post) {
      post.featured = newStatus;
      post.featuredOrder = newStatus ? 1 : 99;
    }
    notifyPostsStats();
    renderPostsTable();
    renderFeaturedSliderManager();
  } catch (err) {
    handleFirestoreError(err, 'update', `posts/${id}`);
    alert("Could not update featured status. Check permissions.");
  }
}

export function renderFeaturedSliderManager() {
  const container = document.getElementById('featuredSliderManagerList');
  if (!container) return;

  const featured = adminPostsList
    .filter(p => p.featured === true)
    .sort((a, b) => (a.featuredOrder ?? 1) - (b.featuredOrder ?? 1));

  if (featured.length === 0) {
    container.innerHTML = `
      <div class="empty-state" style="padding: 32px 16px;">
        <h4 class="empty-state-title">No Articles in Hero Slider</h4>
        <p class="empty-state-desc">Click the ⭐ icon in the Posts table to add stories to the homepage slider.</p>
      </div>
    `;
    return;
  }

  container.replaceChildren(...featured.map((post, idx) => {
    const item = document.createElement('div');
    item.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:14px 18px;background:var(--bg-card);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);margin-bottom:10px;';
    const content = document.createElement('div');
    content.style.cssText = 'display:flex;align-items:center;gap:14px;';
    const slide = document.createElement('span');
    slide.style.cssText = 'font-weight:800;color:var(--accent-crimson);font-family:var(--font-display);';
    slide.textContent = `Slide ${idx + 1}`;
    const image = document.createElement('img');
    image.src = getSafeImageUrl(
      post.coverImage,
      'https://images.unsplash.com/photo-1578632767115-351597cf2477?auto=format&fit=crop&w=100&q=80'
    );
    image.alt = post.title || 'Untitled article';
    image.width = 50;
    image.height = 36;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.style.cssText = 'width:50px;height:36px;object-fit:cover;border-radius:var(--radius-sm);';
    const details = document.createElement('div');
    const title = document.createElement('div');
    title.style.cssText = 'font-weight:600;color:var(--text-primary);font-size:0.9rem;';
    title.textContent = post.title || 'Untitled article';
    const category = document.createElement('div');
    category.style.cssText = 'font-size:0.78rem;color:var(--text-muted);';
    category.textContent = getArticleCategories(post).join(', ') || 'Anime';
    details.append(title, category);
    content.append(slide, image, details);
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;align-items:center;gap:10px;';
    const button = document.createElement('button');
    button.className = 'action-btn-sm toggle-featured-btn';
    button.dataset.id = post.id;
    button.dataset.featured = 'true';
    button.style.cssText = 'color:#ef4444;border-color:rgba(239,68,68,0.3);';
    button.textContent = 'Remove from Slider';
    actions.appendChild(button);
    item.append(content, actions);
    return item;
  }));

  container.querySelectorAll('.toggle-featured-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const id = e.currentTarget.getAttribute('data-id');
      await toggleFeaturedStatus(id, false);
    });
  });
}

/**
 * Delete confirmation modal
 */
function openDeleteConfirmationModal(postId, title) {
  const modal = document.getElementById('deletePostModal');
  const titleSpan = document.getElementById('deletePostModalTitle');
  const confirmBtn = document.getElementById('confirmDeletePostBtn');
  const cancelBtn = document.getElementById('cancelDeletePostBtn');

  if (!modal) {
    if (confirm(`Are you sure you want to delete "${title}"? This cannot be undone.`)) {
      executeDelete(postId);
    }
    return;
  }

  if (titleSpan) titleSpan.textContent = `"${title}"`;
  modal.classList.add('show');

  const onConfirm = async () => {
    confirmBtn.removeEventListener('click', onConfirm);
    cancelBtn.removeEventListener('click', onCancel);
    modal.classList.remove('show');
    await executeDelete(postId);
  };

  const onCancel = () => {
    confirmBtn.removeEventListener('click', onConfirm);
    cancelBtn.removeEventListener('click', onCancel);
    modal.classList.remove('show');
  };

  confirmBtn.addEventListener('click', onConfirm);
  cancelBtn.addEventListener('click', onCancel);
}

async function executeDelete(postId) {
  if (!db) return;
  try {
    await deleteDoc(doc(db, 'posts', postId));
    adminPostsList = adminPostsList.filter(p => p.id !== postId);
    notifyPostsStats();
    postsTableSelection?.removeSelectedIds([postId]);
    renderPostsTable();
    renderFeaturedSliderManager();
  } catch (err) {
    handleFirestoreError(err, 'delete', `posts/${postId}`);
    alert("Delete failed. Make sure you have administrator permissions.");
  }
}
