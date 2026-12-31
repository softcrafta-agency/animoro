import { 
  collection, 
  doc, 
  getDoc, 
  getDocFromServer,
  addDoc, 
  updateDoc, 
  serverTimestamp,
  deleteField,
  query,
  where,
  limit,
  getDocs,
  orderBy,
  startAt,
  endAt
} from 'firebase/firestore';
import { db, isConfigured, handleFirestoreError } from './firebase-init.js';
import { requireAdminAuth, verifyAdminStatus } from './auth.js';
import { auth } from './auth-init.js';
import { uploadImageToStorage } from './firebase-storage-upload.js';
import {
  loadArticleEditorDraft,
  removeArticleEditorDraft,
  saveArticleEditorDraft,
} from './article-editor-autosave.js';
import { isValidArticleSlug, normalizeArticleSlug } from './article-url.js';
import { normalizeAnimeSlug } from './anime-url.js';
import { ensureLegacyArticleCategories, getRegisteredCategories } from './category-data.js';
import { sanitizeArticleEditorHtml } from './article-content.js';
import { ImageUploadField } from './image-upload-field.js';
import {
  getArticleCategories,
  hasExternalArticleSourceLink,
  getArticlePostRuleViolations,
  isValidArticleCategories,
  isValidFeaturedOrder,
  isValidSearchIntent,
  normalizeArticleCategories,
  normalizeArticleKeywords,
  normalizeArticleTags,
  requiresExternalArticleSource,
} from './article-editor-fields.js';
import {
  getArticleSeo,
  getArticleSeoMetadata,
  validateArticleSeoMetadata,
} from './article-seo.js';
import { setupEditorSeoCopilot } from './article-editor-seo-copilot.js';
import { linkDraftRecommendations } from './seo-copilot-client.js';
import { getAuthors, getDefaultAuthorId } from './admin-authors.js';
import {
  normalizeInternalLinks,
  searchInternalLinkCandidates,
  scoreRelatedArticle,
} from './internal-links.js';
import {
  ARTICLE_SCHEMA_TYPES,
  normalizeArticleSchema,
  validateArticleSchema,
} from './article-schema.js';

let currentAdminUser = null;
let editingPostId = null;
let originalPostData = {};
let duplicateDraftKey = '';
let originalPostSlug = '';
let originalPostStatus = 'draft';
let originalPostCategories = [];
let originalPublishedAt = null;
let originalCreatedAt = null;
let slugWasManuallyEdited = false;
let postTags = [];
let animeSearchTimer = null;
let animeSearchRequest = 0;
let animeSuggestions = new Map();
let lastSelectedAnimeTitle = '';
let lastAutoAnimeSlug = '';
let animeSlugWasManuallyEdited = false;
let originalAuthorName = '';
let originalAuthorId = '';
let originalAuthorSlug = '';
let articleAuthors = [];
let authorLoadError = false;
let uploadedCoverUrl = '';
let currentUploadedCoverData = null;
let currentCoverMode = 'upload';
let existingCoverData = null;
let userRequestedCoverRemoval = false;
let coverUrlPreviewState = 'empty';
let coverUrlPreviewValue = '';
let coverUrlWasUploaded = false;
const MAX_COMPRESSED_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_ARTICLE_DOCUMENT_BYTES = 900 * 1024;
const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const COVER_MAX_DIMENSION = 1600;
const ARTICLE_FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36];
let lastEditorRange = null;
let editorDialogAction = null;
let editorDialogImageField = null;
let editorAutosaveTimer = null;
let editorAutosavePromise = Promise.resolve();
let editorIsDirty = false;
let editorInitialSnapshot = '';
let editorSaveInProgress = false;
let articleSubmissionPending = false;
let registeredArticleCategories = [];
let selectedArticleCategories = [];
let categoryLoadError = false;
const THEME_STORAGE_KEY = 'animoro-theme';
let publishedArticleCandidates = [];
let selectedInternalLinks = [];
let activeInternalLinkSlug = '';
let originalRevisionSnapshot = null;

function getPreferredTheme() {
  try {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      return savedTheme;
    }
  } catch (error) {
    console.warn('Unable to read saved theme preference:', error);
  }

  return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyThemePreference(theme) {
  const nextTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', nextTheme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
  } catch (error) {
    console.warn('Unable to save theme preference:', error);
  }
  const toggle = document.querySelector('[data-theme-toggle]');
  if (toggle) {
    toggle.textContent = nextTheme === 'light' ? '☾' : '☀';
    toggle.setAttribute('aria-label', nextTheme === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
  }
}

function initEditorThemeToggle() {
  const toggle = document.querySelector('[data-theme-toggle]');
  if (!toggle) return;
  const initialTheme = document.documentElement.getAttribute('data-theme') || getPreferredTheme();
  applyThemePreference(initialTheme);
  toggle.addEventListener('click', () => {
    const currentTheme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    applyThemePreference(currentTheme === 'light' ? 'dark' : 'light');
  });
}

function getRichEditor() {
  return document.getElementById('richEditorArea');
}

function rememberEditorSelection() {
  const editor = getRichEditor();
  const selection = window.getSelection();
  if (!editor || !selection?.rangeCount) return;
  const range = selection.getRangeAt(0);
  if (editor.contains(range.commonAncestorContainer)) lastEditorRange = range.cloneRange();
}

function restoreEditorSelection() {
  const editor = getRichEditor();
  if (!editor) return null;
  editor.focus();
  const selection = window.getSelection();
  if (!selection) return null;
  selection.removeAllRanges();
  if (lastEditorRange && editor.contains(lastEditorRange.commonAncestorContainer)) {
    selection.addRange(lastEditorRange.cloneRange());
  } else {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.addRange(range);
  }
  rememberEditorSelection();
  return selection.rangeCount ? selection.getRangeAt(0) : null;
}

function escapeEditorHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function getEditorPlainText() {
  return getRichEditor()?.innerText || '';
}

function updateEditorStatistics() {
  const text = getEditorPlainText().trim();
  const words = text ? text.split(/\s+/u).length : 0;
  const characters = getEditorPlainText().length;
  document.getElementById('editorWordCount').textContent = String(words);
  document.getElementById('editorCharacterCount').textContent = String(characters);
  document.getElementById('editorReadingTime').textContent = `${words ? Math.max(1, Math.ceil(words / 200)) : 0} min`;
}

function setEditorSaveStatus(message, state = 'idle') {
  const status = document.getElementById('editorSaveStatus');
  if (!status) return;
  status.textContent = message;
  status.dataset.state = state;
}

function getEditorSnapshot() {
  const values = Array.from(document.querySelectorAll('#postEditorForm input[id], #postEditorForm textarea[id], #postEditorForm select[id]'))
    .filter(field => field.type !== 'file' && field.id !== 'postCategorySearch')
    .map(field => [field.id, field.type === 'checkbox' ? field.checked : field.value]);
  return JSON.stringify({
    values,
    categories: selectedArticleCategories,
    tags: postTags,
    content: getRichEditor()?.innerHTML || '',
  });
}

function getEditorAutosaveKey() {
  return `animoro_article_editor_${editingPostId || duplicateDraftKey || 'new'}`;
}

async function saveEditorLocally() {
  if (!editorIsDirty) return;
  setEditorSaveStatus('Saving draft on this device…', 'saving');
  try {
    await saveArticleEditorDraft(getEditorAutosaveKey(), {
      savedAt: Date.now(),
      values: Array.from(document.querySelectorAll('#postEditorForm input[id], #postEditorForm textarea[id], #postEditorForm select[id]'))
        .filter(field => field.type !== 'file' && field.id !== 'postCategorySearch')
        .map(field => [field.id, field.type === 'checkbox' ? field.checked : field.value]),
      categories: selectedArticleCategories,
      tags: postTags,
      content: sanitizeArticleEditorHtml(getRichEditor()?.innerHTML || '', { allowLegacyDataImages: true }),
    });
    const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date());
    setEditorSaveStatus(`Draft auto-saved locally at ${time}.`, 'saved');
  } catch (error) {
    console.error('Article editor local autosave failed:', error);
    setEditorSaveStatus(
      'Local autosave could not store this recovery copy. Your editor content is still here; use Save as Draft to save it to Firestore.',
      'error'
    );
  }
}

function scheduleEditorAutosave() {
  clearTimeout(editorAutosaveTimer);
  editorAutosaveTimer = setTimeout(() => {
    editorAutosavePromise = saveEditorLocally();
  }, 900);
}

async function restoreEditorAutosave() {
  const key = getEditorAutosaveKey();
  try {
    const saved = await loadArticleEditorDraft(key);
    if (!saved || !Number.isFinite(saved.savedAt) || Date.now() - saved.savedAt > 7 * 24 * 60 * 60 * 1000) {
      if (saved) await removeArticleEditorDraft(key);
      return;
    }
    const currentSnapshot = JSON.parse(getEditorSnapshot());
    const differs = saved.content !== (getRichEditor()?.innerHTML || '') ||
      JSON.stringify(saved.values || []) !== JSON.stringify(currentSnapshot.values) ||
      (Array.isArray(saved.categories) &&
        JSON.stringify(normalizeArticleCategories(saved.categories)) !== JSON.stringify(currentSnapshot.categories));
    if (!differs || !confirm('A newer locally auto-saved draft is available. Restore it?')) return;

    (saved.values || []).forEach(([id, value]) => {
      const field = document.getElementById(id);
      if (!field || field.type === 'file') return;
      if (field.type === 'checkbox') field.checked = Boolean(value);
      else field.value = value;
    });
    if (Array.isArray(saved.categories)) {
      selectedArticleCategories = normalizeArticleCategories(saved.categories);
      renderArticleCategorySelector();
    }
    if (Array.isArray(saved.tags)) {
      postTags = saved.tags.filter(tag => typeof tag === 'string');
      renderTagChips();
    }
    getRichEditor().innerHTML = sanitizeArticleEditorHtml(saved.content || '', { allowLegacyDataImages: true });
    markEditorChanged();
    setEditorSaveStatus('Recovered a locally auto-saved draft.', 'saved');
  } catch (error) {
    console.error('Could not restore the local article draft:', error);
    setEditorSaveStatus('A local draft could not be restored.', 'error');
  }
}

function markEditorChanged() {
  editorIsDirty = getEditorSnapshot() !== editorInitialSnapshot;
  if (editorIsDirty) {
    scheduleEditorAutosave();
  } else {
    clearTimeout(editorAutosaveTimer);
    setEditorSaveStatus('All changes are saved.', 'saved');
  }
  updateEditorStatistics();
  updateArticleStructure();
  if (document.getElementById('articlePreview')?.hidden === false) renderArticlePreview();
}

function getEditorBlock(range) {
  let node = range?.startContainer;
  if (node?.nodeType === Node.TEXT_NODE) node = node.parentElement;
  while (node && node !== getRichEditor()) {
    if (/^(P|DIV|H[1-6]|BLOCKQUOTE|LI|PRE)$/.test(node.tagName)) return node;
    node = node.parentElement;
  }
  return getRichEditor();
}

function getArticleContentBlocks(editor) {
  const blocks = [];
  const structuralTags = 'h1,h2,h3,h4,h5,h6,p,ul,ol,blockquote,pre,figure,table,iframe,img,hr';
  const visit = (parent) => {
    Array.from(parent.children).forEach((element) => {
      if (element.tagName === 'DIV' && element.querySelector(structuralTags)) {
        visit(element);
        return;
      }
      if (element.tagName === 'LI') return;
      blocks.push(element);
    });
  };
  visit(editor);
  return blocks;
}

function getArticleBlockLabel(element) {
  const tag = element.tagName;
  if (/^H[1-6]$/.test(tag)) return tag;
  if (tag === 'P') return 'P';
  if (tag === 'UL' || tag === 'OL') return tag;
  if (tag === 'BLOCKQUOTE') return 'BLOCKQUOTE';
  if (tag === 'IMG' || tag === 'FIGURE' || element.querySelector('img')) return 'IMAGE';
  if (tag === 'IFRAME' || element.querySelector('iframe')) return 'VIDEO';
  return tag;
}

function updateArticleStructure() {
  const editor = getRichEditor();
  const labelLayer = document.getElementById('articleBlockLabels');
  const inspector = document.getElementById('articleStructureInspector');
  if (!editor || !labelLayer || !inspector) return;

  const workspace = document.getElementById('editorWorkspace');
  const editorRect = editor.getBoundingClientRect();
  const workspaceRect = workspace.getBoundingClientRect();
  labelLayer.style.top = `${editorRect.top - workspaceRect.top}px`;
  labelLayer.style.left = `${editorRect.left - workspaceRect.left}px`;
  labelLayer.style.width = `${editor.clientWidth}px`;
  labelLayer.style.height = `${editor.clientHeight}px`;

  const blocks = getArticleContentBlocks(editor);
  labelLayer.replaceChildren(...blocks.map((block) => {
    const label = document.createElement('span');
    const kind = getArticleBlockLabel(block);
    label.className = 'article-block-label';
    label.dataset.kind = kind;
    label.textContent = kind;
    const rect = block.getBoundingClientRect();
    label.style.top = `${rect.top - editorRect.top - 13}px`;
    label.style.left = `${rect.left - editorRect.left + 4}px`;
    return label;
  }));

  const headings = Array.from(editor.querySelectorAll('h1,h2,h3,h4,h5,h6'));
  const paragraphs = editor.querySelectorAll('p').length;
  const counts = {
    H1: editor.querySelectorAll('h1').length,
    H2: editor.querySelectorAll('h2').length,
    H3: editor.querySelectorAll('h3').length,
    P: paragraphs,
  };
  document.getElementById('articleStructureSummary').textContent =
    `${headings.length} heading${headings.length === 1 ? '' : 's'} · ${paragraphs} paragraph${paragraphs === 1 ? '' : 's'}`;
  document.getElementById('articleStructureCounts').replaceChildren(...Object.entries(counts).map(([kind, count]) => {
    const item = document.createElement('span');
    item.className = 'article-structure-count';
    item.dataset.kind = kind;
    item.textContent = `${kind} ${count}`;
    return item;
  }));

  const outline = document.getElementById('articleStructureOutline');
  outline.replaceChildren(...headings.map((heading, index) => {
    const item = document.createElement('li');
    item.className = `article-structure-item article-structure-item-${heading.tagName.toLowerCase()}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.headingIndex = String(index);
    const level = document.createElement('span');
    level.className = 'article-structure-level';
    level.dataset.kind = heading.tagName;
    level.textContent = heading.tagName;
    const text = document.createElement('span');
    text.className = 'article-structure-heading';
    text.textContent = heading.innerText.trim() || '(empty heading)';
    button.append(level, text);
    item.appendChild(button);
    return item;
  }));

  const warnings = [];
  if (counts.H1 > 1) warnings.push('Multiple H1 headings found.');
  let previousLevel = 1;
  headings.forEach((heading) => {
    const level = Number(heading.tagName.slice(1));
    if (level > previousLevel + 1) {
      warnings.push(`Heading level skipped before ${heading.tagName}: ${heading.innerText.trim() || '(empty heading)'}.`);
    }
    previousLevel = level;
  });
  const warningPanel = document.getElementById('articleStructureWarnings');
  warningPanel.textContent = warnings.join(' ');
  warningPanel.hidden = warnings.length === 0;
}

function updateCurrentEditorBlock() {
  const editor = getRichEditor();
  if (!editor) return;
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  const hasEditorSelection = range && editor.contains(range.commonAncestorContainer);
  const block = hasEditorSelection ? getEditorBlock(range) : null;
  let kind = block?.tagName || '';
  if (block !== editor && kind === 'DIV' && block.querySelector('iframe')) kind = 'IFRAME';
  if (kind === 'LI') kind = block.closest('ol,ul')?.tagName || 'P';
  if (kind === 'DIV' || !kind) kind = 'P';
  const activeKind = kind === 'IFRAME' ? 'VIDEO' : kind;

  document.querySelectorAll('.editor-toolbar [data-action="block"], .editor-toolbar [data-action="paragraph"], .editor-toolbar [data-cmd="insertUnorderedList"], .editor-toolbar [data-cmd="insertOrderedList"]')
    .forEach((button) => {
      const value = button.dataset.val || (button.dataset.action === 'paragraph' ? 'P' : '') ||
        (button.dataset.cmd === 'insertUnorderedList' ? 'UL' : '') ||
        (button.dataset.cmd === 'insertOrderedList' ? 'OL' : '');
      const active = hasEditorSelection && value === activeKind;
      button.classList.toggle('is-block-active', active);
      button.setAttribute('aria-pressed', String(active));
      if (active) button.dataset.activeBlock = activeKind;
      else delete button.dataset.activeBlock;
    });
}

function convertLegacyFontMarkup(fontSize = null) {
  const editor = getRichEditor();
  editor?.querySelectorAll('font').forEach((font) => {
    const span = document.createElement('span');
    const color = font.getAttribute('color');
    const size = font.getAttribute('size');
    if (color && /^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(color)) span.style.color = color;
    if (size === '7' && fontSize) span.style.fontSize = fontSize;
    font.replaceWith(span);
    while (font.firstChild) span.appendChild(font.firstChild);
  });
}

function applyStyleToSelectedText(range, property, value) {
  const editor = getRichEditor();
  if (!range || range.collapsed) return false;
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) {
    if (range.intersectsNode(walker.currentNode)) textNodes.push(walker.currentNode);
  }

  const startContainer = range.startContainer;
  const endContainer = range.endContainer;
  const startOffset = range.startOffset;
  const endOffset = range.endOffset;
  const selectedNodes = [];
  textNodes.forEach((node) => {
    const start = startContainer === node ? startOffset : 0;
    const end = endContainer === node ? endOffset : node.length;
    if (start >= end) return;
    if (end < node.length) node.splitText(end);
    const selectedNode = start > 0 ? node.splitText(start) : node;
    const span = document.createElement('span');
    span.style[property] = value;
    selectedNode.parentNode.insertBefore(span, selectedNode);
    span.appendChild(selectedNode);
    selectedNodes.push(selectedNode);
  });

  if (!selectedNodes.length) return false;
  const selectionRange = document.createRange();
  selectionRange.setStart(selectedNodes[0], 0);
  selectionRange.setEnd(selectedNodes[selectedNodes.length - 1], selectedNodes[selectedNodes.length - 1].length);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(selectionRange);
  lastEditorRange = selectionRange.cloneRange();
  return true;
}

function applyEditorFontSize(size) {
  const range = restoreEditorSelection();
  if (!range) return;
  const block = getEditorBlock(range);
  if (range.collapsed) {
    if (size === 'reset') {
      block.style.removeProperty('font-size');
      let node = range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentElement
        : range.startContainer;
      while (node && node !== block) {
        node.style?.removeProperty('font-size');
        if (node.getAttribute?.('style') === '') node.removeAttribute('style');
        node = node.parentElement;
      }
    }
    else block.style.fontSize = `${size}px`;
  } else {
    applyStyleToSelectedText(range, 'fontSize', size === 'reset' ? '1.1rem' : `${size}px`);
  }
  getRichEditor().dispatchEvent(new Event('input', { bubbles: true }));
  rememberEditorSelection();
  updateCurrentEditorFontSize();
}

function updateCurrentEditorFontSize() {
  const editor = getRichEditor();
  const sizeLabel = document.getElementById('editorCurrentFontSize');
  const sizeSelect = document.getElementById('editorFontSize');
  if (!editor || !sizeLabel) return;
  const selection = window.getSelection();
  if (!selection?.rangeCount || !editor.contains(selection.getRangeAt(0).commonAncestorContainer)) return;
  const range = selection.getRangeAt(0);
  const node = range.startContainer.nodeType === Node.TEXT_NODE
    ? range.startContainer.parentElement
    : range.startContainer;
  const pixels = Math.round(Number.parseFloat(getComputedStyle(node).fontSize) || 16);
  sizeLabel.textContent = `${pixels}px`;
  if (sizeSelect) {
    const option = Array.from(sizeSelect.options).find(item => item.value === String(pixels));
    sizeSelect.value = option ? String(pixels) : '';
  }
}

function validateEditorUrl(value, { image = false } = {}) {
  const candidate = String(value || '').trim();
  if (!candidate || candidate.startsWith('//')) return '';
  try {
    if (image && !/^https:\/\//i.test(candidate)) return '';
    const url = image
      ? new URL(candidate)
      : new URL(candidate, window.location.origin);
    if (url.username || url.password || (image && !url.hostname)) return '';
    const allowed = image ? ['https:'] : ['http:', 'https:', 'mailto:'];
    return allowed.includes(url.protocol) ? candidate : '';
  } catch {
    return '';
  }
}

function openEditorDialog(title, fields, onSubmit) {
  const dialog = document.getElementById('editorInsertDialog');
  const form = document.getElementById('editorDialogForm');
  const fieldsContainer = document.getElementById('editorDialogFields');
  if (!dialog || !form || !fieldsContainer) return;
  document.getElementById('editorDialogTitle').textContent = title;
  fieldsContainer.replaceChildren();
  editorDialogImageField = null;
  fields.forEach((field) => {
    const label = document.createElement('label');
    label.textContent = field.label;
    let input;
    if (field.type === 'textarea') {
      input = document.createElement('textarea');
    } else if (field.type === 'select') {
      input = document.createElement('select');
      field.options.forEach(({ value, label: optionLabel }) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = optionLabel;
        input.appendChild(option);
      });
    } else {
      input = document.createElement('input');
      input.type = field.type === 'image-url' ? 'url' : field.type || 'text';
    }
    input.name = field.name;
    if (field.placeholder) input.placeholder = field.placeholder;
    if (field.required) input.required = true;
    if (field.min !== undefined) input.min = field.min;
    if (field.max !== undefined) input.max = field.max;
    if (field.value !== undefined) input.value = field.value;
    if (field.type === 'checkbox') {
      input.checked = Boolean(field.value);
      label.classList.add('editor-dialog-checkbox');
      label.prepend(input);
    } else {
      label.appendChild(input);
    }
    fieldsContainer.appendChild(label);
    if (field.type === 'image-url') {
      editorDialogImageField = new ImageUploadField(input, { kind: 'articles' });
    }
  });

  editorDialogAction = onSubmit;
  if (!dialog.open) dialog.showModal();
  fieldsContainer.querySelector('input, textarea, select')?.focus();
  return editorDialogImageField;
}

function setupEditorDialog() {
  const dialog = document.getElementById('editorInsertDialog');
  const form = document.getElementById('editorDialogForm');
  if (!dialog || !form) return;
  dialog.querySelectorAll('[data-dialog-close]').forEach(button => button.addEventListener('click', () => dialog.close()));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const altInput = form.querySelector('input[name="alt"]');
    if (editorDialogImageField && altInput && !altInput.value.trim()) {
      altInput.setCustomValidity('Enter alt text for this image.');
      form.reportValidity();
      altInput.setCustomValidity('');
      return;
    }
    if (editorDialogImageField && !editorDialogImageField.isPreviewReady()) {
      editorDialogImageField.setStatus(
        editorDialogImageField.previewState === 'error'
          ? 'Could not load this image. Check the URL and try another direct image URL.'
          : 'Wait for the image preview to load before inserting it.',
        'error'
      );
      return;
    }
    const values = Object.fromEntries(new FormData(form));
    const checkbox = form.querySelector('input[type="checkbox"]');
    if (checkbox) values[checkbox.name] = checkbox.checked;
    dialog.close();
    const action = editorDialogAction;
    editorDialogAction = null;
    action?.(values);
  });
  dialog.addEventListener('close', () => { editorDialogAction = null; });
}

function insertEditorHtml(html, { block = false } = {}) {
  const range = restoreEditorSelection();
  if (!range) return;
  const safeHtml = sanitizeArticleEditorHtml(html);
  if (block) {
    document.execCommand('insertHTML', false, safeHtml);
    rememberEditorSelection();
    getRichEditor().dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  range.deleteContents();
  const fragment = range.createContextualFragment(safeHtml);
  const lastNode = fragment.lastChild;
  range.insertNode(fragment);
  if (lastNode) {
    range.setStartAfter(lastNode);
    range.collapse(true);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
  rememberEditorSelection();
  getRichEditor().dispatchEvent(new Event('input', { bubbles: true }));
}

function showLinkDialog() {
  const selection = restoreEditorSelection();
  const selectedText = selection?.toString() || '';
  openEditorDialog('Insert link', [
    { name: 'url', label: 'URL', type: 'url', placeholder: 'https://example.com/article', required: true },
    { name: 'text', label: 'Link text', value: selectedText, required: !selectedText },
    { name: 'newTab', label: 'Open in a new tab', type: 'checkbox', value: true },
  ], ({ url: rawUrl, text, newTab }) => {
    const url = validateEditorUrl(rawUrl);
    if (!url) {
      setEditorSaveStatus('That link URL is not allowed.', 'error');
      return;
    }
    const range = restoreEditorSelection();
    const anchorAttributes = `href="${escapeEditorHtml(url)}"${newTab ? ' target="_blank" rel="noopener noreferrer"' : ''}`;
    if (range && !range.collapsed) {
      document.execCommand('createLink', false, url);
      const current = window.getSelection();
      const anchor = current?.anchorNode?.parentElement?.closest('a');
      if (anchor) {
        anchor.setAttribute('href', url);
        if (newTab) {
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
        } else {
          anchor.removeAttribute('target');
          anchor.removeAttribute('rel');
        }
      }
    } else {
      insertEditorHtml(`<a ${anchorAttributes}>${escapeEditorHtml(text)}</a>`);
    }
    markEditorChanged();
  });
}

function showImageUrlDialog() {
  let imageField;
  imageField = openEditorDialog('Insert image', [
    { name: 'url', label: 'Image URL', type: 'image-url', placeholder: 'https://…', required: true },
    { name: 'alt', label: 'Alt text', placeholder: 'Describe the image for accessibility', required: true },
    { name: 'caption', label: 'Caption (optional)', placeholder: 'Image caption' },
  ], ({ url: rawUrl, alt, caption }) => {
    const url = validateEditorUrl(rawUrl, { image: true });
    if (!url) {
      setEditorSaveStatus('Use a valid HTTPS image URL.', 'error');
      return;
    }
    const width = imageField?.preview.naturalWidth || 0;
    const height = imageField?.preview.naturalHeight || 0;
    const dimensions = width > 0 && width <= 4000 && height > 0 && height <= 4000
      ? ` width="${width}" height="${height}"`
      : '';
    const captionHtml = caption.trim() ? `<figcaption>${escapeEditorHtml(caption.trim())}</figcaption>` : '';
    insertEditorHtml(`<figure class="article-figure"><img src="${escapeEditorHtml(url)}" alt="${escapeEditorHtml(alt.trim())}"${dimensions} loading="lazy" decoding="async">${captionHtml}</figure><p><br></p>`, { block: true });
  });
}

function getYouTubeEmbedUrl(value) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return '';
    let videoId = '';
    if (url.hostname === 'youtu.be') videoId = url.pathname.slice(1);
    else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(url.hostname)) {
      if (url.pathname === '/watch') videoId = url.searchParams.get('v') || '';
      else videoId = url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1] || '';
    }
    return /^[A-Za-z0-9_-]{6,20}$/.test(videoId)
      ? `https://www.youtube-nocookie.com/embed/${videoId}`
      : '';
  } catch {
    return '';
  }
}

function showVideoDialog() {
  openEditorDialog('Embed YouTube video', [
    { name: 'url', label: 'YouTube URL', type: 'url', placeholder: 'https://www.youtube.com/watch?v=…', required: true },
    { name: 'title', label: 'Accessible video title', placeholder: 'Video title', required: true },
  ], ({ url, title }) => {
    const src = getYouTubeEmbedUrl(url);
    if (!src) {
      setEditorSaveStatus('Enter a valid YouTube video URL.', 'error');
      return;
    }
    insertEditorHtml(`<iframe src="${src}" title="${escapeEditorHtml(title.trim())}" width="560" height="315" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe><p><br></p>`, { block: true });
  });
}

function showTableDialog() {
  openEditorDialog('Insert table', [
    { name: 'rows', label: 'Rows', type: 'number', value: 3, min: 1, max: 12, required: true },
    { name: 'columns', label: 'Columns', type: 'number', value: 3, min: 1, max: 8, required: true },
  ], ({ rows, columns }) => {
    const rowCount = Math.min(12, Math.max(1, Number(rows)));
    const columnCount = Math.min(8, Math.max(1, Number(columns)));
    const headers = Array.from({ length: columnCount }, (_, index) => `<th>Header ${index + 1}</th>`).join('');
    const body = Array.from({ length: rowCount - 1 }, () =>
      `<tr>${Array.from({ length: columnCount }, () => '<td>Cell</td>').join('')}</tr>`).join('');
    insertEditorHtml(`<table><thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table><p><br></p>`, { block: true });
  });
}

function insertCodeBlock() {
  openEditorDialog('Insert code block', [
    { name: 'code', label: 'Code', type: 'textarea', placeholder: 'Paste or type code…', required: true },
  ], ({ code }) => {
    insertEditorHtml(`<pre class="article-code-block"><code>${escapeEditorHtml(code)}</code></pre><p><br></p>`, { block: true });
  });
}

function generateEditorToc() {
  const editor = getRichEditor();
  const headings = Array.from(editor.querySelectorAll('h2, h3'))
    .filter(heading => heading.textContent.trim());
  if (!headings.length) {
    setEditorSaveStatus('Add an H2 or H3 heading before generating a table of contents.', 'error');
    return;
  }
  const usedIds = new Set();
  const items = headings.map((heading) => {
    const baseId = heading.textContent.trim().toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'section';
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) id = `${baseId}-${suffix++}`;
    usedIds.add(id);
    heading.id = id;
    return `<li><a href="#${id}">${escapeEditorHtml(heading.textContent.trim())}</a></li>`;
  }).join('');
  insertEditorHtml(`<div class="article-toc"><p>In this article</p><ul>${items}</ul></div>`, { block: true });
}

function showFindReplaceDialog() {
  openEditorDialog('Find and replace', [
    { name: 'find', label: 'Find', required: true },
    { name: 'replace', label: 'Replace with' },
    { name: 'matchCase', label: 'Match case', type: 'checkbox' },
  ], ({ find, replace, matchCase }) => {
    const editor = getRichEditor();
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    let replacements = 0;
    nodes.forEach((node) => {
      const original = node.nodeValue;
      const expression = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), matchCase ? 'g' : 'gi');
      const updated = original.replace(expression, () => {
        replacements += 1;
        return replace;
      });
      if (updated !== original) node.nodeValue = updated;
    });
    if (replacements) {
      editor.dispatchEvent(new Event('input', { bubbles: true }));
      setEditorSaveStatus(`Replaced ${replacements} occurrence${replacements === 1 ? '' : 's'}.`, 'saved');
    } else {
      setEditorSaveStatus('No matches found.', 'idle');
    }
  });
}

function renderArticlePreview() {
  const preview = document.getElementById('articlePreview');
  if (!preview) return;
  const title = document.getElementById('postTitle')?.value.trim() || 'Untitled article';
  const excerpt = document.getElementById('postExcerpt')?.value.trim() || '';
  preview.innerHTML = `<h1 class="article-preview-title">${escapeEditorHtml(title)}</h1>${excerpt ? `<p class="article-excerpt-lead">${escapeEditorHtml(excerpt)}</p>` : ''}${sanitizeArticleEditorHtml(getRichEditor()?.innerHTML || '', { allowLegacyDataImages: true })}`;
}

function applyParagraphFormatting() {
  const editor = getRichEditor();
  const range = restoreEditorSelection();
  if (!editor || !range) return;

  const blockSelector = 'h1, h2, h3, h4, h5, h6, p, div, blockquote';
  const nestedBlockSelector = `${blockSelector}, ul, ol, li, table, figure, pre, hr`;
  const blocks = Array.from(editor.querySelectorAll(blockSelector))
    .filter((block) => range.intersectsNode(block) && !block.querySelector(nestedBlockSelector));

  if (!blocks.length) {
    document.execCommand('formatBlock', false, 'P');
    return;
  }

  const paragraphs = blocks.map((block) => {
    const paragraph = document.createElement('p');
    if (block.hasAttribute('style')) paragraph.setAttribute('style', block.getAttribute('style'));
    paragraph.append(...Array.from(block.childNodes));
    block.replaceWith(paragraph);
    return paragraph;
  });

  const selection = window.getSelection();
  if (selection?.rangeCount && editor.contains(selection.getRangeAt(0).commonAncestorContainer)) {
    rememberEditorSelection();
  } else {
    const fallbackRange = document.createRange();
    fallbackRange.selectNodeContents(paragraphs[paragraphs.length - 1]);
    fallbackRange.collapse(false);
    selection?.removeAllRanges();
    selection?.addRange(fallbackRange);
    rememberEditorSelection();
  }
}

function setEditorMode(previewMode) {
  const editor = getRichEditor();
  const preview = document.getElementById('articlePreview');
  document.getElementById('editorWorkspace').classList.toggle('is-preview-mode', previewMode);
  editor.hidden = previewMode;
  preview.hidden = !previewMode;
  document.getElementById('editorEditMode').classList.toggle('active', !previewMode);
  document.getElementById('editorPreviewMode').classList.toggle('active', previewMode);
  document.getElementById('editorEditMode').setAttribute('aria-selected', String(!previewMode));
  document.getElementById('editorPreviewMode').setAttribute('aria-selected', String(previewMode));
  if (previewMode) renderArticlePreview();
  else editor.focus();
  updateArticleStructure();
}

function runEditorToolbarAction(action, button) {
  const editor = getRichEditor();
  if (!editor) return;
  const command = button?.dataset.cmd;
  const value = button?.dataset.val;

  if (action === 'font-step') {
    const range = restoreEditorSelection();
    let fontNode = range?.startContainer;
    if (fontNode?.nodeType === Node.TEXT_NODE) fontNode = fontNode.parentElement;
    const current = Math.round(Number.parseFloat(getComputedStyle(fontNode || editor).fontSize) || 16);
    const closestIndex = ARTICLE_FONT_SIZES.reduce((best, size, index) =>
      Math.abs(size - current) < Math.abs(ARTICLE_FONT_SIZES[best] - current) ? index : best, 0);
    const next = Math.max(0, Math.min(ARTICLE_FONT_SIZES.length - 1, closestIndex + Number(button.dataset.step)));
    applyEditorFontSize(ARTICLE_FONT_SIZES[next]);
  } else if (action === 'paragraph') {
    applyParagraphFormatting();
  } else if (action === 'block') {
    restoreEditorSelection();
    document.execCommand('formatBlock', false, value);
  } else if (action === 'insert-link') showLinkDialog();
  else if (action === 'insert-image') showImageUrlDialog();
  else if (action === 'upload-image') openImageModalForEditor();
  else if (action === 'insert-video') showVideoDialog();
  else if (action === 'insert-table') showTableDialog();
  else if (action === 'code-block') insertCodeBlock();
  else if (action === 'toc') generateEditorToc();
  else if (action === 'find-replace') showFindReplaceDialog();
  else if (action === 'expand-editor') document.getElementById('editorWorkspace').classList.toggle('is-expanded');
  else if (action === 'distraction-free') {
    document.getElementById('editorWorkspace').classList.toggle('is-distraction-free');
    document.body.classList.toggle('editor-distraction-free');
  } else if (command) {
    restoreEditorSelection();
    document.execCommand(command, false, null);
    convertLegacyFontMarkup('36px');
  }

  editor.dispatchEvent(new Event('input', { bubbles: true }));
}

function setupRichEditor() {
  const editor = getRichEditor();
  const toolbar = document.querySelector('.editor-toolbar');
  if (!editor || !toolbar) return;

  toolbar.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button, input, select')) rememberEditorSelection();
    if (event.target.closest('button')) event.preventDefault();
  });
  toolbar.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action], button[data-cmd]');
    if (!button) return;
    event.preventDefault();
    runEditorToolbarAction(button.dataset.action, button);
  });

  const sizeSelect = document.getElementById('editorFontSize');
  sizeSelect.addEventListener('change', () => {
    if (sizeSelect.value) applyEditorFontSize(sizeSelect.value);
    sizeSelect.value = '';
  });
  toolbar.querySelectorAll('input[type="color"]').forEach((input) => {
    input.addEventListener('input', () => {
      const range = restoreEditorSelection();
      const block = getEditorBlock(range);
      const property = input.dataset.action === 'highlight' ? 'backgroundColor' : 'color';
      if (range?.collapsed) {
        block.style[property] = input.value;
        let node = range.startContainer.nodeType === Node.TEXT_NODE
          ? range.startContainer.parentElement
          : range.startContainer;
        while (node && node !== block) {
          node.style?.removeProperty(property === 'backgroundColor' ? 'background-color' : 'color');
          if (node.getAttribute?.('style') === '') node.removeAttribute('style');
          node = node.parentElement;
        }
      }
        else applyStyleToSelectedText(range, property, input.value);
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  editor.addEventListener('input', () => {
    markEditorChanged();
    updateCurrentEditorFontSize();
    updateCurrentEditorBlock();
  });
  editor.addEventListener('keyup', () => {
    rememberEditorSelection();
    updateCurrentEditorBlock();
  });
  editor.addEventListener('mouseup', () => {
    rememberEditorSelection();
    updateCurrentEditorBlock();
  });
  editor.addEventListener('click', updateCurrentEditorBlock);
  editor.addEventListener('scroll', updateArticleStructure);
  editor.addEventListener('load', updateArticleStructure, true);
  editor.addEventListener('paste', (event) => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    event.preventDefault();
    const html = clipboard.getData('text/html');
    const clean = sanitizeArticleEditorHtml(html || escapeEditorHtml(clipboard.getData('text/plain')).replace(/\n/g, '<br>'));
    document.execCommand('insertHTML', false, clean);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  });
  editor.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'k') {
      event.preventDefault();
      showLinkDialog();
    } else if (key === 'h') {
      event.preventDefault();
      showFindReplaceDialog();
    }
  });
  document.addEventListener('selectionchange', () => {
    updateCurrentEditorFontSize();
    updateCurrentEditorBlock();
  });
  document.getElementById('articleStructureOutline').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-heading-index]');
    if (!button) return;
    const heading = getRichEditor().querySelectorAll('h1,h2,h3,h4,h5,h6')[Number(button.dataset.headingIndex)];
    if (!heading) return;
    heading.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const range = document.createRange();
    range.selectNodeContents(heading);
    range.collapse(true);
    editor.focus();
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    rememberEditorSelection();
    updateCurrentEditorBlock();
  });
  document.getElementById('articleStructureInspector').addEventListener('toggle', updateArticleStructure);
  document.getElementById('editorEditMode').addEventListener('click', () => setEditorMode(false));
  document.getElementById('editorPreviewMode').addEventListener('click', () => setEditorMode(true));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      document.getElementById('editorWorkspace')?.classList.remove('is-distraction-free');
      document.body.classList.remove('editor-distraction-free');
    }
  });
  document.getElementById('postTitle').addEventListener('input', () => {
    if (document.getElementById('articlePreview').hidden === false) renderArticlePreview();
  });
  document.getElementById('postEditorForm').addEventListener('input', (event) => {
    if (event.target !== editor) markEditorChanged();
  });
  document.getElementById('postEditorForm').addEventListener('change', (event) => {
    if (event.target !== editor) markEditorChanged();
  });
  window.addEventListener('resize', updateArticleStructure);
  updateArticleStructure();
  updateCurrentEditorBlock();
  setupEditorDialog();
  updateEditorStatistics();

  window.addEventListener('beforeunload', (event) => {
    if (!editorIsDirty || editorSaveInProgress || articleSubmissionPending) return;
    event.preventDefault();
    event.returnValue = '';
  });
}

export async function initAdminEditor() {
  initEditorThemeToggle();
  initEditorSidebarNavigation();
  requireAdminAuth(async (user) => {
    currentAdminUser = user;
    setupFormControls();
    await loadArticleAuthors();
    await loadArticleCategories();

    const params = new URLSearchParams(window.location.search);
    const id = params.get('id');
    const duplicateId = params.get('duplicate');
    if (id) {
      editingPostId = id;
      document.getElementById('editorPageTitle').textContent = 'Edit Article';
      document.getElementById('publishSubmitBtn').textContent = 'Save Changes';
      await loadPostForEditing(id);
    } else if (duplicateId) {
      sessionStorage.removeItem('animoro-seo-copilot-draft-key');
      duplicateDraftKey = `duplicate_${duplicateId}`;
      document.getElementById('editorPageTitle').textContent = 'Duplicate Article';
      document.getElementById('publishSubmitBtn').textContent = 'Save Draft';
      await loadPostForEditing(duplicateId, { duplicate: true });
    } else {
      editorInitialSnapshot = getEditorSnapshot();
      await restoreEditorAutosave();
    }
    updateSeoReadinessChecklist();
    updateEditorStatistics();
    setupEditorSeoCopilot({
      insertSection: html => insertEditorHtml(html, { block: true }),
    });
  });
}

function initEditorSidebarNavigation() {
  const toggle = document.getElementById('adminMobileToggle');
  const sidebar = document.getElementById('adminSidebar');
  const backdrop = document.getElementById('adminSidebarBackdrop');
  if (!toggle || !sidebar || !backdrop) return;
  sidebar.querySelectorAll('.admin-nav-item').forEach(item => {
    const label = item.textContent.trim();
    item.title = label;
    if (!item.hasAttribute('aria-label')) item.setAttribute('aria-label', label);
  });
  if (!window.matchMedia('(max-width: 768px)').matches) {
    toggle.setAttribute('aria-expanded', String(!document.body.classList.contains('admin-sidebar-collapsed')));
    toggle.setAttribute('aria-label', 'Collapse dashboard navigation');
  }

  const close = () => {
    sidebar.classList.remove('open');
    backdrop.classList.remove('show');
    document.body.classList.remove('admin-navigation-open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open dashboard navigation');
  };

  toggle.addEventListener('click', () => {
    if (window.matchMedia('(max-width: 768px)').matches) {
      const open = sidebar.classList.toggle('open');
      backdrop.classList.toggle('show', open);
      document.body.classList.toggle('admin-navigation-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close dashboard navigation' : 'Open dashboard navigation');
      return;
    }

    const collapsed = document.body.classList.toggle('admin-sidebar-collapsed');
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', collapsed ? 'Expand dashboard navigation' : 'Collapse dashboard navigation');
  });
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  });
}

async function loadArticleAuthors() {
  const select = document.getElementById('postAuthor');
  const status = document.getElementById('postAuthorStatus');
  if (!select) return;
  select.disabled = true;
  try {
    articleAuthors = await getAuthors();
    select.replaceChildren(new Option('Select an author…', ''));
    articleAuthors.forEach(author => select.add(new Option(author.name, author.id)));
    if (!new URLSearchParams(window.location.search).has('id')) {
      const defaultAuthorId = await getDefaultAuthorId();
      if (articleAuthors.some(author => author.id === defaultAuthorId)) {
        select.value = defaultAuthorId;
      }
    }
    if (status) {
      status.textContent = articleAuthors.length
        ? `${articleAuthors.length} author${articleAuthors.length === 1 ? '' : 's'} available.`
        : 'No authors exist yet. Add one in Authors Management before creating an article.';
    }
    authorLoadError = false;
  } catch (error) {
    authorLoadError = true;
    articleAuthors = [];
    if (status) status.textContent = `Could not load authors: ${error.message}`;
    handleFirestoreError(error, 'list', 'authors');
  } finally {
    select.disabled = false;
  }
}

function setupFormControls() {
  document.getElementById('refreshPostCategories')?.addEventListener('click', () => {
    void loadArticleCategories(selectedArticleCategories);
  });
  document.getElementById('postCategorySearch')?.addEventListener('input', renderArticleCategoryOptions);

  // Title -> Slug auto-generate
  const titleInput = document.getElementById('postTitle');
  const slugInput = document.getElementById('postSlug');

  if (titleInput && slugInput) {
    titleInput.addEventListener('input', () => {
      if (!editingPostId && !slugWasManuallyEdited) {
        slugInput.value = normalizeArticleSlug(titleInput.value);
      }
    });
    slugInput.addEventListener('input', () => {
      slugWasManuallyEdited = true;
    });
  }

  // Tags input
  const tagInput = document.getElementById('tagInput');
  if (tagInput) {
    tagInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        addTag(tagInput.value.trim());
        tagInput.value = '';
      }
    });
  }

  setupPublishingDetails();
  setupInternalLinks();
  setupArticleSchema();
  setupRichEditor();

  setupArticleImageModal();

  // Direct cover image URLs remain available alongside Firebase Storage uploads.
  setupCoverImageUrl();

  // Save / Publish form submit
  const form = document.getElementById('postEditorForm');
  if (form) {
    form.addEventListener('submit', handlePostSubmit);
  }
  document.getElementById('postStatus')?.addEventListener('change', event => {
    const fields = document.getElementById('postScheduleFields');
    if (fields) fields.hidden = event.target.value !== 'scheduled';
  });

  const saveDraftBtn = document.getElementById('saveDraftBtn');
  if (saveDraftBtn) {
    saveDraftBtn.addEventListener('click', (e) => {
      e.preventDefault();
      const statusSelect = document.getElementById('postStatus');
      if (statusSelect) {
        statusSelect.value = 'draft';
        statusSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
      handlePostSubmit(e);
    });
  }

  ['postTitle', 'postSlug', 'postExcerpt', 'postSeoTitle', 'postSeoDescription', 'postAuthor', 'postStatus', 'coverUrlInput']
    .forEach(id => {
      document.getElementById(id)?.addEventListener('input', updateSeoReadinessChecklist);
      document.getElementById(id)?.addEventListener('change', updateSeoReadinessChecklist);
    });
  document.getElementById('richEditorArea')?.addEventListener('input', updateSeoReadinessChecklist);
  const coverPreview = document.getElementById('coverPreview');
  if (coverPreview && typeof MutationObserver === 'function') {
    new MutationObserver(updateSeoReadinessChecklist).observe(coverPreview, {
      attributes: true,
      attributeFilter: ['src', 'style'],
    });
  }
  updateSeoReadinessChecklist();
}

function updateSeoReadinessChecklist() {
  const checklist = document.getElementById('seoReadinessChecklist');
  if (!checklist) return;

  const title = document.getElementById('postTitle')?.value.trim() || '';
  const slug = document.getElementById('postSlug')?.value.trim() || '';
  const excerpt = document.getElementById('postExcerpt')?.value.trim() || '';
  const seoTitle = document.getElementById('postSeoTitle')?.value.trim() || title;
  const description = document.getElementById('postSeoDescription')?.value.trim() || excerpt;
  const authorSelect = document.getElementById('postAuthor');
  const author = authorSelect?.value
    ? authorSelect.selectedOptions[0]?.textContent.trim() || ''
    : '';
  const content = document.getElementById('richEditorArea');
  const images = [...(content?.querySelectorAll('img') || [])];
  const missingAlt = images.filter(image => !image.getAttribute('alt')?.trim()).length;
  const internalLinkCount = [...(content?.querySelectorAll('a[href]') || [])].filter(anchor => {
    try {
      const target = new URL(anchor.getAttribute('href'), window.location.origin);
      return target.origin === window.location.origin ||
        target.hostname === 'animoro.in' ||
        target.hostname === 'www.animoro.in';
    } catch {
      return false;
    }
  }).length;
  const coverPreview = document.getElementById('coverPreview');
  const hasCover = Boolean(
    document.getElementById('coverUrlInput')?.value.trim() ||
    (coverPreview && coverPreview.style.display !== 'none' && coverPreview.getAttribute('src'))
  );
  const items = [
    { label: 'SEO title', ready: Boolean(seoTitle), detail: seoTitle ? 'Uses the SEO title or article title fallback.' : 'Add an article title.' },
    { label: 'Meta description', ready: Boolean(description), detail: description ? 'A description or excerpt is available.' : 'Add a meta description or excerpt.' },
    { label: 'Page H1', ready: Boolean(title), detail: title ? 'The article title is used as the page H1.' : 'Add an article title.' },
    { label: 'Image alt text', ready: missingAlt === 0, detail: !images.length ? 'No inline images to review.' : missingAlt ? `${missingAlt} inline image${missingAlt === 1 ? '' : 's'} missing alt text.` : 'All inline images have alt text.' },
    { label: 'Internal links', ready: internalLinkCount > 0, detail: internalLinkCount ? `${internalLinkCount} internal link${internalLinkCount === 1 ? '' : 's'} found.` : 'No internal links found; consider linking to related coverage.' },
    { label: 'Canonical path', ready: Boolean(normalizeArticleSlug(slug || title)), detail: normalizeArticleSlug(slug || title) ? 'The public article route can be derived from its slug.' : 'Add a valid article title or slug.' },
    { label: 'Article schema fields', ready: Boolean(title && author), detail: title && author ? 'Title and author fields are available to the public template.' : 'A title and author are required for complete article metadata.' },
    { label: 'Open Graph fields', ready: Boolean(seoTitle && description && hasCover), detail: seoTitle && description && hasCover ? 'Title, description, and cover image are available.' : 'Check the title, description, and cover image.' },
  ];

  checklist.replaceChildren(...items.map(item => {
    const row = document.createElement('li');
    row.className = item.ready ? 'is-ready' : 'is-review';
    const label = document.createElement('strong');
    label.textContent = item.label;
    const detail = document.createElement('span');
    detail.textContent = item.detail;
    row.append(label, detail);
    return row;
  }));
}

function renderArticleCategorySelector() {
  const chips = document.getElementById('postCategoryChips');
  if (!chips) return;

  chips.replaceChildren();
  selectedArticleCategories.forEach(category => {
    const chip = document.createElement('span');
    chip.className = 'category-selection-chip';
    const name = document.createElement('span');
    name.textContent = category;
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'category-selection-remove';
    removeButton.setAttribute('aria-label', `Remove ${category}`);
    removeButton.textContent = '×';
    removeButton.addEventListener('click', () => {
      selectedArticleCategories = selectedArticleCategories.filter(value => value !== category);
      renderArticleCategorySelector();
      markEditorChanged();
      document.getElementById('postCategorySearch')?.focus();
    });
    chip.append(name, removeButton);
    chips.appendChild(chip);
  });
  renderArticleCategoryOptions();
}

function renderArticleCategoryOptions() {
  const options = document.getElementById('postCategoryOptions');
  const search = document.getElementById('postCategorySearch');
  if (!options) return;

  options.replaceChildren();
  const availableCategories = [...registeredArticleCategories];
  selectedArticleCategories.forEach(name => {
    if (!availableCategories.some(category => category.name === name)) {
      availableCategories.push({ name, isSaved: true });
    }
  });
  const selected = new Set(selectedArticleCategories.map(category => category.toLocaleLowerCase()));
  const searchTerm = search?.value.trim().toLocaleLowerCase() || '';
  const matches = availableCategories.filter(category =>
    !selected.has(category.name.toLocaleLowerCase()) && category.name.toLocaleLowerCase().includes(searchTerm)
  );

  matches.forEach(category => {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'category-selection-option';
    option.setAttribute('role', 'option');
    option.setAttribute('aria-selected', 'false');
    option.textContent = category.isSaved
      ? `${category.name} (saved on this article)`
      : category.name;
    option.addEventListener('click', () => {
      selectedArticleCategories = normalizeArticleCategories([...selectedArticleCategories, category.name]);
      if (search) search.value = '';
      renderArticleCategorySelector();
      markEditorChanged();
      search?.focus();
    });
    options.appendChild(option);
  });

  if (!matches.length) {
    const empty = document.createElement('span');
    empty.className = 'category-selection-empty';
    empty.textContent = searchTerm ? 'No matching categories.' : 'All available categories are selected.';
    options.appendChild(empty);
  }
}

async function loadArticleCategories(savedCategories = selectedArticleCategories) {
  const status = document.getElementById('postCategoryStatus');
  const refreshButton = document.getElementById('refreshPostCategories');
  const search = document.getElementById('postCategorySearch');
  if (!search) return false;

  if (refreshButton) refreshButton.disabled = true;
  search.disabled = true;
  if (status) status.textContent = 'Loading categories...';
  categoryLoadError = false;

  try {
    await ensureLegacyArticleCategories();
    registeredArticleCategories = await getRegisteredCategories();
    selectedArticleCategories = normalizeArticleCategories(savedCategories);
    renderArticleCategorySelector();
    search.disabled = false;
    search.placeholder = registeredArticleCategories.length
      ? 'Search categories...'
      : 'No categories available';

    const unregisteredCategories = selectedArticleCategories.filter(selected =>
      !registeredArticleCategories.some(category => category.name === selected)
    );
    if (registeredArticleCategories.length === 0) {
      if (status) {
        status.textContent = unregisteredCategories.length
          ? 'No categories are registered. Saved categories are preserved; add categories in the Categories Manager.'
          : 'No categories are registered. Add one in the Categories Manager.';
      }
    } else if (status) {
      status.textContent = unregisteredCategories.length
        ? `${registeredArticleCategories.length} categories loaded. Saved categories not in the registry are preserved for this article.`
        : `${registeredArticleCategories.length} categories loaded.`;
    }
    return true;
  } catch (error) {
    categoryLoadError = true;
    registeredArticleCategories = [];
    selectedArticleCategories = normalizeArticleCategories(savedCategories);
    renderArticleCategorySelector();
    search.disabled = true;
    if (status) {
      status.textContent = `Could not load categories: ${error.message} Use Refresh categories to try again.`;
    }
    handleFirestoreError(error, 'list', 'categories');
    return false;
  } finally {
    if (refreshButton) refreshButton.disabled = false;
  }
}

function selectSavedArticleCategories(categories) {
  selectedArticleCategories = normalizeArticleCategories(categories);
  renderArticleCategorySelector();
}

function addTag(tag) {
  const updatedTags = normalizeArticleTags([...postTags, tag]);
  if (updatedTags.length > postTags.length) {
    postTags = updatedTags;
    renderTagChips();
    markEditorChanged();
  }
}

function removeTag(tag) {
  postTags = postTags.filter(t => t !== tag);
  renderTagChips();
  markEditorChanged();
}

function renderTagChips() {
  const container = document.getElementById('tagsContainer');
  const tagInput = document.getElementById('tagInput');
  if (!container) return;

  container.querySelectorAll('.tag-badge').forEach(el => el.remove());

  postTags.forEach(tag => {
    const badge = document.createElement('span');
    badge.className = 'tag-badge';
    const label = document.createElement('span');
    label.textContent = `#${tag}`;
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.setAttribute('aria-label', `Remove tag ${tag}`);
    removeButton.textContent = '×';
    removeButton.addEventListener('click', () => removeTag(tag));
    badge.append(label, removeButton);
    container.insertBefore(badge, tagInput);
  });
}

function getCurrentArticleDraft() {
  const title = document.getElementById('postTitle')?.value.trim() || '';
  const excerpt = document.getElementById('postExcerpt')?.value.trim() || '';
  const authorSelect = document.getElementById('postAuthor');
  return {
    title,
    excerpt,
    content: getRichEditor()?.innerHTML || '',
    slug: document.getElementById('postSlug')?.value.trim() || '',
    coverImage: document.getElementById('coverUrlInput')?.value.trim() ||
      (document.getElementById('coverPreview')?.getAttribute('src') || ''),
    categories: selectedArticleCategories,
    category: selectedArticleCategories[0] || '',
    tags: postTags,
    keywords: postTags,
    authorName: authorSelect?.selectedOptions[0]?.textContent.trim() || '',
  };
}

function updateInternalLinkCount() {
  const content = getRichEditor();
  const embeddedCount = content
    ? [...content.querySelectorAll('a[href]')].filter(anchor => {
        try {
          const target = new URL(anchor.getAttribute('href'), window.location.origin);
          return target.hostname === 'www.animoro.in' || target.hostname === 'animoro.in';
        } catch {
          return false;
        }
      }).length
    : 0;
  const count = new Set([
    ...selectedInternalLinks.map(link => link.slug),
    ...[...(content?.querySelectorAll('a[href]') || [])].flatMap(anchor => {
      const match = anchor.getAttribute('href')?.match(/^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
      return match ? [match[1]] : [];
    }),
  ]).size;
  const label = document.getElementById('internalLinkCount');
  if (label) label.textContent = `${count || embeddedCount} link${count === 1 ? '' : 's'}`;
  updateSeoReadinessChecklist();
}

function renderSelectedInternalLinks() {
  const container = document.getElementById('selectedInternalLinks');
  if (!container) return;
  container.replaceChildren();
  selectedInternalLinks.forEach((link, index) => {
    const row = document.createElement('div');
    row.className = 'selected-internal-link';
    if (link.slug === activeInternalLinkSlug) row.classList.add('is-selected');
    const copy = document.createElement('div');
    copy.className = 'internal-link-result-copy';
    const title = document.createElement('strong');
    title.textContent = link.anchorText || link.title;
    const detail = document.createElement('small');
    detail.textContent = link.path;
    copy.append(title, detail);
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'action-btn-sm';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      selectedInternalLinks.splice(index, 1);
      if (activeInternalLinkSlug === link.slug) activeInternalLinkSlug = '';
      renderSelectedInternalLinks();
      renderInternalLinkCandidates();
      updateInternalLinkCount();
      markEditorChanged();
    });
    row.addEventListener('click', event => {
      if (event.target === remove) return;
      activeInternalLinkSlug = link.slug;
      renderSelectedInternalLinks();
    });
    row.append(copy, remove);
    container.append(row);
  });
  const insertButton = document.getElementById('insertInternalLinkBtn');
  if (insertButton) insertButton.disabled = selectedInternalLinks.length === 0;
  updateInternalLinkCount();
}

function renderInternalLinkCandidates() {
  const container = document.getElementById('internalLinkSuggestions');
  if (!container) return;
  const query = document.getElementById('internalLinkSearch')?.value || '';
  const current = getCurrentArticleDraft();
  let candidates = query
    ? searchInternalLinkCandidates(publishedArticleCandidates, query)
    : [...publishedArticleCandidates]
        .map(post => ({ post, score: scoreRelatedArticle(current, post) }))
        .filter(item => item.score >= 0)
        .sort((left, right) => right.score - left.score || (left.post.title || '').localeCompare(right.post.title || ''))
        .slice(0, 12)
        .map(item => item.post);
  candidates = candidates
    .filter(post => post.slug !== current.slug)
    .slice(0, 20);
  container.replaceChildren();
  if (!candidates.length) {
    const empty = document.createElement('p');
    empty.className = 'editor-field-hint';
    empty.textContent = 'No matching published articles found.';
    container.append(empty);
    return;
  }
  candidates.forEach(post => {
    const selected = selectedInternalLinks.some(link => link.slug === post.slug);
    const row = document.createElement('div');
    row.className = `internal-link-result${selected ? ' is-selected' : ''}`;
    const copy = document.createElement('div');
    copy.className = 'internal-link-result-copy';
    const title = document.createElement('strong');
    title.textContent = post.title || 'Untitled article';
    const detail = document.createElement('small');
    detail.textContent = [post.animeTitle, getArticleCategories(post)[0], post.authorName].filter(Boolean).join(' · ');
    copy.append(title, detail);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action-btn-sm';
    button.textContent = selected ? 'Selected' : 'Select';
    button.disabled = selected;
    button.addEventListener('click', () => {
      selectedInternalLinks = normalizeInternalLinks([
        ...selectedInternalLinks,
        { slug: post.slug, title: post.title || 'Untitled article', anchorText: '' },
      ]);
      activeInternalLinkSlug = post.slug;
      renderSelectedInternalLinks();
      renderInternalLinkCandidates();
      markEditorChanged();
    });
    row.append(copy, button);
    container.append(row);
  });
}

async function loadPublishedArticleCandidates() {
  const status = document.getElementById('internalLinkSearchStatus');
  if (!db) return;
  try {
    if (status) status.textContent = 'Loading published articles…';
    const snapshot = await getDocs(query(
      collection(db, 'posts'),
      where('status', '==', 'published'),
      limit(300)
    ));
    publishedArticleCandidates = snapshot.docs.map(documentSnapshot => ({
      id: documentSnapshot.id,
      ...documentSnapshot.data(),
    })).filter(post => isValidArticleSlug(post.slug));
    if (status) status.textContent = `${publishedArticleCandidates.length} published article${publishedArticleCandidates.length === 1 ? '' : 's'} available.`;
    renderInternalLinkCandidates();
  } catch (error) {
    console.error('Could not load internal link candidates:', error);
    if (status) status.textContent = 'Published article search is unavailable.';
  }
}

function setupInternalLinks() {
  const search = document.getElementById('internalLinkSearch');
  search?.addEventListener('input', () => {
    renderInternalLinkCandidates();
  });
  document.getElementById('insertInternalLinkBtn')?.addEventListener('click', () => {
    const selectedSlug = activeInternalLinkSlug || selectedInternalLinks[0]?.slug;
    const selected = selectedInternalLinks.find(link => link.slug === selectedSlug);
    if (!selected) return;
    const existing = [...(getRichEditor()?.querySelectorAll('a[href]') || [])]
      .some(anchor => anchor.getAttribute('href') === `/blog/${selected.slug}`);
    if (existing) {
      showFeedback(document.getElementById('editorFeedback'), 'This article is already linked in the content.', 'error');
      return;
    }
    const anchorTextInput = document.getElementById('internalLinkAnchorText');
    const anchorText = anchorTextInput?.value.trim() || selected.anchorText || selected.title || 'Read related article';
    const editor = restoreEditorSelection();
    if (!editor) return;
    const anchor = document.createElement('a');
    anchor.href = `/blog/${encodeURIComponent(selected.slug)}`;
    anchor.textContent = anchorText;
    anchor.setAttribute('rel', 'noopener');
    const range = window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0) : null;
    if (range && getRichEditor()?.contains(range.commonAncestorContainer)) {
      range.deleteContents();
      range.insertNode(anchor);
      range.setStartAfter(anchor);
      range.collapse(true);
    } else {
      getRichEditor()?.appendChild(anchor);
    }
    selected.anchorText = anchorText;
    rememberEditorSelection();
    markEditorChanged();
    renderSelectedInternalLinks();
  });
  loadPublishedArticleCandidates();
  renderSelectedInternalLinks();
}

function toDatetimeLocalValue(value) {
  if (!value) return '';
  try {
    const date = value.toDate ? value.toDate() : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const offset = date.getTimezoneOffset();
    return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
  } catch {
    return '';
  }
}

function getArticleSchemaDraft() {
  const schemaCanonical = document.getElementById('schemaCanonicalUrl')?.value.trim() ||
    `https://www.animoro.in/blog/${normalizeArticleSlug(document.getElementById('postSlug')?.value.trim() || document.getElementById('postTitle')?.value.trim() || 'article')}`;
  return normalizeArticleSchema({
    ...getCurrentArticleDraft(),
    articleSchema: {
      schemaType: document.getElementById('schemaType')?.value || 'BlogPosting',
      headline: document.getElementById('schemaHeadline')?.value.trim() || '',
      description: document.getElementById('schemaDescription')?.value.trim() || '',
      imageUrl: document.getElementById('schemaImageUrl')?.value.trim() || '',
      authorName: document.getElementById('schemaAuthorName')?.value.trim() || '',
      publisherName: document.getElementById('schemaPublisherName')?.value.trim() || 'Animoro',
      publisherLogoUrl: document.getElementById('schemaPublisherLogoUrl')?.value.trim() || '',
      datePublished: document.getElementById('schemaDatePublished')?.value
        ? new Date(document.getElementById('schemaDatePublished').value).toISOString()
        : '',
      dateModified: document.getElementById('schemaDateModified')?.value
        ? new Date(document.getElementById('schemaDateModified').value).toISOString()
        : '',
      articleSection: document.getElementById('schemaArticleSection')?.value.trim() || '',
      keywords: document.getElementById('schemaKeywords')?.value.trim() || '',
      mainEntity: document.getElementById('schemaMainEntity')?.value.trim() || '',
      canonicalUrl: schemaCanonical,
    },
  }, schemaCanonical);
}

function updateArticleSchemaPreview() {
  const canonicalUrl = document.getElementById('schemaCanonicalUrl')?.value.trim() ||
    `https://www.animoro.in/blog/${normalizeArticleSlug(document.getElementById('postSlug')?.value.trim() || document.getElementById('postTitle')?.value.trim() || 'article')}`;
  const schema = getArticleSchemaDraft();
  const warnings = validateArticleSchema(schema, canonicalUrl);
  const warningElement = document.getElementById('articleSchemaWarnings');
  if (warningElement) {
    warningElement.textContent = warnings.length ? warnings.join(' · ') : 'Schema fields look complete.';
  }
  const preview = document.getElementById('articleSchemaPreview');
  if (preview) {
    preview.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': schema.schemaType,
      headline: schema.headline,
      description: schema.description,
      image: schema.imageUrl ? [schema.imageUrl] : undefined,
      author: schema.authorName ? { '@type': 'Person', name: schema.authorName } : undefined,
      publisher: {
        '@type': 'Organization',
        name: schema.publisherName,
        logo: { '@type': 'ImageObject', url: schema.publisherLogoUrl },
      },
      datePublished: schema.datePublished || undefined,
      dateModified: schema.dateModified || undefined,
      articleSection: schema.articleSection ? schema.articleSection.split(',').map(value => value.trim()).filter(Boolean) : undefined,
      keywords: schema.keywords || undefined,
      mainEntityOfPage: { '@type': 'WebPage', '@id': schema.canonicalUrl },
      url: schema.canonicalUrl,
    }, null, 2);
  }
}

function setupArticleSchema() {
  const ids = [
    'schemaType', 'schemaHeadline', 'schemaDescription', 'schemaImageUrl', 'schemaAuthorName',
    'schemaPublisherName', 'schemaPublisherLogoUrl', 'schemaDatePublished', 'schemaDateModified',
    'schemaArticleSection', 'schemaKeywords', 'schemaMainEntity', 'schemaCanonicalUrl',
  ];
  ids.forEach(id => {
    document.getElementById(id)?.addEventListener('input', updateArticleSchemaPreview);
    document.getElementById(id)?.addEventListener('change', updateArticleSchemaPreview);
  });
  ['postTitle', 'postSlug', 'postExcerpt', 'postSeoDescription', 'postAuthor', 'coverUrlInput'].forEach(id => {
    document.getElementById(id)?.addEventListener('input', () => {
      populateSchemaDefaults({ preserve: true });
      updateArticleSchemaPreview();
    });
  });
  populateSchemaDefaults();
  updateArticleSchemaPreview();
}

function populateSchemaDefaults({ preserve = false } = {}) {
  const draft = getCurrentArticleDraft();
  const canonicalUrl = `https://www.animoro.in/blog/${normalizeArticleSlug(document.getElementById('postSlug')?.value.trim() || draft.title || 'article')}`;
  const setDefault = (id, value) => {
    const field = document.getElementById(id);
    if (field && (!preserve || !field.value)) field.value = value || '';
  };
  setDefault('schemaHeadline', draft.title);
  setDefault('schemaDescription', draft.excerpt);
  setDefault('schemaImageUrl', draft.coverImage);
  setDefault('schemaAuthorName', draft.authorName);
  setDefault('schemaPublisherName', 'Animoro');
  setDefault('schemaPublisherLogoUrl', 'https://www.animoro.in/animoro-logo-circle.png');
  setDefault('schemaArticleSection', selectedArticleCategories.join(', '));
  setDefault('schemaKeywords', postTags.join(', '));
  setDefault('schemaCanonicalUrl', canonicalUrl);
}

function setupPublishingDetails() {
  const titleInput = document.getElementById('postSeoTitle');
  const descriptionInput = document.getElementById('postSeoDescription');
  const featuredInput = document.getElementById('postFeatured');
  const featuredOrder = document.getElementById('postFeaturedOrder');
  const animeTitleInput = document.getElementById('postAnimeTitle');
  const animeSlugInput = document.getElementById('postAnimeSlug');
  const animeSuggestionsList = document.getElementById('articleAnimeSuggestions');
  const animeSearchStatus = document.getElementById('articleAnimeSearchStatus');

  const updateSeoCounter = (input, counterId, recommendedLength) => {
    const counter = document.getElementById(counterId);
    if (!counter) return;
    const isOverRecommendation = input.value.length > recommendedLength;
    counter.textContent = `${input.value.length} / ${input.maxLength} characters${isOverRecommendation ? ` — recommended maximum is ${recommendedLength}` : ''}`;
    counter.classList.toggle('is-warning', isOverRecommendation);
  };
  titleInput?.addEventListener('input', () => updateSeoCounter(titleInput, 'postSeoTitleCounter', 60));
  descriptionInput?.addEventListener('input', () => updateSeoCounter(descriptionInput, 'postSeoDescriptionCounter', 160));
  if (titleInput) updateSeoCounter(titleInput, 'postSeoTitleCounter', 60);
  if (descriptionInput) updateSeoCounter(descriptionInput, 'postSeoDescriptionCounter', 160);

  const updateFeaturedOrderVisibility = () => {
    const orderGroup = document.getElementById('featuredOrderGroup');
    if (orderGroup && featuredInput) orderGroup.hidden = !featuredInput.checked;
  };
  featuredInput?.addEventListener('change', updateFeaturedOrderVisibility);
  updateFeaturedOrderVisibility();

  animeSlugInput?.addEventListener('input', () => {
    animeSlugWasManuallyEdited = true;
  });

  document.getElementById('clearRelatedAnime')?.addEventListener('click', () => {
    clearTimeout(animeSearchTimer);
    animeSearchRequest += 1;
    if (animeTitleInput) animeTitleInput.value = '';
    if (animeSlugInput) animeSlugInput.value = '';
    lastSelectedAnimeTitle = '';
    lastAutoAnimeSlug = '';
    animeSlugWasManuallyEdited = false;
    if (animeSearchStatus) animeSearchStatus.textContent = 'Related anime cleared.';
    animeSuggestionsList?.replaceChildren();
    animeSuggestions.clear();
    animeTitleInput?.focus();
    markEditorChanged();
  });

  animeTitleInput?.addEventListener('input', () => {
    const selectedAnime = animeSuggestions.get(animeTitleInput.value);
    if (selectedAnime) {
      animeTitleInput.value = selectedAnime.title;
      lastSelectedAnimeTitle = selectedAnime.title;
      const animeSlug = normalizeAnimeSlug(selectedAnime.slug || selectedAnime.title);
      if (!animeSlugWasManuallyEdited && animeSlugInput) {
        animeSlugInput.value = animeSlug;
        lastAutoAnimeSlug = animeSlug;
      }
      if (animeSearchStatus) animeSearchStatus.textContent = `Selected ${selectedAnime.title}.`;
      return;
    }

    if (lastSelectedAnimeTitle && animeTitleInput.value !== lastSelectedAnimeTitle) {
      if (!animeSlugWasManuallyEdited && animeSlugInput?.value === lastAutoAnimeSlug) {
        animeSlugInput.value = '';
        lastAutoAnimeSlug = '';
      }
      lastSelectedAnimeTitle = '';
    }

    clearTimeout(animeSearchTimer);
    animeSearchRequest += 1;
    const searchTerm = animeTitleInput.value.trim();
    if (searchTerm.length < 2) {
      animeSuggestionsList?.replaceChildren();
      animeSuggestions.clear();
      if (animeSearchStatus) animeSearchStatus.textContent = searchTerm
        ? 'Type at least 2 characters to search.'
        : 'Search existing anime records by title or alternative title.';
      return;
    }
    animeSearchTimer = setTimeout(() => searchRelatedAnime(searchTerm), 250);
  });

  async function searchRelatedAnime(searchTerm) {
    if (!db || !isConfigured || !animeSuggestionsList) {
      if (animeSearchStatus) animeSearchStatus.textContent = 'Anime search is unavailable because Firebase is not configured.';
      return;
    }
    const request = ++animeSearchRequest;
    if (animeSearchStatus) animeSearchStatus.textContent = 'Searching anime…';
    try {
      const searchVariations = [...new Set([
        searchTerm,
        `${searchTerm.charAt(0).toLocaleUpperCase()}${searchTerm.slice(1)}`,
      ])];
      const [titleMatches, alternativeMatches] = await Promise.all([
        Promise.all(searchVariations.map(term => getDocs(query(
          collection(db, 'anime'),
          orderBy('title'),
          startAt(term),
          endAt(`${term}\uf8ff`),
          limit(10)
        )))),
        Promise.all(searchVariations.map(term => getDocs(query(
          collection(db, 'anime'),
          where('alternativeTitles', 'array-contains', term),
          limit(10)
        )))),
      ]);
      if (request !== animeSearchRequest) return;

      const records = new Map();
      [...titleMatches, ...alternativeMatches]
        .flatMap(snapshot => snapshot.docs)
        .forEach(document => {
          const anime = document.data();
          if (typeof anime.title !== 'string' || !anime.title.trim()) return;
          const alternatives = Array.isArray(anime.alternativeTitles)
            ? anime.alternativeTitles.filter(value => typeof value === 'string' && value.trim())
            : [];
          const displayValue = alternatives.length
            ? `${anime.title} — ${alternatives.slice(0, 2).join(', ')}`
            : anime.title;
          records.set(document.id, {
            displayValue,
            title: anime.title.trim(),
            slug: typeof anime.slug === 'string' ? anime.slug : '',
          });
        });

      animeSuggestions = new Map([...records.values()].map(anime => [anime.displayValue, anime]));
      animeSuggestionsList.replaceChildren(...[...animeSuggestions.keys()].map(value => {
        const option = document.createElement('option');
        option.value = value;
        return option;
      }));
      if (animeSearchStatus) animeSearchStatus.textContent = records.size
        ? `${records.size} matching anime found. Select a suggestion to link it.`
        : 'No matching anime found.';
    } catch (error) {
      if (request !== animeSearchRequest) return;
      console.error('Could not search anime records for article linking:', error);
      if (animeSearchStatus) animeSearchStatus.textContent = 'Anime search failed. Check your connection and try again.';
    }
  }
}

let savedImageInsertRange = null;
let articleImageModalState = [];
let articleImageUploadInProgress = false;

function getCurrentArticleIdFromEditor() {
  const params = new URLSearchParams(window.location.search);
  return params.get('id') || editingPostId || '';
}

function saveCurrentArticleEditorSelection() {
  const editor = document.getElementById('richEditorArea');
  const selection = window.getSelection();

  if (!selection || selection.rangeCount === 0 || !editor) {
    savedImageInsertRange = null;
    return false;
  }

  const range = selection.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) {
    savedImageInsertRange = null;
    return false;
  }

  savedImageInsertRange = range.cloneRange();
  return true;
}

function openImageModalForEditor() {
  const editor = document.getElementById('richEditorArea');
  const articleId = getCurrentArticleIdFromEditor();

  if (!editor) return;

  if (!articleId) {
    const feedbackEl = document.getElementById('editorFeedback');
    showFeedback(feedbackEl, 'Please save this article before adding body images so it has an article ID.', 'error');
    return;
  }

  saveCurrentArticleEditorSelection();
  editor.focus();
  const modal = document.getElementById('articleImageModalOverlay');
  if (!modal) return;

  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');
  loadArticleImageLibrary();
  const fileInput = document.getElementById('articleImageFileInput');
  if (fileInput) fileInput.focus();
}

function closeImageModalForEditor(resetSelection = false) {
  if (articleImageUploadInProgress) return;
  const modal = document.getElementById('articleImageModalOverlay');
  if (modal) {
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
  }

  const dropzone = document.getElementById('articleImageDropzone');
  if (dropzone) {
    dropzone.classList.remove('dragover');
    const text = document.getElementById('dropzoneText');
    if (text) text.textContent = 'Drag & Drop Images Here';
  }

  const input = document.getElementById('articleImageFileInput');
  if (input) input.value = '';

  articleImageModalState.forEach(item => URL.revokeObjectURL(item.preview));
  articleImageModalState = [];
  renderArticleImageModalItems();

  if (resetSelection && savedImageInsertRange) {
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(savedImageInsertRange.cloneRange());
    }
  }
}

function getArticleImageModalInsertHtml(images) {
  const batchId = `article-image-batch-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return images.map((image) => {
    const alt = escapeEditorHtml(image.alt || 'Article image');
    const src = escapeEditorHtml(image.src || '');
    const caption = image.caption?.trim()
      ? `<figcaption>${escapeEditorHtml(image.caption.trim())}</figcaption>`
      : '';
    const width = Number.isFinite(image.width) ? ` width="${image.width}"` : '';
    const height = Number.isFinite(image.height) ? ` height="${image.height}"` : '';
    return `<figure class="article-figure"><img src="${src}" alt="${alt}"${width}${height} loading="lazy" decoding="async" class="article-content-image" data-image-batch="${batchId}" />${caption}</figure>`;
  }).join('');
}

function restoreSavedSelectionAndInsert(images) {
  const editor = document.getElementById('richEditorArea');
  const selection = window.getSelection();

  if (!editor) return;

  let rangeToUse = savedImageInsertRange ? savedImageInsertRange.cloneRange() : null;

  if (!rangeToUse) {
    const fallbackRange = document.createRange();
    fallbackRange.selectNodeContents(editor);
    fallbackRange.collapse(false);
    rangeToUse = fallbackRange;
  }

  const imageCount = editor.querySelectorAll('.article-content-image').length;
  if (selection) {
    selection.removeAllRanges();
    selection.addRange(rangeToUse);
  }
  editor.focus();
  document.execCommand('insertHTML', false, sanitizeArticleEditorHtml(getArticleImageModalInsertHtml(images)));
  const insertedImages = Array.from(editor.querySelectorAll('.article-content-image')).slice(imageCount);
  const lastInserted = insertedImages[insertedImages.length - 1];

  if (selection && lastInserted) {
    const cursorRange = document.createRange();
    cursorRange.setStartAfter(lastInserted.closest('figure') || lastInserted);
    cursorRange.collapse(true);
    selection.removeAllRanges();
    selection.addRange(cursorRange);
  }

  editor.dispatchEvent(new Event('input', { bubbles: true }));
  rememberEditorSelection();
  savedImageInsertRange = null;
}

function createImageModalStatus(message, type = 'info') {
  const status = document.getElementById('articleImageModalStatus');
  if (!status) return;
  status.textContent = message;
  status.className = `article-image-modal-status ${type}`;
}

function renderArticleImageModalItems() {
  const section = document.getElementById('articleImageSelectedSection');
  const list = document.getElementById('articleImageSelectedList');
  const countBadge = document.getElementById('articleImageCountBadge');
  const insertBtn = document.getElementById('insertArticleImagesBtn');

  if (!section || !list || !countBadge || !insertBtn) return;

  list.innerHTML = '';
  countBadge.textContent = String(articleImageModalState.length);

  if (!articleImageModalState.length) {
    section.style.display = 'none';
    insertBtn.disabled = true;
    return;
  }

  section.style.display = 'block';
  insertBtn.disabled = articleImageUploadInProgress;

  articleImageModalState.forEach((item, index) => {
    const card = document.createElement('div');
    card.className = 'article-image-item';

    const previewWrap = document.createElement('div');
    previewWrap.className = 'article-image-thumb-wrap';

    const thumb = document.createElement('img');
    thumb.src = item.preview;
    thumb.alt = item.alt || item.fileName;
    thumb.className = 'article-image-thumb';

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'article-image-remove';
    removeBtn.textContent = '×';
    removeBtn.title = 'Remove image';
    removeBtn.disabled = articleImageUploadInProgress;
    removeBtn.addEventListener('click', () => {
      URL.revokeObjectURL(item.preview);
      articleImageModalState.splice(index, 1);
      renderArticleImageModalItems();
    });

    previewWrap.appendChild(thumb);
    previewWrap.appendChild(removeBtn);

    const meta = document.createElement('div');
    meta.className = 'article-image-meta';

    const label = document.createElement('label');
    label.className = 'article-image-field-label';
    label.textContent = 'Alt Text';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'article-image-alt-input';
    input.maxLength = 500;
    input.disabled = articleImageUploadInProgress;
    input.value = item.alt || '';
    input.placeholder = 'Itachi Uchiha';
    input.addEventListener('input', (event) => {
      item.alt = event.target.value.trim() || item.defaultAlt || 'Article image';
    });

    const captionLabel = document.createElement('label');
    captionLabel.className = 'article-image-field-label';
    captionLabel.textContent = 'Caption (optional)';

    const captionInput = document.createElement('input');
    captionInput.type = 'text';
    captionInput.className = 'article-image-caption-input';
    captionInput.disabled = articleImageUploadInProgress;
    captionInput.value = item.caption || '';
    captionInput.placeholder = 'Image caption';
    captionInput.addEventListener('input', (event) => {
      item.caption = event.target.value;
    });

    const fileName = document.createElement('div');
    fileName.className = 'article-image-filename';
    fileName.textContent = item.fileName;

    const progress = document.createElement('progress');
    progress.className = 'image-transfer-progress';
    progress.max = 100;
    progress.value = item.progress || 0;
    progress.hidden = !articleImageUploadInProgress;
    progress.setAttribute('aria-label', `Upload progress for ${item.fileName}`);
    item.progressElement = progress;

    meta.appendChild(fileName);
    meta.appendChild(progress);
    meta.appendChild(label);
    meta.appendChild(input);
    meta.appendChild(captionLabel);
    meta.appendChild(captionInput);

    card.appendChild(previewWrap);
    card.appendChild(meta);
    list.appendChild(card);
  });
}

async function loadArticleImageLibrary() {
  const list = document.getElementById('articleImageLibraryList');
  const status = document.getElementById('articleImageLibraryStatus');
  if (!list || !status || !db) return;

  status.textContent = 'Loading saved images…';
  status.className = 'article-image-modal-status';
  list.replaceChildren();
  try {
    const snapshot = await getDocs(query(collection(db, 'imageAssets'), limit(50)));
    const assets = snapshot.docs
      .map(document => ({ id: document.id, ...document.data() }))
      .filter(asset => typeof asset.url === 'string' && /^https:\/\//i.test(asset.url));
    if (!assets.length) {
      status.textContent = 'No saved R2 images found.';
      return;
    }

    status.textContent = `${assets.length} saved image${assets.length === 1 ? '' : 's'} shown.`;
    assets.forEach((asset) => {
      const card = document.createElement('article');
      card.className = 'article-image-library-card';
      const image = document.createElement('img');
      image.src = asset.url;
      image.alt = asset.alt || asset.fileName || 'Saved article image';
      image.loading = 'lazy';
      image.decoding = 'async';
      if (Number.isFinite(asset.width) && asset.width > 0) image.width = asset.width;
      if (Number.isFinite(asset.height) && asset.height > 0) image.height = asset.height;

      const name = document.createElement('div');
      name.className = 'article-image-filename';
      name.textContent = asset.fileName || 'Saved image';

      const rights = document.createElement('p');
      rights.className = 'article-image-modal-status';
      const rightsStatus = asset.commercialUseStatus || 'UNVERIFIED';
      rights.textContent = `Rights: ${rightsStatus}${asset.rightsReviewStatus === 'FLAGGED_FOR_REVIEW' ? ' — review required' : ''}`;

      const actions = document.createElement('div');
      actions.className = 'article-image-library-actions';
      const insertButton = document.createElement('button');
      insertButton.type = 'button';
      insertButton.className = 'action-btn-sm';
      insertButton.textContent = 'Insert';
      insertButton.setAttribute('aria-label', `Insert ${asset.fileName || 'saved image'}`);
      insertButton.addEventListener('click', () => {
        restoreSavedSelectionAndInsert([{
          src: asset.url,
          alt: asset.alt || asset.fileName || 'Article image',
          width: asset.width,
          height: asset.height,
        }]);
      });

      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'action-btn-sm';
      deleteButton.textContent = 'Delete';
      deleteButton.setAttribute('aria-label', `Delete ${asset.fileName || 'saved image'} from storage`);
      deleteButton.addEventListener('click', async () => {
        const currentCoverUrl = document.getElementById('coverUrlInput')?.value.trim();
        const editorUsesImage = Array.from(getRichEditor()?.querySelectorAll('img') || [])
          .some(articleImage => articleImage.src === asset.url);
        if (editorUsesImage || currentCoverUrl === asset.url) {
          status.textContent = 'Remove this image from the current unsaved article before deleting it.';
          status.className = 'article-image-modal-status error';
          return;
        }
        if (!window.confirm('Delete this stored image? Images still referenced by an article or anime entry cannot be deleted.')) return;
        deleteButton.disabled = true;
        status.textContent = 'Checking references and deleting…';
        try {
          const token = await auth.currentUser?.getIdToken();
          if (!token) throw new Error('Please sign in again before deleting images.');
          const response = await fetch('/api/delete-image', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ url: asset.url }),
          });
          const result = await response.json();
          if (!response.ok || result.success !== true) {
            throw new Error(result.message || 'Could not delete the image.');
          }
          status.textContent = 'Image deleted from storage.';
          await loadArticleImageLibrary();
        } catch (error) {
          status.textContent = error.message || 'Could not delete the image.';
          status.className = 'article-image-modal-status error';
          deleteButton.disabled = false;
        }
      });

      actions.append(insertButton, deleteButton);
      card.append(image, name, rights, actions);
      list.appendChild(card);
    });
  } catch (error) {
    console.error('Could not load the saved image library:', error);
    status.textContent = 'Could not load saved images. Check admin access and retry.';
    status.className = 'article-image-modal-status error';
  }
}

function handleArticleImageFiles(fileList) {
  if (articleImageUploadInProgress || !fileList || fileList.length === 0) return;

  const files = Array.from(fileList);
  const queued = [];

  files.forEach((file) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      const feedbackEl = document.getElementById('editorFeedback');
      showFeedback(feedbackEl, 'Unsupported file type. Please use JPG, JPEG, PNG, or WEBP.', 'error');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      const feedbackEl = document.getElementById('editorFeedback');
      showFeedback(feedbackEl, 'Image is too large. Please choose an image smaller than 15 MB.', 'error');
      return;
    }

    const defaultAlt = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Article image';
    queued.push({
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      file,
      preview: URL.createObjectURL(file),
      fileName: file.name,
      alt: defaultAlt,
      caption: '',
      defaultAlt,
      progress: 0,
    });
  });
  articleImageModalState = [...articleImageModalState, ...queued];
  renderArticleImageModalItems();
}

function getArticleImageModalDropzoneText() {
  return document.getElementById('dropzoneText');
}

function setupArticleImageModal() {
  const modal = document.getElementById('articleImageModalOverlay');
  if (!modal) return;

  const fileInput = document.getElementById('articleImageFileInput');
  const dropzone = document.getElementById('articleImageDropzone');
  const chooseBtn = document.getElementById('articleImageChooseBtn');
  const closeBtn = document.getElementById('closeArticleImageModalBtn');
  const cancelBtn = document.getElementById('cancelArticleImageModalBtn');
  const insertBtn = document.getElementById('insertArticleImagesBtn');
  const refreshLibraryBtn = document.getElementById('refreshArticleImageLibraryBtn');

  chooseBtn?.addEventListener('click', () => fileInput?.click());
  refreshLibraryBtn?.addEventListener('click', loadArticleImageLibrary);
  closeBtn?.addEventListener('click', () => closeImageModalForEditor());
  cancelBtn?.addEventListener('click', () => closeImageModalForEditor());

  fileInput?.addEventListener('change', (event) => {
    handleArticleImageFiles(event.target.files || []);
    event.target.value = '';
  });

  dropzone?.addEventListener('click', () => fileInput?.click());
  dropzone?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput?.click();
    }
  });

  ['dragenter', 'dragover'].forEach((eventName) => {
    dropzone?.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.add('dragover');
      const label = getArticleImageModalDropzoneText();
      if (label) label.textContent = 'Drop Images Here';
    });
  });

  ['dragleave', 'dragend', 'drop'].forEach((eventName) => {
    dropzone?.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropzone.classList.remove('dragover');
      const label = getArticleImageModalDropzoneText();
      if (label) label.textContent = 'Drag & Drop Images Here';
    });
  });

  dropzone?.addEventListener('drop', (event) => {
    event.preventDefault();
    handleArticleImageFiles(event.dataTransfer?.files || []);
  });

  insertBtn?.addEventListener('click', async () => {
    if (!articleImageModalState.length || articleImageUploadInProgress) return;

    const articleId = getCurrentArticleIdFromEditor();
    if (!articleId) {
      const feedbackEl = document.getElementById('editorFeedback');
      showFeedback(feedbackEl, 'Article ID is missing. Please open this editor from a valid article page.', 'error');
      return;
    }

    articleImageUploadInProgress = true;
    insertBtn.disabled = true;
    insertBtn.textContent = 'Uploading…';
    document.getElementById('closeArticleImageModalBtn').disabled = true;
    document.getElementById('cancelArticleImageModalBtn').disabled = true;
    document.getElementById('articleImageChooseBtn').disabled = true;
    document.getElementById('refreshArticleImageLibraryBtn').disabled = true;
    renderArticleImageModalItems();

    try {
      const savedImages = [];

      for (const item of articleImageModalState) {
        if (!item.uploaded) {
          const compressed = await compressArticleImage(item.file, item.alt || item.defaultAlt || 'Article image');
          const imageUrl = await uploadImageToStorage(compressed.blob, {
            kind: 'articles',
            fileName: compressed.fileName,
            onProgress: (percent) => {
              item.progress = percent;
              if (item.progressElement) item.progressElement.value = percent;
            },
          });
          item.uploaded = {
            fileName: compressed.fileName,
            mimeType: compressed.mimeType,
            alt: compressed.alt,
            url: imageUrl,
            width: compressed.width,
            height: compressed.height,
          };
        }
        if (!item.assetSaved) {
          await addDoc(collection(db, 'imageAssets'), {
            articleId,
            ...item.uploaded,
            createdAt: serverTimestamp(),
                sourceUrl: '',
                rightsHolder: '',
                licenseType: '',
                permissionEvidence: '',
                commercialUseStatus: 'UNVERIFIED',
                attributionText: '',
                rightsReviewStatus: 'FLAGGED_FOR_REVIEW',
          });
          item.assetSaved = true;
        }

        savedImages.push({
          src: item.uploaded.url,
          alt: item.uploaded.alt,
          caption: item.caption || '',
          width: item.uploaded.width,
          height: item.uploaded.height,
        });
      }

      if (savedImages.length) {
        restoreSavedSelectionAndInsert(savedImages);
      }

      articleImageUploadInProgress = false;
      insertBtn.disabled = false;
      closeImageModalForEditor();
      loadArticleImageLibrary();
      const feedbackEl = document.getElementById('editorFeedback');
      showFeedback(feedbackEl, 'Images inserted successfully.', 'success');
    } catch (error) {
      const feedbackEl = document.getElementById('editorFeedback');
      showFeedback(feedbackEl, error?.message || 'Image upload failed. Please try again.', 'error');
    } finally {
      articleImageUploadInProgress = false;
      insertBtn.disabled = articleImageModalState.length === 0;
      insertBtn.textContent = 'Insert Images';
      document.getElementById('closeArticleImageModalBtn').disabled = false;
      document.getElementById('cancelArticleImageModalBtn').disabled = false;
      document.getElementById('articleImageChooseBtn').disabled = false;
      document.getElementById('refreshArticleImageLibraryBtn').disabled = false;
    }
  });

  modal.addEventListener('click', (event) => {
    if (event.target === modal) {
      closeImageModalForEditor();
    }
  });

  renderArticleImageModalItems();
}

function loadArticleImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image could not be read.'));
    };
    img.src = url;
  });
}

function articleImageCanvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

async function compressArticleImage(file, altText) {
  if (!file || !file.type || !file.type.startsWith('image/')) {
    throw new Error('Unsupported file type. Please choose JPG, JPEG, PNG, WEBP, or GIF.');
  }

  const sourceImage = await loadArticleImageElement(file);
  const imageWidth = sourceImage.naturalWidth || sourceImage.width;
  const imageHeight = sourceImage.naturalHeight || sourceImage.height;
  const scale = Math.min(1, 1600 / Math.max(imageWidth, 1), 1200 / Math.max(imageHeight, 1));
  const targetWidth = Math.max(1, Math.round(imageWidth * scale));
  const targetHeight = Math.max(1, Math.round(imageHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Your browser could not process this image.');
  }

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(sourceImage, 0, 0, targetWidth, targetHeight);

  const mimeType = 'image/webp';
  let bestCandidate = null;

  for (let quality = 0.85; quality >= 0.45; quality -= 0.05) {
    const blob = await articleImageCanvasToBlob(canvas, mimeType, quality);
    if (!blob) continue;

    if (blob.size <= MAX_COMPRESSED_IMAGE_BYTES) {
      return {
        fileName: `${(file.name || 'article-image').replace(/\.[^.]+$/, '')}.webp`,
        mimeType,
        alt: altText || 'Article image',
        blob,
        width: targetWidth,
        height: targetHeight,
      };
    }

    if (!bestCandidate || blob.size < bestCandidate.size) {
      bestCandidate = { blob, size: blob.size };
    }
  }

  if (bestCandidate && bestCandidate.size > MAX_COMPRESSED_IMAGE_BYTES) {
    throw new Error('Image is too large. Please choose a smaller image.');
  }

  throw new Error('Compression failed. Please try a different image.');
}

/**
 * Direct URL + Drag-and-drop upload support for cover images.
 * Uploaded cover images are compressed in-browser before being sent to Firebase Storage.
 */
function setupCoverImageUrl() {
  const urlInput = document.getElementById('coverUrlInput');
  const previewImg = document.getElementById('coverPreview');
  const placeholder = document.getElementById('coverPlaceholder');
  const fileInput = document.getElementById('coverFileInput');
  const uploadBox = document.getElementById('coverUploadBox');
  const clearBtn = document.getElementById('clearCoverBtn');
  const replaceBtn = document.getElementById('replaceCoverBtn');
  const coverSelectedMeta = document.getElementById('coverSelectedMeta');
  const coverFileName = document.getElementById('coverFileName');
  const coverFileMeta = document.getElementById('coverFileMeta');
  const modeButtons = document.querySelectorAll('.cover-mode-toggle');
  const urlPanel = document.getElementById('coverUrlPanel');
  const uploadPanel = document.getElementById('coverUploadPanel');

  function setPreviewMeta({ name, size, width, height, imageSource }) {
    if (coverSelectedMeta) {
      coverSelectedMeta.style.display = name ? 'block' : 'none';
    }
    if (coverFileName) {
      coverFileName.textContent = name || 'cover-image.webp';
    }
    if (coverFileMeta) {
      const sizeLabel = size ? formatBytes(size) : '0 KB';
      const dims = width && height ? ` • ${width} × ${height}` : '';
      coverFileMeta.textContent = `${sizeLabel}${dims}`;
      if (imageSource === 'url') {
        coverFileMeta.textContent = imageSource === 'url' ? 'Direct URL image' : coverFileMeta.textContent;
      }
    }
  }

  function resetPreviewState(messageText = 'No cover image selected. Choose an upload or enter a direct URL.', state = 'empty') {
    coverUrlPreviewState = state;
    coverUrlPreviewValue = '';
    if (currentUploadedCoverData?.previewUrl) {
      URL.revokeObjectURL(currentUploadedCoverData.previewUrl);
    }
    currentUploadedCoverData = null;
    uploadedCoverUrl = '';
    if (previewImg) {
      previewImg.src = '';
      previewImg.style.display = 'none';
    }
    if (placeholder) {
      placeholder.style.display = 'block';
      placeholder.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin: 0 auto 6px auto; opacity: 0.6; display: block;"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
        <span>${messageText}</span>
      `;
    }
    if (coverSelectedMeta) {
      coverSelectedMeta.style.display = 'none';
    }
  }

  function updateUrlPreview(url) {
    const trimmed = (url || '').trim();
    uploadedCoverUrl = trimmed;
    coverUrlWasUploaded = false;
    userRequestedCoverRemoval = false;

    if (!trimmed) {
      resetPreviewState();
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(trimmed);
    } catch {
      resetPreviewState('Enter a complete image URL starting with https://.', 'invalid');
      return;
    }

    const isUnchangedLegacyHttpUrl = existingCoverData?.coverImage === trimmed && parsedUrl.protocol === 'http:';
    if ((!/^https:\/\//i.test(trimmed) && !(isUnchangedLegacyHttpUrl && /^http:\/\//i.test(trimmed))) ||
        (parsedUrl.protocol !== 'https:' && !isUnchangedLegacyHttpUrl) ||
        parsedUrl.username || parsedUrl.password) {
      resetPreviewState('The image URL must be a safe HTTPS address.', 'invalid');
      return;
    }

    currentUploadedCoverData = null;
    coverUrlPreviewState = 'loading';
    coverUrlPreviewValue = trimmed;
    if (previewImg) {
      previewImg.onload = () => {
        if (urlInput?.value.trim() !== trimmed) return;
        coverUrlPreviewState = 'loaded';
        if (placeholder) placeholder.style.display = 'none';
        setPreviewMeta({ name: 'Direct URL image', size: 0, width: previewImg.naturalWidth || 0, height: previewImg.naturalHeight || 0, imageSource: 'url' });
      };
      previewImg.onerror = () => {
        if (urlInput?.value.trim() !== trimmed) return;
        resetPreviewState('This image could not be loaded. Use the direct image address, not a page or search-result URL.', 'error');
      };
      previewImg.src = trimmed;
      previewImg.style.display = 'block';
      if (previewImg.complete && previewImg.naturalWidth > 0) {
        coverUrlPreviewState = 'loaded';
        if (placeholder) placeholder.style.display = 'none';
        setPreviewMeta({ name: 'Direct URL image', size: 0, width: previewImg.naturalWidth, height: previewImg.naturalHeight, imageSource: 'url' });
      }
    }
    if (placeholder) placeholder.style.display = 'none';
    if (coverSelectedMeta) {
      coverSelectedMeta.style.display = 'block';
    }
    setPreviewMeta({ name: 'Direct URL image', size: 0, width: 0, height: 0, imageSource: 'url' });
  }

  function syncMode(mode) {
    currentCoverMode = mode;
    const isUploadMode = mode === 'upload';
    if (urlPanel) urlPanel.style.display = isUploadMode ? 'none' : 'block';
    if (uploadPanel) uploadPanel.style.display = isUploadMode ? 'block' : 'none';
    modeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.coverMode === mode);
    });
  }

  new ImageUploadField(urlInput, {
    kind: 'covers',
    maxBytes: 15 * 1024 * 1024,
    fileInput,
    dropzone: uploadBox,
    previewElement: previewImg,
    containerParent: uploadPanel,
    showActions: false,
    prepareFile: async file => {
      const validation = validateCoverFile(file);
      if (!validation.valid) throw new Error(validation.message);
      const compressed = await compressCoverImage(file);
      return { blob: compressed.blob, fileName: compressed.name };
    },
    onUploaded: () => {
      currentUploadedCoverData = null;
      userRequestedCoverRemoval = false;
      coverUrlWasUploaded = true;
      currentCoverMode = 'url';
      syncMode('url');
    },
    onCleared: () => {
      currentUploadedCoverData = null;
      uploadedCoverUrl = '';
      coverUrlWasUploaded = false;
      userRequestedCoverRemoval = true;
      resetPreviewState();
    },
  });

  replaceBtn?.addEventListener('click', () => fileInput?.click());
  clearBtn?.addEventListener('click', () => {
    currentUploadedCoverData = null;
    uploadedCoverUrl = '';
    coverUrlWasUploaded = false;
    userRequestedCoverRemoval = true;
    if (urlInput) urlInput.value = '';
    if (fileInput) fileInput.value = '';
    resetPreviewState();
  });

  if (urlInput) {
    urlInput.addEventListener('input', (e) => {
      updateUrlPreview(e.target.value);
    });
    urlInput.addEventListener('change', (e) => {
      updateUrlPreview(e.target.value);
    });
  }

  modeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const mode = button.dataset.coverMode || 'upload';
      syncMode(mode);
      if (mode === 'url') {
        if (fileInput) fileInput.value = '';
        if (currentUploadedCoverData?.previewUrl) {
          URL.revokeObjectURL(currentUploadedCoverData.previewUrl);
        }
        currentUploadedCoverData = null;
        uploadedCoverUrl = (urlInput && urlInput.value.trim()) || '';
      } else {
        if (currentUploadedCoverData?.previewUrl) {
          URL.revokeObjectURL(currentUploadedCoverData.previewUrl);
        }
        currentUploadedCoverData = null;
        uploadedCoverUrl = '';
      }
      userRequestedCoverRemoval = false;
    });
  });

  syncMode(currentCoverMode);
  resetPreviewState();
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  const units = ['B', 'KB', 'MB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function getWebpFilename(originalName) {
  const base = (originalName || 'cover-image').replace(/\.[^.]+$/, '');
  return `${base}.webp`;
}

function validateCoverFile(file) {
  if (!file) {
    return { valid: false, message: 'No file selected.' };
  }

  const mimeType = file.type || '';
  const lowerName = (file.name || '').toLowerCase();
  const allowedExt = /\.(png|jpg|jpeg|webp)$/i;

  if (!ACCEPTED_IMAGE_TYPES.includes(mimeType) && !allowedExt.test(lowerName)) {
    return { valid: false, message: 'Unsupported file type. Please upload a PNG, JPG, JPEG, or WEBP image.' };
  }

  if (file.size > 15 * 1024 * 1024) {
    return { valid: false, message: 'Image is too large. Please choose a file smaller than 15 MB.' };
  }

  return { valid: true };
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image is corrupted or unreadable.'));
    };
    img.src = url;
  });
}

async function compressCoverImage(file) {
  const validation = validateCoverFile(file);
  if (!validation.valid) {
    throw new Error(validation.message);
  }

  const sourceImage = await loadImageElement(file);
  const sourceWidth = sourceImage.naturalWidth || sourceImage.width;
  const sourceHeight = sourceImage.naturalHeight || sourceImage.height;
  const scale = Math.min(1, COVER_MAX_DIMENSION / Math.max(sourceWidth, sourceHeight));
  const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
  const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Your browser could not process the image.');
  }
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(sourceImage, 0, 0, targetWidth, targetHeight);

  let quality = 0.82;
  let bestCandidate = null;

  while (quality >= 0.38) {
    const blob = await canvasToBlob(canvas, 'image/webp', quality);
    if (!blob) {
      throw new Error('Compression failed. Please try a different image.');
    }

    const candidate = {
      type: 'image/webp',
      name: getWebpFilename(file.name),
      blob,
      size: blob.size,
      width: targetWidth,
      height: targetHeight,
    };

    if (blob.size <= MAX_COMPRESSED_IMAGE_BYTES) {
      return candidate;
    }

    bestCandidate = candidate;
    quality -= 0.08;
  }

  if (!bestCandidate) {
    throw new Error('Compression failed. Please try a smaller image.');
  }

  if (bestCandidate.size > MAX_COMPRESSED_IMAGE_BYTES) {
    throw new Error('Image is too large. Please choose a smaller image.');
  }

  return bestCandidate;
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

function estimatePayloadSize(payload) {
  return new Blob([JSON.stringify(payload)]).size;
}

async function migrateEmbeddedArticleImages(content, articleId) {
  const container = document.createElement('div');
  container.innerHTML = content;
  const images = Array.from(container.querySelectorAll('img'))
    .filter(image => /^data:image\//i.test(image.getAttribute('src') || ''));

  for (const [index, image] of images.entries()) {
    const dataUrl = image.getAttribute('src') || '';
    if (!/^data:image\/(?:webp|jpeg|png);base64,/i.test(dataUrl)) {
      throw new Error('An embedded image uses an unsupported format. Replace it with a WebP, JPEG, or PNG image.');
    }

    const blob = await fetch(dataUrl).then(response => response.blob());
    if (!blob.size || blob.size > MAX_COMPRESSED_IMAGE_BYTES ||
        !['image/webp', 'image/jpeg', 'image/png'].includes(blob.type)) {
      throw new Error('An embedded image is invalid or exceeds the 3 MB upload limit.');
    }
    const bitmap = await createImageBitmap(blob);
    if (bitmap.width > 10000 || bitmap.height > 10000) {
      bitmap.close();
      throw new Error('An embedded image has unsupported dimensions. Replace it with a smaller image.');
    }
    const dimensions = {
      width: Number(image.getAttribute('width')) || bitmap.width,
      height: Number(image.getAttribute('height')) || bitmap.height,
    };
    bitmap.close();
    const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1];
    const fileName = `embedded-image-${Date.now()}-${index}.${extension}`;
    const alt = (image.getAttribute('alt') || 'Article image').slice(0, 500);
    const url = await uploadImageToStorage(blob, {
      kind: 'articles',
      fileName,
      onProgress: percent => {
        const submitButton = document.getElementById('publishSubmitBtn');
        if (submitButton) submitButton.textContent = `Uploading embedded image… ${percent}%`;
      },
    });
    const metadata = {
      fileName,
      mimeType: blob.type,
      alt,
      url,
      createdAt: serverTimestamp(),
      ...(articleId ? { articleId } : {}),
      ...dimensions,
      sourceUrl: '',
      rightsHolder: '',
      licenseType: '',
      permissionEvidence: '',
      commercialUseStatus: 'UNVERIFIED',
      attributionText: '',
      rightsReviewStatus: 'FLAGGED_FOR_REVIEW',
    };
    await addDoc(collection(db, 'imageAssets'), metadata);
    image.setAttribute('src', url);
    image.setAttribute('alt', alt);
    image.setAttribute('width', String(dimensions.width));
    image.setAttribute('height', String(dimensions.height));
    image.setAttribute('loading', 'lazy');
    image.setAttribute('decoding', 'async');
  }

  return sanitizeArticleEditorHtml(container.innerHTML);
}

function isValidCoverValue(value) {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function isValidExternalCoverUrl(value) {
  try {
    const parsed = new URL(value);
    return /^https:\/\//i.test(value) &&
      parsed.protocol === 'https:' &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password;
  } catch {
    return false;
  }
}

function buildCoverSelectionFromState() {
  if (userRequestedCoverRemoval) {
    return { mode: 'remove', coverImage: '', coverImageType: null, coverImageName: null, coverImageSize: null, coverImageWidth: null, coverImageHeight: null };
  }

  if (currentUploadedCoverData) {
    return {
      mode: 'upload',
      coverImage: '',
      blob: currentUploadedCoverData.blob,
      coverImageType: 'image/webp',
      coverImageName: currentUploadedCoverData.name,
      coverImageSize: currentUploadedCoverData.size,
      coverImageWidth: currentUploadedCoverData.width,
      coverImageHeight: currentUploadedCoverData.height,
    };
  }

  const urlValue = document.getElementById('coverUrlInput')?.value.trim() || uploadedCoverUrl || '';
  if (existingCoverData?.coverImage && urlValue === existingCoverData.coverImage) {
    return {
      mode: 'existing',
      coverImage: existingCoverData.coverImage,
      coverImageType: existingCoverData.coverImageType || null,
      coverImageName: existingCoverData.coverImageName || null,
      coverImageSize: existingCoverData.coverImageSize || null,
      coverImageWidth: existingCoverData.coverImageWidth || null,
      coverImageHeight: existingCoverData.coverImageHeight || null,
    };
  }

  if (urlValue) {
    return {
      mode: 'url',
      coverImage: urlValue,
      coverImageType: 'image/url',
      coverImageName: null,
      coverImageSize: null,
      coverImageWidth: null,
      coverImageHeight: null,
    };
  }

  if (existingCoverData && existingCoverData.coverImage) {
    return {
      mode: 'existing',
      coverImage: existingCoverData.coverImage,
      coverImageType: existingCoverData.coverImageType || 'image/url',
      coverImageName: existingCoverData.coverImageName || null,
      coverImageSize: existingCoverData.coverImageSize || null,
      coverImageWidth: existingCoverData.coverImageWidth || null,
      coverImageHeight: existingCoverData.coverImageHeight || null,
    };
  }

  return { mode: 'none', coverImage: '', coverImageType: null, coverImageName: null, coverImageSize: null, coverImageWidth: null, coverImageHeight: null };
}

async function loadArticleRevisions(postId) {
  const list = document.getElementById('articleRevisionList');
  const status = document.getElementById('articleRevisionStatus');
  if (!list || !postId || !db) return;
  try {
    const snapshot = await getDocs(query(
      collection(db, 'posts', postId, 'revisions'),
      orderBy('createdAt', 'desc'),
      limit(50)
    ));
    if (snapshot.empty) {
      status && (status.textContent = 'No revisions recorded yet.');
      list.replaceChildren();
      return;
    }
    status && (status.textContent = `${snapshot.docs.length} revision${snapshot.docs.length === 1 ? '' : 's'} recorded.`);
    list.replaceChildren(...snapshot.docs.map(document => {
      const revision = document.data();
      const previous = revision.previous || {};
      const item = document.createElement('article');
      item.className = 'news-automation-card';
      const timestamp = revision.createdAt?.toDate?.()
        ? revision.createdAt.toDate().toLocaleString()
        : 'Unknown time';
      item.innerHTML = `<div class="news-automation-card-content"><strong>${escapeHtml(previous.title || 'Untitled revision')}</strong><p>${escapeHtml(revision.action || 'edit')} · ${escapeHtml(timestamp)}</p><button type="button" class="action-btn-sm" data-revision-id="${escapeHtml(document.id)}">Restore</button></div>`;
      item.querySelector('[data-revision-id]').addEventListener('click', async () => {
        if (!window.confirm('Restore this revision? It will replace the current saved article fields.')) return;
        await updateDoc(doc(db, 'posts', postId), {
          title: previous.title || '',
          slug: previous.slug || '',
          excerpt: previous.excerpt || '',
          content: previous.content || '',
          category: previous.category || '',
          categories: Array.isArray(previous.categories) ? previous.categories : [],
          tags: Array.isArray(previous.tags) ? previous.tags : [],
          coverImage: previous.coverImage || null,
          status: 'draft',
          scheduledAt: null,
          seo: previous.seo || {},
          articleSchema: previous.articleSchema || {},
          updatedAt: serverTimestamp(),
          restoredFromRevisionId: document.id,
        });
        window.location.reload();
      });
      return item;
    }));
  } catch (error) {
    if (status) status.textContent = `Revision history could not be loaded: ${error.message}`;
  }
}

async function loadPostForEditing(postId, { duplicate = false } = {}) {
  if (!db) return;
  try {
    const snap = await getDoc(doc(db, 'posts', postId));
    if (!snap.exists()) {
      alert("Article not found.");
      window.location.href = 'admin.html';
      return;
    }

    const post = snap.data();
    originalPostData = duplicate ? {} : post;
    originalRevisionSnapshot = duplicate ? null : {
      title: post.title || '',
      slug: post.slug || '',
      excerpt: post.excerpt || '',
      content: post.content || '',
      category: post.category || '',
      categories: getArticleCategories(post),
      tags: Array.isArray(post.tags) ? post.tags : [],
      coverImage: post.coverImage || '',
      status: post.status || 'draft',
      scheduledAt: post.scheduledAt || null,
      seo: post.seo || {},
      articleSchema: post.articleSchema || {},
      authorName: post.authorName || '',
      authorId: post.authorId || '',
      authorSlug: post.authorSlug || '',
    };
    originalPostSlug = duplicate ? '' : typeof post.slug === 'string' ? post.slug : '';
    originalPostStatus = duplicate ? 'draft' : post.status || 'draft';
    originalPostCategories = getArticleCategories(post);
    originalPublishedAt = duplicate ? null : post.publishedAt || null;
    originalCreatedAt = post.createdAt || null;
    existingCoverData = {
      coverImage: post.coverImage || '',
      coverImageType: post.coverImageType || null,
      coverImageName: post.coverImageName || null,
      coverImageSize: post.coverImageSize || null,
      coverImageWidth: post.coverImageWidth || null,
      coverImageHeight: post.coverImageHeight || null,
    };

    document.getElementById('postTitle').value = duplicate ? `${post.title || 'Untitled article'} (Copy)` : post.title || '';
    document.getElementById('postSlug').value = duplicate
      ? normalizeArticleSlug(`${post.slug || post.title || 'article'}-copy`)
      : post.slug || '';
    document.getElementById('postExcerpt').value = post.excerpt || '';
    selectedInternalLinks = normalizeInternalLinks(post.internalLinks);
    renderSelectedInternalLinks();
    const savedSchema = post.articleSchema && typeof post.articleSchema === 'object'
      ? post.articleSchema
      : {};
    document.getElementById('schemaType').value = ARTICLE_SCHEMA_TYPES.includes(savedSchema.schemaType)
      ? savedSchema.schemaType
      : 'BlogPosting';
    document.getElementById('schemaHeadline').value = savedSchema.headline || post.title || '';
    document.getElementById('schemaDescription').value = savedSchema.description || post.seoDescription || post.excerpt || '';
    document.getElementById('schemaImageUrl').value = savedSchema.imageUrl || post.coverImage || '';
    document.getElementById('schemaAuthorName').value = savedSchema.authorName || post.authorName || '';
    document.getElementById('schemaPublisherName').value = savedSchema.publisherName || 'Animoro';
    document.getElementById('schemaPublisherLogoUrl').value = savedSchema.publisherLogoUrl || 'https://www.animoro.in/animoro-logo-circle.png';
    document.getElementById('schemaDatePublished').value = toDatetimeLocalValue(savedSchema.datePublished || post.publishedAt);
    document.getElementById('schemaDateModified').value = toDatetimeLocalValue(savedSchema.dateModified || post.updatedAt);
    document.getElementById('schemaArticleSection').value = savedSchema.articleSection ||
      getArticleCategories(post).join(', ');
    document.getElementById('schemaKeywords').value = savedSchema.keywords ||
      normalizeArticleKeywords([...(Array.isArray(post.tags) ? post.tags : []), ...getArticleCategories(post)]).join(', ');
    document.getElementById('schemaMainEntity').value = savedSchema.mainEntity || '';
    document.getElementById('schemaCanonicalUrl').value = savedSchema.canonicalUrl ||
      `https://www.animoro.in/blog/${duplicate ? normalizeArticleSlug(`${post.slug || post.title || 'article'}-copy`) : post.slug || normalizeArticleSlug(post.title || 'article')}`;
    updateArticleSchemaPreview();
    selectSavedArticleCategories(originalPostCategories);
    document.getElementById('postAnimeTitle').value = post.animeTitle || '';
    document.getElementById('postAnimeSlug').value = post.animeSlug || '';
    lastSelectedAnimeTitle = post.animeTitle || '';
    lastAutoAnimeSlug = post.animeSlug === normalizeAnimeSlug(post.animeTitle || '')
      ? post.animeSlug
      : '';
    animeSlugWasManuallyEdited = Boolean(post.animeSlug && !lastAutoAnimeSlug);
    document.getElementById('postSeoTitle').value = post.seoTitle || '';
    document.getElementById('postSeoDescription').value = post.seoDescription || '';
    const savedSeo = post.seo && typeof post.seo === 'object' ? post.seo : {};
    const legacySecondaryKeywords = Array.isArray(post.secondaryKeywords)
      ? post.secondaryKeywords
      : (Array.isArray(post.keywords) ? post.keywords : []);
    document.getElementById('postSeoTitle').value =
      savedSeo.metaTitle || post.seoTitle || '';
    document.getElementById('postSeoDescription').value =
      savedSeo.metaDescription || post.seoDescription || '';
    document.getElementById('postFocusKeyword').value =
      savedSeo.focusKeyword || post.primaryKeyword || post.focusKeyword || '';
    document.getElementById('postSecondaryKeywords').value =
      (Array.isArray(savedSeo.secondaryKeywords) && savedSeo.secondaryKeywords.length
        ? savedSeo.secondaryKeywords
        : legacySecondaryKeywords
      ).join(', ');
    document.getElementById('postCanonicalUrl').value =
      savedSeo.canonicalUrl || post.canonicalUrl || '';
    document.getElementById('postRobots').value =
      savedSeo.robots || post.robots || 'index,follow';
    document.getElementById('postOgTitle').value =
      savedSeo.ogTitle || post.ogTitle || '';
    document.getElementById('postOgDescription').value =
      savedSeo.ogDescription || post.ogDescription || '';
    document.getElementById('postOgImage').value =
      savedSeo.ogImage || post.ogImage || post.coverImage || '';
    document.getElementById('postTwitterTitle').value =
      savedSeo.twitterTitle || post.twitterTitle || '';
    document.getElementById('postTwitterDescription').value =
      savedSeo.twitterDescription || post.twitterDescription || '';
    document.getElementById('postTwitterImage').value =
      savedSeo.twitterImage || post.twitterImage || post.coverImage || '';
    document.getElementById('postSearchIntent').value =
      isValidSearchIntent(post.searchIntent) ? post.searchIntent : 'informational';
    originalAuthorName = typeof post.authorName === 'string' ? post.authorName : '';
    originalAuthorId = typeof post.authorId === 'string' ? post.authorId : '';
    originalAuthorSlug = typeof post.authorSlug === 'string' ? post.authorSlug : '';
    const authorSelect = document.getElementById('postAuthor');
    let existingAuthor = articleAuthors.find(author =>
      author.id === originalAuthorId ||
      (originalAuthorSlug && author.slug === originalAuthorSlug && author.name === originalAuthorName)
    );
    if (existingAuthor) {
      authorSelect.value = existingAuthor.id;
    } else if (originalAuthorName && !duplicate) {
      const legacyOption = new Option(`Existing attribution: ${originalAuthorName}`, 'legacy-existing');
      authorSelect.add(legacyOption);
      authorSelect.value = 'legacy-existing';
    } else {
      authorSelect.value = '';
    }
    document.getElementById('postStatus').value = duplicate ? 'draft' : post.status || 'draft';
    const scheduledField = document.getElementById('postScheduledAt');
    if (scheduledField) {
      const scheduledAt = post.scheduledAt?.toDate?.()
        ? post.scheduledAt.toDate()
        : post.scheduledAt ? new Date(post.scheduledAt) : null;
      if (scheduledAt && !Number.isNaN(scheduledAt.getTime())) {
        const pad = value => String(value).padStart(2, '0');
        scheduledField.value = `${scheduledAt.getFullYear()}-${pad(scheduledAt.getMonth() + 1)}-${pad(scheduledAt.getDate())}T${pad(scheduledAt.getHours())}:${pad(scheduledAt.getMinutes())}`;
        document.getElementById('postStatus').value = 'scheduled';
        const scheduleFields = document.getElementById('postScheduleFields');
        if (scheduleFields) scheduleFields.hidden = false;
      }
    }
    document.getElementById('postFeatured').checked = duplicate ? false : !!post.featured;
    document.getElementById('postFeaturedOrder').value = duplicate ? 1 : post.featuredOrder ?? 1;
    document.getElementById('postSeoTitle').dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('postSeoDescription').dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('postFeatured').dispatchEvent(new Event('change', { bubbles: true }));

    const editorArea = document.getElementById('richEditorArea');
    if (editorArea) editorArea.innerHTML = sanitizeArticleEditorHtml(post.content || '', { allowLegacyDataImages: true });

    if (post.coverImage) {
      uploadedCoverUrl = '';
      const urlInput = document.getElementById('coverUrlInput');
      const previewImg = document.getElementById('coverPreview');
      const placeholder = document.getElementById('coverPlaceholder');
      const coverSelectedMeta = document.getElementById('coverSelectedMeta');
      const coverFileName = document.getElementById('coverFileName');
      const coverFileMeta = document.getElementById('coverFileMeta');

      if (/^data:image\//i.test(post.coverImage)) {
        if (previewImg) {
          previewImg.src = post.coverImage;
          previewImg.style.display = 'block';
        }
        if (coverSelectedMeta) coverSelectedMeta.style.display = 'block';
        if (coverFileName) coverFileName.textContent = post.coverImageName || 'Uploaded Cover Image';
        if (coverFileMeta) {
          const dims = post.coverImageWidth && post.coverImageHeight ? ` • ${post.coverImageWidth} × ${post.coverImageHeight}` : '';
          coverFileMeta.textContent = `${post.coverImageSize ? formatBytes(post.coverImageSize) : 'Compressed WebP'}${dims}`;
        }
        if (placeholder) placeholder.style.display = 'none';
      } else {
        if (urlInput) urlInput.value = post.coverImage;
        const urlModeButton = document.querySelector('.cover-mode-toggle[data-cover-mode="url"]');
        if (urlModeButton && !urlModeButton.classList.contains('active')) urlModeButton.click();
        urlInput?.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }

    if (post.tags && Array.isArray(post.tags)) {
      postTags = normalizeArticleTags(post.tags);
      renderTagChips();
    }
    editorInitialSnapshot = getEditorSnapshot();
    await restoreEditorAutosave();
    updateArticleStructure();
    updateCurrentEditorBlock();
    updateSeoReadinessChecklist();
    if (!editorIsDirty) setEditorSaveStatus('Changes are saved when you publish.');
    if (!duplicate) await loadArticleRevisions(postId);
  } catch (err) {
    handleFirestoreError(err, 'get', `posts/${postId}`);
    alert("Could not load post details: " + err.message);
  }
}

async function handlePostSubmit(e) {
  e.preventDefault();
  if (articleSubmissionPending) return;
  articleSubmissionPending = true;
  const submitBtn = document.getElementById('publishSubmitBtn');
  const saveDraftBtn = document.getElementById('saveDraftBtn');
  const originalSubmitButtonText = submitBtn?.textContent;
  if (submitBtn) submitBtn.disabled = true;
  if (saveDraftBtn) saveDraftBtn.disabled = true;
  if (submitBtn) {
    const status = document.getElementById('postStatus')?.value;
    submitBtn.textContent = editingPostId
      ? 'Saving changes…'
      : status === 'draft' ? 'Saving draft…' : 'Publishing article…';
  }
  try {
    clearTimeout(editorAutosaveTimer);
    await editorAutosavePromise;
    await saveEditorLocally();
    await submitArticle(e);
  } catch (error) {
    console.error('Article submission failed before the database write:', {
      code: error?.code || 'unknown',
      message: error?.message || String(error),
    });
    showFeedback(
      document.getElementById('editorFeedback'),
      `Could not complete the article save${error?.code ? ` [${error.code}]` : ''}: ${error?.message || 'Unexpected error.'}`,
      'error'
    );
  } finally {
    articleSubmissionPending = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalSubmitButtonText;
    }
    if (saveDraftBtn) saveDraftBtn.disabled = false;
  }
}

async function submitArticle(e) {
  e.preventDefault();
  const autosaveKeyBeforeSave = getEditorAutosaveKey();
  const feedbackEl = document.getElementById('editorFeedback');
  const submitBtn = document.getElementById('publishSubmitBtn');

  // 1. Verify user is currently signed in via Firebase Auth
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    showFeedback(feedbackEl, "Authentication required: You must be signed in with an administrator account to publish or edit articles.", "error");
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? "Save Changes" : "Publish Article";
    return;
  }

  // 2. Verify admin status before issuing write
  const isAuthorized = await verifyAdminStatus(currentUser);
  if (!isAuthorized) {
    showFeedback(feedbackEl, `Permission denied: Your account (${currentUser.email}) is not registered as an administrator in the Firestore 'admins' collection.`, "error");
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? "Save Changes" : "Publish Article";
    return;
  }

  const title = document.getElementById('postTitle').value.trim();
  const requestedSlug = document.getElementById('postSlug').value.trim() || title;
  let excerpt = document.getElementById('postExcerpt').value.trim();
  const categories = normalizeArticleCategories(selectedArticleCategories);
  const category = categories[0] || '';
  const animeTitle = document.getElementById('postAnimeTitle').value.trim();
  const animeSlugInput = document.getElementById('postAnimeSlug').value.trim();
  const animeSlug = animeSlugInput ? normalizeAnimeSlug(animeSlugInput) : '';
  let seoTitle = document.getElementById('postSeoTitle').value.trim();
  let seoDescription = document.getElementById('postSeoDescription').value.trim();
  const searchIntent = document.getElementById('postSearchIntent')?.value || '';
  const authorSelection = document.getElementById('postAuthor').value;
  const selectedAuthor = articleAuthors.find(author => author.id === authorSelection);
  const preservingLegacyAuthor = editingPostId &&
    authorSelection === 'legacy-existing' &&
    Boolean(originalAuthorName);
  const authorName = selectedAuthor?.name || (preservingLegacyAuthor ? originalAuthorName : '');
  const status = document.getElementById('postStatus').value;
  const scheduledAtInput = document.getElementById('postScheduledAt')?.value || '';
  let scheduledAt = null;
  if (status === 'scheduled') {
    if (!scheduledAtInput) {
      showFeedback(feedbackEl, 'Choose a future scheduled publication time.', 'error');
      return;
    }
    const scheduledDate = new Date(scheduledAtInput);
    if (Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
      showFeedback(feedbackEl, 'Scheduled publication time must be in the future.', 'error');
      return;
    }
    scheduledAt = scheduledDate.toISOString();
  }
  const featured = document.getElementById('postFeatured').checked;
  const featuredOrderValue = document.getElementById('postFeaturedOrder').value;
  const featuredOrderIsValid = isValidFeaturedOrder(featuredOrderValue);
  const featuredOrder = featuredOrderIsValid ? Number(featuredOrderValue) : 1;
  const editor = getRichEditor();
  let content = sanitizeArticleEditorHtml(editor.innerHTML, { allowLegacyDataImages: true }).trim();
  editor.innerHTML = content;
  const selectedCover = buildCoverSelectionFromState();
  const coverImage = selectedCover.coverImage || '';

  const internalHrefSlugs = [...content.matchAll(/href=["']\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)["']/gi)]
    .map(match => match[1]);
  const uniqueInternalHrefSlugs = [...new Set(internalHrefSlugs)].filter(slug => slug !== normalizeArticleSlug(requestedSlug));
  const brokenInternalLinks = [];
  for (const internalSlug of uniqueInternalHrefSlugs) {
    try {
      const snapshot = await getDocs(query(
        collection(db, 'posts'),
        where('status', '==', 'published'),
        where('slug', '==', internalSlug),
        limit(1)
      ));
      if (!snapshot.docs.length) brokenInternalLinks.push(internalSlug);
    } catch (error) {
      console.warn('Could not verify an internal article link:', error);
    }
  }

  if (!title) {
    showFeedback(feedbackEl, "Please enter an article title.", "error");
    return;
  }
  if (title.length > 200) {
    showFeedback(feedbackEl, "Title must be 200 characters or less.", "error");
    return;
  }
  if (!isValidSearchIntent(searchIntent)) {
    showFeedback(feedbackEl, "Choose a supported search intent.", "error");
    return;
  }
  if (!content || content === '<br>') {
    showFeedback(feedbackEl, "Please enter article body content.", "error");
    return;
  }
  if (categoryLoadError && JSON.stringify(categories) !== JSON.stringify(originalPostCategories)) {
    showFeedback(feedbackEl, "Categories could not be loaded. Refresh the category list before choosing a category.", "error");
    return;
  }
  if (!isValidArticleCategories(
    categories,
    registeredArticleCategories.map(item => item.name),
    originalPostCategories
  )) {
    showFeedback(feedbackEl, "Choose at least one registered article category.", "error");
    return;
  }
  if (requiresExternalArticleSource({
    categories,
    status,
    originalPostStatus,
    originalPostCategories,
  }) && !hasExternalArticleSourceLink(content)) {
    showFeedback(
      feedbackEl,
      'Publishing blocked: Anime News articles must include at least one HTTPS link to an external source. Verify that the source supports the article claims.',
      'error'
    );
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? 'Save Changes' : 'Publish Article';
    return;
  }
  if (!isValidArticleSlug(normalizeArticleSlug(requestedSlug))) {
    showFeedback(feedbackEl, "Enter a valid article URL slug.", "error");
    return;
  }
  if ((!selectedAuthor && !preservingLegacyAuthor) || (authorLoadError && !preservingLegacyAuthor)) {
    showFeedback(feedbackEl, authorLoadError
      ? 'Authors could not be loaded. Refresh the editor before choosing an author.'
      : 'Select an author from Authors Management before saving this article.', "error");
    return;
  }
  if (authorName.length > 100) {
    showFeedback(feedbackEl, "Author name must be 100 characters or fewer.", "error");
    return;
  }
  if (featured && !featuredOrderIsValid) {
    showFeedback(feedbackEl, "Slider display order must be a non-negative whole number.", "error");
    return;
  }
  if (!['draft', 'published', 'scheduled'].includes(status)) {
    showFeedback(feedbackEl, "Choose Draft, Scheduled, or Published status.", "error");
    return;
  }
  if (brokenInternalLinks.length) {
    const message = `Broken internal article link${brokenInternalLinks.length === 1 ? '' : 's'} found: ${brokenInternalLinks.join(', ')}.`;
    if (status === 'published') {
      showFeedback(feedbackEl, `Publish blocked. ${message}`, 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = editingPostId ? 'Save Changes' : 'Publish Article';
      return;
    } else {
      showFeedback(feedbackEl, `Draft warning: ${message}`, 'error');
    }
  }
  if (selectedCover.mode === 'url' && !isValidExternalCoverUrl(coverImage)) {
    showFeedback(feedbackEl, "Please enter a valid HTTPS image URL.", "error");
    return;
  }
  if (selectedCover.mode === 'url' && !coverUrlWasUploaded &&
      (coverUrlPreviewValue !== coverImage || coverUrlPreviewState !== 'loaded')) {
    const message = coverUrlPreviewState === 'error'
      ? "The cover image could not be loaded. Check the URL and try another direct image address."
      : "Wait for the cover image preview to load before saving.";
    showFeedback(feedbackEl, message, "error");
    return;
  }

  // Auto-generate excerpt if not provided (clean text from HTML, max 200 chars)
  if (!excerpt) {
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = content;
    const plainText = tempDiv.textContent || tempDiv.innerText || '';
    excerpt = plainText.substring(0, 200).trim();
    if (plainText.length > 200) excerpt += '...';
  } else if (excerpt.length > 1000) {
    excerpt = excerpt.substring(0, 1000);
  }
  const seoDefaults = getArticleSeo({
    title,
    seoTitle,
    seoDescription,
    excerpt,
    content,
  });
  seoTitle = seoDefaults.title;
  seoDescription = seoDefaults.description;

  if (!isConfigured || !db) {
    showFeedback(feedbackEl, "Firebase is not configured yet with valid credentials. Please enter credentials in the Admin Setup panel first.", "error");
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Checking article URL...';

  let slug;
  try {
    const normalizedSlug = normalizeArticleSlug(requestedSlug);
    if (editingPostId && normalizedSlug === originalPostSlug && isValidArticleSlug(originalPostSlug)) {
      slug = originalPostSlug;
    } else {
      slug = await findAvailablePostSlug(normalizedSlug, editingPostId);
    }
  } catch (error) {
    handleFirestoreError(error, 'list', 'posts');
    showFeedback(feedbackEl, 'Unable to verify that this article URL is unique. Please try again.', 'error');
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? 'Save Changes' : 'Publish Article';
    return;
  }

  submitBtn.textContent = editingPostId ? "Saving changes..." : "Publishing article...";

  const migrateEmbeddedCover = selectedCover.mode === 'existing' &&
    /^data:image\//i.test(selectedCover.coverImage);
  if (selectedCover.mode === 'upload' || migrateEmbeddedCover) {
    const coverProgress = document.getElementById('coverUploadProgress');
    if (coverProgress) {
      coverProgress.hidden = false;
      coverProgress.value = 0;
    }
    try {
      const coverBlob = selectedCover.mode === 'upload'
        ? selectedCover.blob
        : await (async () => {
          if (!/^data:image\/(?:webp|jpeg|png);base64,/i.test(selectedCover.coverImage)) {
            throw new Error('This embedded cover format is not supported. Replace it with a WebP, JPEG, or PNG image before saving.');
          }
          const response = await fetch(selectedCover.coverImage);
          if (!response.ok) throw new Error('Could not read the existing embedded cover image.');
          return response.blob();
        })();
      if (migrateEmbeddedCover) {
        selectedCover.coverImageType = coverBlob.type;
        selectedCover.coverImageSize = coverBlob.size;
        selectedCover.coverImageName = selectedCover.coverImageName || `${slug}-cover.webp`;
        selectedCover.mode = 'upload';
      }
      selectedCover.coverImage = await uploadImageToStorage(coverBlob, {
        kind: 'covers',
        fileName: selectedCover.coverImageName,
        onProgress: percent => {
          if (coverProgress) coverProgress.value = percent;
          submitBtn.textContent = `Uploading cover image… ${percent}%`;
        },
      });
      if (coverProgress) {
        coverProgress.value = 100;
        coverProgress.hidden = true;
      }
    } catch (error) {
      if (coverProgress) coverProgress.hidden = true;
      showFeedback(feedbackEl, error?.message || 'Cover image upload failed. Please try again.', 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = editingPostId ? "Save Changes" : "Publish Article";
      return;
    }

    if (!isValidCoverValue(selectedCover.coverImage)) {
      showFeedback(feedbackEl, "The uploaded cover image URL is invalid. Please try again.", "error");
      submitBtn.disabled = false;
      submitBtn.textContent = editingPostId ? "Save Changes" : "Publish Article";
      return;
    }
  }

  if (/<img\b[^>]*data:image\//i.test(content)) {
    try {
      content = await migrateEmbeddedArticleImages(content, editingPostId || '');
      editor.innerHTML = content;
    } catch (error) {
      showFeedback(feedbackEl, error?.message || 'Could not migrate embedded images to Firebase Storage.', 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = editingPostId ? 'Save Changes' : 'Publish Article';
      return;
    }
  }

  const coverImageToSave = selectedCover.coverImage || '';
  const canonicalUrl = `https://www.animoro.in/blog/${encodeURIComponent(slug)}`;
  const seoSecondaryKeywords = normalizeArticleKeywords(
    document.getElementById('postSecondaryKeywords')?.value || ''
  );
  const focusKeyword = document.getElementById('postFocusKeyword')?.value.trim() || '';
  const seoCanonicalUrl = document.getElementById('postCanonicalUrl')?.value.trim() || canonicalUrl;
  const seoMetadata = getArticleSeoMetadata({
    title,
    excerpt,
    content,
    coverImage: coverImageToSave,
    seoTitle,
    seoDescription,
    primaryKeyword: focusKeyword,
    focusKeyword,
    secondaryKeywords: seoSecondaryKeywords,
    seo: {
      metaTitle: document.getElementById('postSeoTitle')?.value.trim() || '',
      metaDescription: document.getElementById('postSeoDescription')?.value.trim() || '',
      focusKeyword,
      secondaryKeywords: seoSecondaryKeywords,
      canonicalUrl: seoCanonicalUrl,
      robots: document.getElementById('postRobots')?.value || 'index,follow',
      ogTitle: document.getElementById('postOgTitle')?.value.trim() || '',
      ogDescription: document.getElementById('postOgDescription')?.value.trim() || '',
      ogImage: document.getElementById('postOgImage')?.value.trim() || coverImageToSave,
      twitterTitle: document.getElementById('postTwitterTitle')?.value.trim() || '',
      twitterDescription: document.getElementById('postTwitterDescription')?.value.trim() || '',
      twitterImage: document.getElementById('postTwitterImage')?.value.trim() || coverImageToSave,
      schemaType: document.getElementById('schemaType')?.value || 'BlogPosting',
    },
  }, canonicalUrl);
  const seoWarnings = validateArticleSeoMetadata(seoMetadata);
  if (seoMetadata.canonicalUrl !== canonicalUrl) {
    seoWarnings.push('Canonical URL must match the article route');
  }
  if (status === 'published' && seoWarnings.length) {
    showFeedback(feedbackEl, `Publish blocked by SEO validation: ${seoWarnings.join('; ')}.`, 'error');
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? 'Save Changes' : 'Publish Article';
    return;
  }
  if (status === 'draft' && seoWarnings.length) {
    showFeedback(feedbackEl, `Draft saved with SEO warnings: ${seoWarnings.join('; ')}.`, 'error');
  }
  const schemaDatePublishedInput = document.getElementById('schemaDatePublished')?.value || '';
  let schemaDatePublished = schemaDatePublishedInput
    ? new Date(schemaDatePublishedInput).toISOString()
    : '';
  if (!schemaDatePublished && editingPostId && originalPostStatus === 'published') {
    try {
      const originalDate = originalPublishedAt?.toDate ? originalPublishedAt.toDate() : new Date(originalPublishedAt || 0);
      if (originalPublishedAt && !Number.isNaN(originalDate.getTime())) {
        schemaDatePublished = originalDate.toISOString();
      }
    } catch {
      schemaDatePublished = '';
    }
  }
  if (!schemaDatePublished && status === 'published') {
    schemaDatePublished = new Date().toISOString();
  }
  const schemaConfig = normalizeArticleSchema({
    title,
    excerpt,
    content,
    coverImage: coverImageToSave,
    categories,
    tags: normalizeArticleTags(postTags),
    authorName,
    articleSchema: {
      schemaType: document.getElementById('schemaType')?.value || 'BlogPosting',
      headline: document.getElementById('schemaHeadline')?.value.trim() || title,
      description: document.getElementById('schemaDescription')?.value.trim() || seoDescription,
      imageUrl: document.getElementById('schemaImageUrl')?.value.trim() || coverImageToSave,
      authorName: document.getElementById('schemaAuthorName')?.value.trim() || authorName,
      publisherName: document.getElementById('schemaPublisherName')?.value.trim() || 'Animoro',
      publisherLogoUrl: document.getElementById('schemaPublisherLogoUrl')?.value.trim() || 'https://www.animoro.in/animoro-logo-circle.png',
      datePublished: schemaDatePublished,
      dateModified: editingPostId || status === 'published'
        ? new Date().toISOString()
        : (document.getElementById('schemaDateModified')?.value
            ? new Date(document.getElementById('schemaDateModified').value).toISOString()
            : ''),
      articleSection: document.getElementById('schemaArticleSection')?.value.trim() || categories.join(', '),
      keywords: document.getElementById('schemaKeywords')?.value.trim() || normalizeArticleKeywords(postTags).join(', '),
      mainEntity: document.getElementById('schemaMainEntity')?.value.trim() || '',
      canonicalUrl,
    },
  }, canonicalUrl);

  const schemaWarnings = validateArticleSchema(schemaConfig, canonicalUrl);
  if (schemaConfig.authorName && schemaConfig.authorName !== authorName) {
    schemaWarnings.push('Schema author name must match the displayed author');
  }
  if (status === 'published' && schemaWarnings.length) {
    showFeedback(feedbackEl, `Publish blocked by Article SEO validation: ${schemaWarnings.join('; ')}.`, 'error');
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? 'Save Changes' : 'Publish Article';
    return;
  }
  if (status === 'draft' && schemaWarnings.length) {
    showFeedback(feedbackEl, `Draft saved with schema warnings: ${schemaWarnings.join('; ')}.`, 'error');
  }

  const articlePayload = {
    title,
    slug,
    excerpt,
    content,
    category,
    categories,
    animeTitle,
    animeSlug,
    seoTitle,
    seoDescription,
    searchIntent,
    tags: normalizeArticleTags(postTags),
    authorName,
    authorId: selectedAuthor?.id || originalAuthorId || currentUser.uid,
    authorSlug: selectedAuthor?.slug || originalAuthorSlug || '',
    authorUid: currentUser.uid,
    authorEmail: currentUser.email || '',
    status: status === 'scheduled' ? 'draft' : status,
    publicationMode: status === 'scheduled' ? 'scheduled' : status,
    ...(scheduledAt ? { scheduledAt } : {}),
    featured,
    featuredOrder,
    internalLinks: normalizeInternalLinks(selectedInternalLinks),
    articleSchema: {
      ...schemaConfig,
      canonicalUrl,
    },
    updatedAt: serverTimestamp()
  };

  if (selectedCover.mode === 'upload') {
    articlePayload.coverImage = coverImageToSave;
    articlePayload.coverImageType = selectedCover.coverImageType;
    articlePayload.coverImageName = selectedCover.coverImageName;
    articlePayload.coverImageSize = selectedCover.coverImageSize;
    articlePayload.coverImageWidth = selectedCover.coverImageWidth;
    articlePayload.coverImageHeight = selectedCover.coverImageHeight;
  } else if (selectedCover.mode === 'url') {
    articlePayload.coverImage = selectedCover.coverImage;
    articlePayload.coverImageType = 'image/url';
    articlePayload.coverImageName = null;
    articlePayload.coverImageSize = null;
    articlePayload.coverImageWidth = null;
    articlePayload.coverImageHeight = null;
  } else if (selectedCover.mode === 'remove') {
    if (editingPostId) {
      articlePayload.coverImage = deleteField();
    } else {
      delete articlePayload.coverImage;
    }
    articlePayload.coverImageType = deleteField();
    articlePayload.coverImageName = deleteField();
    articlePayload.coverImageSize = deleteField();
    articlePayload.coverImageWidth = deleteField();
    articlePayload.coverImageHeight = deleteField();
  } else if (selectedCover.mode === 'existing') {
    articlePayload.coverImage = selectedCover.coverImage;
    articlePayload.coverImageType = selectedCover.coverImageType;
    articlePayload.coverImageName = selectedCover.coverImageName;
    articlePayload.coverImageSize = selectedCover.coverImageSize;
    articlePayload.coverImageWidth = selectedCover.coverImageWidth;
    articlePayload.coverImageHeight = selectedCover.coverImageHeight;
  }

  const finalDocumentPayload = {
    ...articlePayload,
    ...(editingPostId ? {} : { createdAt: serverTimestamp(), views: 0 }),
    ...(status === 'published'
      ? {
        publishedAt: editingPostId && originalPostStatus === 'published'
          ? originalPublishedAt || originalCreatedAt || serverTimestamp()
          : serverTimestamp()
      }
      : { publishedAt: null })
  };

  const estimatedSize = estimatePayloadSize({ ...finalDocumentPayload, coverImage: '' });
  if (estimatedSize > MAX_ARTICLE_DOCUMENT_BYTES) {
    showFeedback(feedbackEl, "Article content is too large to save. Please shorten the article.", "error");
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? "Save Changes" : "Publish Article";
    return;
  }

  const validationPayload = {
    ...(editingPostId ? originalPostData : {}),
    ...finalDocumentPayload,
  };
  if (selectedCover.mode === 'remove') delete validationPayload.coverImage;
  const ruleViolations = getArticlePostRuleViolations(validationPayload, {
    isCreate: !editingPostId,
  });
  if (ruleViolations.length) {
    showFeedback(
      feedbackEl,
      `Save blocked by firestore.rules validation: ${ruleViolations.join(' ')} Your editor content has been kept.`,
      'error'
    );
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? 'Save Changes' : 'Publish Article';
    return;
  }

  let writeOperation = editingPostId ? 'update' : 'create';
  let writePath = editingPostId ? `posts/${editingPostId}` : 'posts';
  try {
    editorSaveInProgress = true;
    let draftLinkWarning = '';
    let revisionWarning = '';
    if (editingPostId) {
      writeOperation = 'update';
      writePath = `posts/${editingPostId}`;
      await updateDoc(doc(db, 'posts', editingPostId), finalDocumentPayload);
      if (originalRevisionSnapshot) {
        writeOperation = 'create';
        writePath = `posts/${editingPostId}/revisions`;
        try {
          await addDoc(collection(db, 'posts', editingPostId, 'revisions'), {
            action: status === 'published' ? 'publish' : status === 'draft' ? 'draft' : 'schedule',
            editorUid: currentAdminUser?.uid || currentUser.uid,
            editorEmail: currentAdminUser?.email || currentUser.email || '',
            previous: originalRevisionSnapshot,
            createdAt: serverTimestamp(),
          });
        } catch (revisionError) {
          console.error('Article saved, but its revision could not be recorded:', {
            code: revisionError?.code || 'unknown',
            message: revisionError?.message || String(revisionError),
            path: writePath,
          });
          handleFirestoreError(revisionError, 'create', writePath);
          revisionWarning = ` Article saved, but revision history could not be recorded: ${revisionError?.message || 'permission denied'}`;
        }
        writeOperation = 'update';
        writePath = `posts/${editingPostId}`;
      }
      showFeedback(
        feedbackEl,
        `Changes saved successfully.${revisionWarning}`,
        revisionWarning ? 'error' : 'success'
      );
    } else {
      writeOperation = 'create';
      writePath = 'posts';
      const newDoc = await addDoc(collection(db, 'posts'), finalDocumentPayload);
      editingPostId = newDoc.id;
      const copilotDraftKey = sessionStorage.getItem('animoro-seo-copilot-draft-key');
      if (copilotDraftKey) {
        try {
          await linkDraftRecommendations(copilotDraftKey, newDoc.id);
          sessionStorage.removeItem('animoro-seo-copilot-draft-key');
        } catch (linkError) {
          console.error('SEO Copilot draft recommendations could not be linked to the saved article:', linkError);
          draftLinkWarning = ' The article is saved, but its SEO Copilot history could not be linked; retry from the editor if needed.';
        }
      }
      showFeedback(
        feedbackEl,
        `${status === 'published' ? "Article published successfully!" : "Draft saved successfully!"}${draftLinkWarning}`,
        draftLinkWarning ? 'error' : 'success'
      );
    }

    editorSaveInProgress = false;
    editorIsDirty = false;
    editorInitialSnapshot = getEditorSnapshot();
    try {
      await removeArticleEditorDraft(autosaveKeyBeforeSave);
      if (editingPostId) await removeArticleEditorDraft(getEditorAutosaveKey());
      setEditorSaveStatus('Saved to Firestore.', 'saved');
    } catch (error) {
      console.warn('The local recovery copy could not be cleared after saving:', error);
      setEditorSaveStatus('Saved to Firestore; local recovery copy could not be cleared.', 'error');
    }
    setTimeout(() => {
      window.location.href = 'admin.html#posts';
    }, revisionWarning ? 3500 : 1200);

  } catch (error) {
    editorSaveInProgress = false;
    console.error('Article database write failed:', {
      code: error?.code || 'unknown',
      message: error?.message || String(error),
      operation: writeOperation,
      path: writePath,
    });
    handleFirestoreError(error, writeOperation, writePath);
    const isPerm = error?.message?.toLowerCase().includes('permission') || error?.code === 'permission-denied';
    if (isPerm) {
      const errorCode = error?.code ? ` [${error.code}]` : '';
      let authDiagnostic = '';
      if (currentUser?.uid) {
        let tokenEmailVerified = 'unknown';
        try {
          tokenEmailVerified = String((await currentUser.getIdTokenResult()).claims.email_verified === true);
        } catch (diagnosticError) {
          tokenEmailVerified = `unavailable (${diagnosticError?.code || 'unknown'})`;
        }
        let adminDocumentStatus = 'unavailable';
        try {
          const adminSnapshot = await getDocFromServer(doc(db, 'admins', currentUser.uid));
          adminDocumentStatus = adminSnapshot.exists()
            ? `exists, role=${String(adminSnapshot.data()?.role || 'unset')}`
            : 'missing';
        } catch (diagnosticError) {
          adminDocumentStatus = `unavailable (${diagnosticError?.code || 'unknown'})`;
        }
        authDiagnostic = ` Auth: uid=${currentUser.uid}; email=${currentUser.email || 'none'}; token email_verified=${tokenEmailVerified}; admins/{uid}=${adminDocumentStatus}.`;
      }
      showFeedback(
        feedbackEl,
        `Firestore denied ${writeOperation} at ${writePath}${errorCode}: ${error.message || 'Check the signed-in admin account and the deployed Firestore rules.'}${authDiagnostic} Your editor content has been kept.`,
        'error'
      );
    } else {
      const errorCode = error?.code ? ` [${error.code}]` : '';
      showFeedback(feedbackEl, `Publishing failed${errorCode}: ${error.message}`, "error");
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = editingPostId ? "Save Changes" : "Publish Article";
  }
}

async function findAvailablePostSlug(baseSlug, currentPostId) {
  const base = normalizeArticleSlug(baseSlug);

  for (let suffix = 1; suffix < 10000; suffix += 1) {
    const suffixText = suffix === 1 ? '' : `-${suffix}`;
    const candidate = suffix === 1
      ? base
      : `${base.slice(0, 200 - suffixText.length).replace(/-+$/g, '')}${suffixText}`;
    const slugQuery = query(
      collection(db, 'posts'),
      where('slug', '==', candidate),
      limit(2)
    );
    const matches = await getDocs(slugQuery);
    if (!matches.docs.some(post => post.id !== currentPostId)) {
      return candidate;
    }
  }

  throw new Error('No available article slug could be generated.');
}

function showFeedback(el, msg, type) {
  if (!el) return;
  el.className = `form-feedback ${type}`;
  el.textContent = msg;
  el.style.display = 'block';
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

initAdminEditor();
