import {
  collection,
  getDocs,
  query,
  orderBy,
} from 'firebase/firestore';
import { db, isConfigured, testConnection, handleFirestoreError } from './firebase-init.js';
import {
  createRegisteredCategory,
  ensureLegacyArticleCategories,
  getRegisteredCategories,
} from './category-data.js';
import { requireAdminAuth, logoutAdmin } from './auth.js';
import { loadAdminPosts, setupPostsTableControls } from './admin-posts.js';
import { renderPerformanceChart } from './analytics.js';
import { formatDate, formatViews } from './ui.js';
import { escapeHtml } from './html-utils.js';
import { getArticleCategories } from './article-editor-fields.js';
import { setupAnimeManager } from './admin-anime.js';
import { setupUpcomingManager } from './admin-upcoming.js';
import { setupVisitorAnalytics } from './admin-visitor-analytics.js';
import { setupAdminArticlePerformance } from './admin-article-performance.js';
import { setupAdminSeoCopilot } from './admin-seo-copilot.js';
import { setupAuthorManager } from './admin-authors.js';
import { setupEditorialCalendar, setEditorialCalendarArticles } from './admin-editorial-calendar.js';
import { setupNewsAutomation } from './admin-news-automation.js';
import { setupLiveManager } from './admin-live.js';
let currentAdmin = null;

async function initAdminDashboard() {
  requireAdminAuth(async (user) => {
    currentAdmin = user;
    updateAdminUserDisplay(user);
    setupVisitorAnalytics();
    setupAdminArticlePerformance();
    void setupAdminSeoCopilot();
    setupTabs();
    setupEditorialCalendar();
    setupMobileAdminNavigation();
    setupPostsTableControls();
    setupCategoryManager();
    setupAnimeManager();
    window.addEventListener('animoro:upcoming-anime-loaded', event => {
      renderDashboardUpcomingAnime(event.detail?.entries, event.detail?.error || '');
    });
    setupUpcomingManager();
    setupLiveManager();
    setupAuthorManager();
    setupNewsAutomation();
    setupFirebaseSettings();

    const logoutBtn = document.getElementById('adminLogoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', logoutAdmin);
    }

    // Load real data from Firestore
    await refreshDashboardData();
  });
}

function updateAdminUserDisplay(user) {
  const emailEl = document.getElementById('adminUserEmail');
  if (emailEl) {
    emailEl.textContent = user ? user.email : 'Setup Mode';
  }
}

function setupTabs() {
  const navItems = document.querySelectorAll('.admin-nav-item[data-tab]');
  const tabPanes = document.querySelectorAll('.admin-tab-pane');
  const pageTitle = document.getElementById('adminViewTitle');
  document.querySelectorAll('.admin-nav-item').forEach(item => {
    const label = item.textContent.trim();
    item.title = label;
    if (!item.hasAttribute('aria-label')) item.setAttribute('aria-label', label);
  });

  function activateTab(tabId, selectedNavItem = null) {
    const activeNavItem = selectedNavItem || [...navItems].find(item =>
      item.getAttribute('data-tab') === tabId &&
      !item.dataset.focusTarget &&
      item.dataset.openAnimeLists !== 'true'
    );
    navItems.forEach(item => {
      const active = item === activeNavItem;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });

    tabPanes.forEach(pane => {
      pane.style.display = pane.id === `tab-${tabId}` ? 'block' : 'none';
    });

    if (pageTitle) {
      const titles = {
        overview: 'Dashboard',
        'editorial-calendar': 'Editorial Calendar',
        analytics: 'Visitor Analytics',
        'seo-copilot': 'SEO Copilot',
        posts: 'Articles Management',
        'news-automation': 'News Automation',
        authors: 'Authors Management',
        anime: 'Anime Database',
        upcoming: 'Upcoming Anime',
        live: 'LIVE Management',
        categories: 'Categories & Tags',
        slider: 'Homepage & Featured Content',
        contacts: 'Contact Inquiries',
        settings: 'System Settings'
      };
      pageTitle.textContent = selectedNavItem?.dataset.focusTarget
        ? 'Search Console'
        : selectedNavItem?.dataset.openAnimeLists === 'true'
          ? 'Anime Lists'
          : titles[tabId] || 'Dashboard';
    }

    window.location.hash = tabId;
    if (tabId === 'analytics') {
      window.dispatchEvent(new Event('animoro:analytics-tab-open'));
    }
    if (tabId === 'posts') {
      window.dispatchEvent(new Event('animoro:articles-tab-open'));
    }
  }

  navItems.forEach(item => {
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.addEventListener('click', () => {
      const tab = item.getAttribute('data-tab');
      activateTab(tab, item);
      if (item.dataset.focusTarget) {
        requestAnimationFrame(() => document.getElementById(item.dataset.focusTarget)?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        }));
      }
      if (item.dataset.openAnimeLists === 'true') {
        requestAnimationFrame(() => document.getElementById('animeManageListsButton')?.click());
      }
      closeMobileAdminNavigation();
    });
    item.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      item.click();
    });
  });

  // Check initial hash
  const initialHash = window.location.hash.replace('#', '') || 'overview';
  activateTab(initialHash);
}

function setupMobileAdminNavigation() {
  const toggle = document.getElementById('adminMobileToggle');
  const backdrop = document.getElementById('adminSidebarBackdrop');
  const sidebar = document.getElementById('adminSidebar');
  if (!toggle || !backdrop || !sidebar) return;

  if (!window.matchMedia('(max-width: 768px)').matches) {
    toggle.setAttribute('aria-expanded', String(!document.body.classList.contains('admin-sidebar-collapsed')));
    toggle.setAttribute('aria-label', document.body.classList.contains('admin-sidebar-collapsed')
      ? 'Expand dashboard navigation'
      : 'Collapse dashboard navigation');
  }

  toggle.addEventListener('click', () => {
    if (window.matchMedia('(max-width: 768px)').matches) {
      const isOpen = sidebar.classList.toggle('open');
      backdrop.classList.toggle('show', isOpen);
      toggle.setAttribute('aria-expanded', String(isOpen));
      toggle.setAttribute('aria-label', isOpen ? 'Close dashboard navigation' : 'Open dashboard navigation');
      document.body.classList.toggle('admin-navigation-open', isOpen);
      return;
    }

    const isCollapsed = document.body.classList.toggle('admin-sidebar-collapsed');
    toggle.setAttribute('aria-expanded', String(!isCollapsed));
    toggle.setAttribute('aria-label', isCollapsed ? 'Expand dashboard navigation' : 'Collapse dashboard navigation');
  });

  backdrop.addEventListener('click', closeMobileAdminNavigation);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeMobileAdminNavigation();
  });
}

function closeMobileAdminNavigation() {
  const sidebar = document.getElementById('adminSidebar');
  const backdrop = document.getElementById('adminSidebarBackdrop');
  const toggle = document.getElementById('adminMobileToggle');
  if (!sidebar || !backdrop || !toggle) return;

  sidebar.classList.remove('open');
  backdrop.classList.remove('show');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-label', 'Open dashboard navigation');
  document.body.classList.remove('admin-navigation-open');
}

async function refreshDashboardData() {
  const postsRequest = loadAdminPosts((stats, posts, dataState = {}) => {
    const loadedPosts = Array.isArray(posts) ? posts : [];
    const dashboardError = document.getElementById('dashboardArticlesError');
    if (dashboardError) {
      dashboardError.textContent = dataState.error
        ? `Article data could not be loaded: ${dataState.error}`
        : '';
      dashboardError.hidden = !dataState.error;
    }
    window.dispatchEvent(new CustomEvent('animoro:admin-posts-loaded', {
      detail: { posts: loadedPosts, error: dataState.error || '' },
    }));
    setEditorialCalendarArticles(loadedPosts, dataState.error || '');
    renderDashboardArticleLists(loadedPosts, dataState.error || '');

    // Update KPI Cards with real Firestore data
    setKpiValue('kpiTotalPosts', dataState.error ? '—' : stats.total);
    setKpiValue('kpiTotalViews', dataState.error ? '—' : formatViews(stats.totalViews));
    setKpiValue('kpiPublished', dataState.error ? '—' : stats.published);
    setKpiValue('kpiDrafts', dataState.error ? '—' : stats.draft);
    setKpiValue('kpiFeatured', dataState.error ? '—' : stats.featured);

    // Render Analytics Chart
    if (dataState.error) {
      const chart = document.getElementById('analyticsChartContainer');
      if (chart) chart.textContent = 'Article view data could not be loaded.';
    } else {
      renderPerformanceChart('analyticsChartContainer', loadedPosts.filter(p => p.status === 'published'));
    }

    // Render Top Performing Articles Table
    renderTopPerformingTable(loadedPosts, dataState.error || '');
  });

  void loadCategories();
  void loadContactMessages();
  await postsRequest;
}

function getTimestampMillis(value) {
  const date = value?.toDate instanceof Function
    ? value.toDate()
    : value ? new Date(value) : null;
  return date instanceof Date && !Number.isNaN(date.getTime()) ? date.getTime() : 0;
}

function renderDashboardArticleLists(posts, error = '') {
  const lists = [
    { id: 'dashboardRecentArticles', timestamp: post => post.createdAt || post.publishedAt },
    { id: 'dashboardUpdatedArticles', timestamp: post => post.updatedAt || post.createdAt || post.publishedAt },
  ];

  lists.forEach(({ id, timestamp }) => {
    const container = document.getElementById(id);
    if (!container) return;
    const records = [...posts]
      .sort((left, right) => getTimestampMillis(timestamp(right)) - getTimestampMillis(timestamp(left)))
      .slice(0, 5);
    container.replaceChildren();
    if (error) {
      container.textContent = `Article records could not be loaded: ${error}`;
      return;
    }
    if (!records.length) {
      container.textContent = 'No articles are available yet.';
      return;
    }

    records.forEach(post => {
      const link = document.createElement('a');
      link.className = 'dashboard-article-row';
      link.href = `admin-post-editor.html?id=${encodeURIComponent(post.id)}`;
      const details = document.createElement('span');
      details.className = 'dashboard-article-details';
      const title = document.createElement('strong');
      title.textContent = post.title || 'Untitled article';
      const meta = document.createElement('small');
      meta.textContent = `${post.authorName || 'Unknown author'} · ${formatDate(timestamp(post))}`;
      const status = document.createElement('span');
      status.className = `status-pill ${post.status === 'published' ? 'published' : 'draft'}`;
      status.textContent = post.status === 'published' ? 'Published' : 'Draft';
      details.append(title, meta);
      link.append(details, status);
      container.appendChild(link);
    });
  });
}

function renderDashboardUpcomingAnime(entries, error = '') {
  const container = document.getElementById('dashboardUpcomingAnime');
  if (!container) return;
  container.replaceChildren();
  if (error) {
    container.textContent = 'Upcoming anime records could not be loaded.';
    return;
  }
  const records = Array.isArray(entries)
    ? [...entries]
      .sort((left, right) => getTimestampMillis(right.updatedAt || right.createdAt) -
        getTimestampMillis(left.updatedAt || left.createdAt))
      .slice(0, 5)
    : [];
  if (!records.length) {
    container.textContent = 'No upcoming anime records are available yet.';
    return;
  }

  records.forEach(record => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dashboard-article-row';
    const details = document.createElement('span');
    details.className = 'dashboard-article-details';
    const title = document.createElement('strong');
    title.textContent = record.title || 'Untitled anime';
    const meta = document.createElement('small');
    const release = [record.season, record.releaseYear].filter(Boolean).join(' ');
    meta.textContent = [record.releaseStatus || 'Release status not set', release].filter(Boolean).join(' · ');
    details.append(title, meta);
    const status = document.createElement('span');
    status.className = `status-pill ${record.status === 'published' ? 'published' : 'draft'}`;
    status.textContent = record.status === 'published' ? 'Published' : 'Draft';
    button.append(details, status);
    button.addEventListener('click', () => {
      document.querySelector('.admin-nav-item[data-tab="upcoming"]')?.click();
    });
    container.appendChild(button);
  });
}

function setKpiValue(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val !== undefined ? val : '0';
}

function renderTopPerformingTable(posts, error = '') {
  const tbody = document.getElementById('topPerformingTableBody');
  if (!tbody) return;

  if (error) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 28px; color: var(--accent-crimson);">Article performance data could not be loaded.</td></tr>';
    return;
  }

  const published = posts
    .filter(p => p.status === 'published')
    .sort((a, b) => (b.views || 0) - (a.views || 0))
    .slice(0, 5);

  if (published.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: 28px; color: var(--text-muted);">
          No published articles to display. Published articles will be ranked here by real reader views.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = published.map((post, idx) => `
    <tr>
      <td style="font-weight: 800; color: var(--accent-crimson);">#${idx + 1}</td>
      <td>
        <div style="font-weight: 600; color: var(--text-primary);">${escapeHtml(post.title || 'Untitled article')}</div>
      </td>
      <td>${escapeHtml(getArticleCategories(post).join(', ') || 'Anime')}</td>
      <td style="font-family: var(--font-mono); font-weight: 700; color: #fff;">${escapeHtml(formatViews(post.views))} views</td>
      <td>${formatDate(post.publishedAt || post.createdAt)}</td>
      <td><span class="status-pill published">Published</span></td>
    </tr>
  `).join('');
}

/**
 * Categories Manager
 */
function setupCategoryManager() {
  const addForm = document.getElementById('addCategoryForm');
  if (!addForm) return;

  document.getElementById('refreshCategories')?.addEventListener('click', () => {
    void loadCategories();
  });

  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const nameInput = document.getElementById('newCategoryName');
    const descInput = document.getElementById('newCategoryDesc');
    const submitButton = addForm.querySelector('button[type="submit"]');
    const name = nameInput.value.trim();
    const desc = descInput.value.trim();

    if (!name) return;

    try {
      if (submitButton) submitButton.disabled = true;
      await createRegisteredCategory(name, desc);
      nameInput.value = '';
      descInput.value = '';
      if (await loadCategories()) {
        alert(`Category "${name}" added successfully.`);
      } else {
        alert(`Category "${name}" was saved, but the registered categories list could not be refreshed.`);
      }
    } catch (err) {
      handleFirestoreError(err, 'create', 'categories');
      alert("Could not add category: " + err.message);
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

async function loadCategories() {
  const tbody = document.getElementById('categoriesTableBody');
  const status = document.getElementById('categoriesStatus');
  if (!tbody) return false;

  if (status) status.textContent = 'Loading categories...';
  tbody.innerHTML = `
    <tr>
      <td colspan="4" style="text-align: center; padding: 24px; color: var(--text-muted);">
        Loading categories...
      </td>
    </tr>
  `;

  try {
    await ensureLegacyArticleCategories();
    const categories = await getRegisteredCategories();
    setKpiValue('kpiCategories', String(categories.length));

    if (categories.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align: center; padding: 24px; color: var(--text-muted);">
            No categories registered in Firestore yet.
          </td>
        </tr>
      `;
      if (status) status.textContent = 'No categories are registered yet.';
      return true;
    }

    tbody.innerHTML = categories.map(category => {
      return `
        <tr>
          <td style="font-weight: 600; color: var(--text-primary);">${escapeHtml(category.name)}</td>
          <td style="font-family: var(--font-mono); font-size: 0.82rem; color: var(--text-muted);">${escapeHtml(category.slug)}</td>
          <td>${escapeHtml(category.description || '—')}</td>
          <td>${formatDate(category.createdAt)}</td>
        </tr>
      `;
    }).join('');
    if (status) status.textContent = `${categories.length} registered categor${categories.length === 1 ? 'y' : 'ies'}.`;
    return true;
  } catch (err) {
    handleFirestoreError(err, 'list', 'categories');
    if (status) status.textContent = `Could not load categories: ${err.message}`;
    tbody.innerHTML = `
      <tr>
        <td colspan="4" style="text-align: center; padding: 24px; color: var(--accent-crimson);">
          Could not load registered categories. Use Refresh categories to try again.
        </td>
      </tr>
    `;
    return false;
  }
}

/**
 * Contact Inquiries Inbox
 */
async function loadContactMessages() {
  const tbody = document.getElementById('contactsTableBody');
  if (!tbody || !db) return;

  try {
    const q = query(collection(db, 'contacts'), orderBy('createdAt', 'desc'));
    const snap = await getDocs(q);

    if (snap.empty) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; padding: 32px; color: var(--text-muted);">
            No inquiries received yet. Messages sent via contact.html will appear here.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = snap.docs.map(d => {
      const msg = d.data();
      return `
        <tr>
          <td><span style="font-size: 0.8rem;">${formatDate(msg.createdAt)}</span></td>
          <td style="font-weight: 600; color: var(--text-primary);">${escapeHtml(msg.name)}</td>
          <td><a href="mailto:${escapeHtml(msg.email)}" style="color: var(--accent-crimson);">${escapeHtml(msg.email)}</a></td>
          <td style="font-weight: 600;">${escapeHtml(msg.subject || '—')}</td>
          <td style="max-width: 320px; font-size: 0.84rem; color: var(--text-secondary);">${escapeHtml(msg.message)}</td>
        </tr>
      `;
    }).join('');
  } catch (err) {
    console.warn("Could not load contact messages:", err);
  }
}

/**
 * Firebase Settings & Live Tester
 */
function setupFirebaseSettings() {
  const testBtn = document.getElementById('testFirebaseBtn');
  const testResult = document.getElementById('testConnectionResult');

  if (testResult) {
    if (isConfigured) {
      testResult.textContent = 'Firebase is configured from VITE_FIREBASE_* environment variables.';
      testResult.style.color = '#34d399';
    } else {
      testResult.textContent = 'Firebase config is not available yet. Add the VITE_FIREBASE_* values in .env or Vercel and redeploy.';
      testResult.style.color = '#fbbf24';
    }
  }

  if (testBtn) {
    testBtn.addEventListener('click', async () => {
      testResult.textContent = 'Testing connection to Cloud Firestore...';
      testResult.style.color = 'var(--text-muted)';
      const res = await testConnection();
      testResult.textContent = res.message;
      testResult.style.color = res.success ? '#34d399' : '#f87171';
    });
  }

  const copyRulesBtn = document.getElementById('copyFirestoreRulesBtn');
  const rulesPre = document.getElementById('firestoreRulesPre');
  const firestoreRulesText = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Global Helpers
    function isSignedIn() {
      return request.auth != null;
    }

    function isAdmin() {
      return isSignedIn() && (
        request.auth.uid == 'X5WFM4C88cecVqry3wr4luIIVAv1' ||
        (request.auth.token.email != null && (
          request.auth.token.email == 'softcrafta@gmail.com' ||
          request.auth.token.email == 'Softcrafta@gmail.com' ||
          request.auth.token.email.lower() == 'softcrafta@gmail.com'
        ))
      );
    }

    function isSuperOrDocAdmin() {
      return isAdmin() || (isSignedIn() && exists(/databases/$(database)/documents/admins/$(request.auth.uid)));
    }

    function incoming() {
      return request.resource.data;
    }

    function existing() {
      return resource.data;
    }

    function isValidPost(data) {
      return data.title is string && data.title.size() > 0 && data.title.size() <= 200 &&
             data.slug is string && data.slug.size() > 0 && data.slug.size() <= 200 &&
             data.content is string && data.content.size() > 0 &&
             data.category is string && data.category.size() <= 100 &&
             (data.status == 'draft' || data.status == 'published') &&
             (!('excerpt' in data) || (data.excerpt is string && data.excerpt.size() <= 1000)) &&
             (!('coverImage' in data) || (data.coverImage is string && data.coverImage.size() <= 2000)) &&
             (!('tags' in data) || data.tags is list) &&
             (!('featured' in data) || data.featured is bool) &&
             (!('featuredOrder' in data) || (data.featuredOrder is int && data.featuredOrder >= 0)) &&
             (!('views' in data) || data.views is number) &&
             (!('authorId' in data) || (data.authorId is string && data.authorId.size() <= 128)) &&
             (!('authorEmail' in data) || (data.authorEmail is string && data.authorEmail.size() <= 200)) &&
             (!('authorName' in data) || (data.authorName is string && data.authorName.size() <= 100));
    }

    function isValidEpisodeSchedule(data) {
      return (!('calendarEnabled' in data) || data.calendarEnabled is bool) &&
             (!('episodeReleaseDate' in data) ||
              (data.episodeReleaseDate is string &&
               (data.episodeReleaseDate == '' || data.episodeReleaseDate.matches('^\\\\d{4}-\\\\d{2}-\\\\d{2}$')))) &&
             (!('episodeReleaseTime' in data) ||
              (data.episodeReleaseTime is string &&
               (data.episodeReleaseTime == '' || data.episodeReleaseTime.matches('^([01]\\\\d|2[0-3]):[0-5]\\\\d$')))) &&
             (!('episodeTimezone' in data) ||
              (data.episodeTimezone is string && data.episodeTimezone.size() <= 100)) &&
             (!('episodeReleaseStatus' in data) ||
              data.episodeReleaseStatus in ['Scheduled', 'Released', 'Delayed', 'Cancelled']) &&
             (!('episodeNumber' in data) || (data.episodeNumber is string && data.episodeNumber.size() <= 40)) &&
             (!('episodeTitle' in data) || (data.episodeTitle is string && data.episodeTitle.size() <= 200)) &&
             (!('episodeScheduleNotes' in data) ||
              (data.episodeScheduleNotes is string && data.episodeScheduleNotes.size() <= 1000)) &&
             (!('calendarEnabled' in data) || data.calendarEnabled != true ||
              (data.episodeReleaseDate is string &&
               data.episodeReleaseDate.matches('^\\\\d{4}-\\\\d{2}-\\\\d{2}$') &&
               data.episodeTimezone is string && data.episodeTimezone.size() > 0 &&
               data.episodeReleaseStatus in ['Scheduled', 'Released', 'Delayed', 'Cancelled']));
    }

    // Posts Collection
    match /posts/{postId} {
      allow get: if (resource.data.status == 'published') ||
                    isSuperOrDocAdmin() ||
                    (isSignedIn() && resource.data.authorId == request.auth.uid);
      allow list: if (resource.data.status == 'published') ||
                     isAdmin() ||
                     (isSignedIn() && resource.data.authorId == request.auth.uid);
      allow create: if isSuperOrDocAdmin() || (isSignedIn() && incoming().authorId == request.auth.uid);
      allow update: if isSuperOrDocAdmin() ||
                       (isSignedIn() && resource.data.authorId == request.auth.uid) ||
                       (resource.data.status == 'published' &&
                        incoming().diff(existing()).affectedKeys().hasOnly(['views', 'lastViewedAt']) &&
                        incoming().views is number &&
                        incoming().views >= 0 &&
                        incoming().views == existing().views + 1 &&
                        incoming().lastViewedAt is timestamp);
      allow delete: if isSuperOrDocAdmin() || (isSignedIn() && resource.data.authorId == request.auth.uid);
    }

    match /posts/{postId}/viewers/{visitorId} {
      allow get: if true;
      allow create: if visitorId.matches('^animoro_visitor_[a-f0-9]{32}$') &&
                       get(/databases/$(database)/documents/posts/$(postId)).data.status == 'published' &&
                       request.resource.data.keys().hasOnly(['viewedAt']) &&
                       request.resource.data.keys().hasAll(['viewedAt']) &&
                       request.resource.data.viewedAt == request.time;
      allow update: if visitorId.matches('^animoro_visitor_[a-f0-9]{32}$') &&
                       get(/databases/$(database)/documents/posts/$(postId)).data.status == 'published' &&
                       resource.data.viewedAt is timestamp &&
                       request.time > resource.data.viewedAt + duration.value(1, 'd') &&
                       request.resource.data.keys().hasOnly(['viewedAt']) &&
                       request.resource.data.viewedAt == request.time &&
                       request.resource.data.diff(resource.data).affectedKeys().hasOnly(['viewedAt']);
      allow delete: if isSuperOrDocAdmin();
    }

    match /anime/{animeId} {
      allow get, list: if resource.data.visibility == 'published' || isSuperOrDocAdmin();
      allow create, update: if isSuperOrDocAdmin() && isValidEpisodeSchedule(incoming());
      allow delete: if isSuperOrDocAdmin();
    }

    // Categories Collection
    match /categories/{categoryId} {
      allow get, list: if true;
      allow create, update, delete: if isSuperOrDocAdmin();
    }

    // Contacts Collection
    match /contacts/{contactId} {
      allow create: if incoming().keys().hasOnly(['name', 'email', 'subject', 'message', 'createdAt']) &&
                       incoming().keys().hasAll(['name', 'email', 'subject', 'message', 'createdAt']) &&
                       incoming().name is string && incoming().name.size() > 0 && incoming().name.size() <= 100 &&
                       incoming().email is string && incoming().email.size() > 0 && incoming().email.size() <= 200 &&
                       incoming().subject in ['Editorial Tip', 'Review Request', 'Correction', 'Press / Business', 'Other'] &&
                       incoming().message is string && incoming().message.size() > 0 && incoming().message.size() <= 5000 &&
                       incoming().createdAt == request.time;
      allow get, list, update, delete: if isSuperOrDocAdmin();
    }

    // Admins Collection
    match /admins/{adminUid} {
      allow get: if isSignedIn() && (request.auth.uid == adminUid || isSuperOrDocAdmin());
      allow list: if isSuperOrDocAdmin();
      allow create, update: if isSignedIn() && (
        request.auth.uid == 'X5WFM4C88cecVqry3wr4luIIVAv1' ||
        request.auth.uid == adminUid ||
        isSuperOrDocAdmin()
      );
      allow delete: if isSuperOrDocAdmin();
    }
  }
}`;

  if (rulesPre) {
    rulesPre.textContent = firestoreRulesText;
  }

  if (copyRulesBtn) {
    copyRulesBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(firestoreRulesText);
        const originalText = copyRulesBtn.textContent;
        copyRulesBtn.textContent = '✓ Rules Copied!';
        copyRulesBtn.style.color = '#34d399';
        setTimeout(() => {
          copyRulesBtn.textContent = originalText;
          copyRulesBtn.style.color = '';
        }, 3000);
      } catch (e) {
        alert("Please copy the rules manually from the box.");
      }
    });
  }
}

initAdminDashboard();
