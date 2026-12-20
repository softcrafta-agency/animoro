import { auth } from './auth-init.js';
import { escapeHtml } from './html-utils.js';

const ENDPOINT = '/api/news-automation';
let queue = [];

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
  return ({ pending_review: 'Pending Review', draft: 'Saved Draft', rejected: 'Rejected', published: 'Published' })[status] || status;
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
          <button type="button" class="action-btn-sm" data-news-action="regenerate">Regenerate</button>
          <button type="button" class="action-btn-sm delete" data-news-action="reject">Reject</button>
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
    queue = (payload.queue || []).filter(article => ['pending_review', 'draft', 'rejected'].includes(article.status));
    renderQueue();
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
  });
  refreshQueue();
}
