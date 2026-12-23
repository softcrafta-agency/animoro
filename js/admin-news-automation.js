import { auth } from './auth-init.js';
import { escapeHtml } from './html-utils.js';

const ENDPOINT = '/api/news-automation';
let queue = [];
let queueSources = [];

function renderSources(sources) {
  queueSources = Array.isArray(sources) ? sources : [];
  const container = document.getElementById('newsSourcesList');
  if (!container) return;
  if (!sources.length) {
    container.innerHTML = '<p class="news-automation-empty">No news sources configured.</p>';
    return;
  }
  container.innerHTML = sources.map(source => {
    const lastSuccess = source.lastSuccessAt?.toDate?.()
      ? source.lastSuccessAt.toDate().toLocaleString()
      : source.lastSuccessAt || 'Not recorded';
    return `<article class="news-automation-card" data-source-id="${escapeHtml(source.id)}">
      <div class="news-automation-card-content">
        <h3>${escapeHtml(source.name || source.id)}</h3>
        <p>${escapeHtml(source.url || '')}</p>
        <div class="news-automation-meta">
          <strong>Reliability:</strong> ${escapeHtml(source.reliability || 'secondary')} ·
          <strong>Status:</strong> ${source.enabled === false ? 'Disabled' : 'Enabled'} ·
          <strong>Last success:</strong> ${escapeHtml(String(lastSuccess))}
          ${source.lastError ? `<br><strong>Last error:</strong> ${escapeHtml(source.lastError)}` : ''}
        </div>
        <div class="news-automation-actions">
          <button type="button" class="action-btn-sm" data-source-action="edit">Edit</button>
          <button type="button" class="action-btn-sm" data-source-action="${source.enabled === false ? 'enable' : 'disable'}">${source.enabled === false ? 'Enable' : 'Disable'}</button>
          <button type="button" class="action-btn-sm delete" data-source-action="remove">Remove</button>
        </div>
      </div>
    </article>`;
  }).join('');
}

async function authorizedRequest(action, body = {}) {
  if (!auth?.currentUser) throw new Error('Authentication required.');
  const token = await auth.currentUser.getIdToken();
  const response = await fetch(ENDPOINT, {
    method: action ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(action ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(action ? { body: JSON.stringify({ action, ...body }) } : {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `News automation request failed (${response.status}).`);
  return payload;
}

function statusText(status) {
  return ({ pending_review: 'Pending Review', draft: 'Saved Draft', scheduled: 'Scheduled', rejected: 'Rejected', published: 'Published' })[status] || status;
}

function sourceLinks(article) {
  const sources = Array.isArray(article.sources) ? article.sources : [];
  return sources.map(source => {
    const url = String(source?.url || '');
    if (!/^https?:\/\//i.test(url)) return '';
    return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.name || url)}</a>`;
  }).filter(Boolean).join('');
}

function renderQueue() {
  const container = document.getElementById('newsAutomationQueue');
  if (!container) return;
  if (!queue.length) {
    container.innerHTML = '<div class="news-automation-empty">No pending news drafts.</div>';
    return;
  }
  container.innerHTML = queue.map(article => `
    <article class="news-automation-card" data-article-id="${escapeHtml(article.id)}">
      ${article.coverImage ? `<img class="news-automation-thumbnail" src="${escapeHtml(article.coverImage)}" alt="" />` : '<div class="news-automation-thumbnail news-automation-thumbnail-empty">No thumbnail</div>'}
      <div class="news-automation-card-content">
        <div class="news-automation-card-heading">
          <div>
            <span class="status-pill ${article.status === 'pending_review' ? 'published' : 'draft'}">${escapeHtml(statusText(article.status))}</span>
            <h3>${escapeHtml(article.title || 'Untitled draft')}</h3>
          </div>
          <span class="news-automation-category">${escapeHtml(article.category || 'Anime News')}</span>
        </div>
        <p>${escapeHtml(article.excerpt || '')}</p>
        <div class="news-automation-meta">
          <strong>Verification:</strong> ${escapeHtml(article.verification?.status || 'unverified')}
          <div class="news-automation-sources">${sourceLinks(article)}</div>
        </div>
        <div class="news-automation-actions">
          <button type="button" class="action-btn-sm" data-news-action="preview">Preview</button>
          <button type="button" class="action-btn-sm" data-news-action="edit">Edit</button>
          <button type="button" class="action-btn-sm" data-news-action="history">History</button>
          <button type="button" class="action-btn-sm" data-news-action="regenerate">Regenerate</button>
          <button type="button" class="action-btn-sm delete" data-news-action="reject">Reject</button>
          <button type="button" class="action-btn-sm" data-news-action="schedule">Schedule</button>
          ${article.status !== 'rejected' ? '<button type="button" class="btn-secondary" data-news-action="publish">Approve &amp; Publish</button>' : ''}
        </div>
      </div>
    </article>`).join('');
}

function findArticle(id) {
  return queue.find(article => article.id === id);
}

function setStatus(message, isError = false) {
  const status = document.getElementById('newsAutomationStatus');
  if (!status) return;
  status.textContent = message;
  status.className = `news-automation-status ${isError ? 'error' : ''}`;
}

async function refreshQueue() {
  setStatus('Loading news automation queue…');
  try {
    const payload = await authorizedRequest('');
    queue = (payload.queue || []).filter(article => ['pending_review', 'draft', 'scheduled', 'rejected'].includes(article.status));
    renderQueue();
    document.getElementById('newsMetricDiscovered')?.replaceChildren(document.createTextNode(String(payload.discovered || 0)));
    document.getElementById('newsMetricPending')?.replaceChildren(document.createTextNode(String(payload.pendingApproval || 0)));
    document.getElementById('newsMetricScheduled')?.replaceChildren(document.createTextNode(String(payload.scheduled || 0)));
    document.getElementById('newsMetricPublished')?.replaceChildren(document.createTextNode(String(payload.published || 0)));
    document.getElementById('newsMetricDuplicates')?.replaceChildren(document.createTextNode(String(payload.duplicateCount || 0)));
    document.getElementById('newsMetricFailures')?.replaceChildren(document.createTextNode(String(payload.failedRequests || 0)));
    renderSources(payload.sources || []);
    setStatus(`${queue.length} article${queue.length === 1 ? '' : 's'} in the approval workflow.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

function openPreview(article) {
  const dialog = document.getElementById('newsAutomationPreview');
  document.getElementById('newsAutomationPreviewTitle').textContent = article.title || 'Article preview';
  document.getElementById('newsAutomationPreviewBody').innerHTML = `
    ${article.coverImage ? `<img src="${escapeHtml(article.coverImage)}" alt="${escapeHtml(article.seo?.imageAltText || '')}" />` : ''}
    ${article.previewContent || ''}`;
  dialog?.showModal();
}

async function openRevisionHistory(article) {
  setStatus('Loading revision history…');
  try {
    const payload = await authorizedRequest('revision-list', { articleId: article.id });
    const dialog = document.getElementById('newsAutomationPreview');
    document.getElementById('newsAutomationPreviewTitle').textContent = `Revision history — ${article.title || 'Untitled draft'}`;
    const revisions = Array.isArray(payload.revisions) ? payload.revisions : [];
    document.getElementById('newsAutomationPreviewBody').innerHTML = revisions.length
      ? revisions.map(revision => `
          <article class="news-automation-card">
            <div class="news-automation-card-content">
              <h3>${escapeHtml(revision.previous?.title || 'Untitled revision')}</h3>
              <p>${escapeHtml(revision.action || 'edit')} · ${escapeHtml(revision.editorEmail || revision.editorUid || 'Editor')}</p>
              <button type="button" class="action-btn-sm" data-revision-restore="${escapeHtml(revision.id)}">Restore</button>
            </div>
          </article>`).join('')
      : '<div class="news-automation-empty">No revisions recorded yet.</div>';
    document.getElementById('newsAutomationPreviewBody').onclick = event => {
      const button = event.target.closest('[data-revision-restore]');
      if (!button) return;
      if (!window.confirm('Restore this revision?')) return;
      void authorizedRequest('revision-restore', {
        articleId: article.id,
        revisionId: button.dataset.revisionRestore,
      }).then(() => {
        dialog?.close();
        refreshQueue();
      }).catch(error => setStatus(error.message, true));
    };
    dialog?.showModal();
    setStatus(`${revisions.length} revision${revisions.length === 1 ? '' : 's'} available.`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

function openEditor(article) {
  document.getElementById('newsAutomationEditId').value = article.id;
  document.getElementById('newsAutomationEditTitle').value = article.title || '';
  document.getElementById('newsAutomationEditExcerpt').value = article.excerpt || '';
  document.getElementById('newsAutomationEditContent').value = article.content || '';
  document.getElementById('newsAutomationEditCategory').value = article.category || 'Anime News';
  document.getElementById('newsAutomationEditCover').value = article.coverImage || '';
  document.getElementById('newsAutomationEditSeoTitle').value = article.seo?.title || '';
  document.getElementById('newsAutomationEditMetaDescription').value = article.seo?.metaDescription || '';
  document.getElementById('newsAutomationEditKeywords').value = (article.seo?.focusKeywords || []).join(', ');
  document.getElementById('newsAutomationEditor')?.showModal();
}

function editorPayload(saveDraft = false) {
  const id = document.getElementById('newsAutomationEditId').value;
  const article = findArticle(id);
  return {
    id,
    saveDraft,
    article: {
      title: document.getElementById('newsAutomationEditTitle').value,
      excerpt: document.getElementById('newsAutomationEditExcerpt').value,
      content: document.getElementById('newsAutomationEditContent').value,
      category: document.getElementById('newsAutomationEditCategory').value,
      coverImage: document.getElementById('newsAutomationEditCover').value,
      sources: article?.sources || [],
      seo: {
        title: document.getElementById('newsAutomationEditSeoTitle').value,
        metaDescription: document.getElementById('newsAutomationEditMetaDescription').value,
        focusKeywords: document.getElementById('newsAutomationEditKeywords').value.split(',').map(value => value.trim()).filter(Boolean),
        relatedKeywords: article?.seo?.relatedKeywords || [],
        imageAltText: article?.seo?.imageAltText || '',
        newsArticleSchema: article?.seo?.newsArticleSchema || null,
      },
    },
  };
}

async function submitEditor(saveDraft = false) {
  const payload = editorPayload(saveDraft);
  await authorizedRequest(saveDraft ? 'save-draft' : 'edit', {
    articleId: payload.id,
    article: payload.article,
  });
  await refreshQueue();
}

export function setupNewsAutomation() {
  document.getElementById('newsAutomationRefresh')?.addEventListener('click', refreshQueue);
  document.getElementById('newsAutomationPreviewClose')?.addEventListener('click', () => document.getElementById('newsAutomationPreview')?.close());
  document.getElementById('newsAutomationEditorClose')?.addEventListener('click', () => document.getElementById('newsAutomationEditor')?.close());
  document.getElementById('newsAutomationSaveDraft')?.addEventListener('click', () => {
    void submitEditor(true).catch(error => setStatus(error.message, true));
  });
  document.getElementById('newsAutomationEditorForm')?.addEventListener('submit', event => {
    event.preventEvent?.();
    event.preventDefault();
    void submitEditor(false).catch(error => setStatus(error.message, true));
  });
  document.getElementById('newsAutomationQueue')?.addEventListener('click', event => {
    const button = event.target.closest('[data-news-action]');
    const card = event.target.closest('[data-article-id]');
    if (!button || !card) return;
    const article = findArticle(card.dataset.articleId);
    if (!article) return;
    const action = button.dataset.newsAction;
    if (action === 'preview') openPreview(article);
    if (action === 'edit') openEditor(article);
    if (action === 'history') void openRevisionHistory(article);
    if (action === 'regenerate') {
      void authorizedRequest('regenerate', { articleId: article.id }).then(refreshQueue).catch(error => setStatus(error.message, true));
    }
    if (action === 'reject') {
      const reason = window.prompt('Rejection reason') || '';
      void authorizedRequest('reject', { articleId: article.id, reason }).then(refreshQueue).catch(error => setStatus(error.message, true));
    }
    if (action === 'publish') {
      void authorizedRequest('approve-publish', { articleId: article.id, article }).then(refreshQueue).catch(error => setStatus(error.message, true));
    }
    if (action === 'schedule') {
      const scheduledAt = window.prompt('Schedule publication (ISO 8601, for example 2026-12-24T09:00:00+05:30)');
      if (!scheduledAt) return;
      void authorizedRequest('schedule', { articleId: article.id, scheduledAt, article }).then(refreshQueue).catch(error => setStatus(error.message, true));
    }
  });
  document.getElementById('newsSourceForm')?.addEventListener('submit', event => {
    event.preventDefault();
    const id = document.getElementById('newsSourceId').value.trim();
    void authorizedRequest('source-upsert', {
      id,
      name: document.getElementById('newsSourceName').value,
      url: document.getElementById('newsSourceUrl').value,
      reliability: document.getElementById('newsSourceReliability').value,
      enabled: document.getElementById('newsSourceEnabled')?.checked !== false,
    }).then(() => {
      event.target.reset();
      refreshQueue();
    }).catch(error => setStatus(error.message, true));
  });
  document.getElementById('newsSourcesList')?.addEventListener('click', event => {
    const button = event.target.closest('[data-source-action]');
    const card = event.target.closest('[data-source-id]');
    if (!button || !card) return;
    const sourceId = card.dataset.sourceId;
    const source = (queueSources || []).find(item => item.id === sourceId);
    if (button.dataset.sourceAction === 'edit' && source) {
      document.getElementById('newsSourceEditId').value = source.id;
      document.getElementById('newsSourceId').value = source.id;
      document.getElementById('newsSourceName').value = source.name || '';
      document.getElementById('newsSourceUrl').value = source.url || '';
      document.getElementById('newsSourceReliability').value = source.reliability || 'secondary';
      document.getElementById('newsSourceEnabled').checked = source.enabled !== false;
      document.getElementById('newsSourceId').focus();
    }
    if (['enable', 'disable'].includes(button.dataset.sourceAction) && source) {
      void authorizedRequest('source-upsert', {
        id: source.id,
        name: source.name || source.id,
        url: source.url,
        publisher: source.publisher || source.name || source.id,
        reliability: source.reliability || 'secondary',
        enabled: button.dataset.sourceAction === 'enable',
      }).then(refreshQueue).catch(error => setStatus(error.message, true));
    }
    if (button.dataset.sourceAction === 'remove') {
      if (!window.confirm('Remove this news source?')) return;
      void authorizedRequest('source-remove', { id: sourceId }).then(refreshQueue).catch(error => setStatus(error.message, true));
    }
  });
  refreshQueue();
}
