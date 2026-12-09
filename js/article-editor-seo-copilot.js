import {
  analyzeArticle,
  decideRecommendation,
  generateArticleSection,
  getEditorArticlePayload,
  getSeoCopilotJson,
  regenerateSectionParagraph,
  renderAnalysisSummary,
  renderContentQuality,
  renderRecommendationList,
  createInternalLinkList,
} from './seo-copilot-client.js';

let analysisTimer = 0;
let activeRequest = null;
let lastAnalyzedSnapshot = '';
let currentAnalysis = null;
let initialized = false;
const notifiedRecommendationIds = new Set();
const sectionDrafts = new Map();
let activeSectionRecommendationId = '';
let editorSectionInserter = null;

function setStatus(message, isError = false) {
  const status = document.getElementById('seoCopilotStatus');
  if (!status) return;
  status.textContent = message;
  status.classList.toggle('is-error', isError);
}

function appendTextList(container, items, emptyMessage) {
  if (!container) return;
  container.replaceChildren();
  if (!items?.length) {
    const empty = document.createElement('p');
    empty.className = 'seo-copilot-empty';
    empty.textContent = emptyMessage;
    container.appendChild(empty);
    return;
  }
  const list = document.createElement('ul');
  items.forEach(item => {
    const row = document.createElement('li');
    if (typeof item === 'string') {
      row.textContent = item;
    } else {
      row.textContent = `${item.level}: ${item.text} — ${item.reason}`;
    }
    list.appendChild(row);
  });
  container.appendChild(list);
}

function renderSearchConsole(searchConsole) {
  const status = document.getElementById('seoCopilotSearchConsole');
  const list = document.getElementById('seoCopilotSearchConsoleRows');
  if (!status || !list) return;
  list.replaceChildren();
  if (searchConsole?.status !== 'connected') {
    status.textContent = searchConsole?.message ||
      'Search Console is not connected. No impressions, clicks, CTR, or average position were inferred.';
    return;
  }
  status.textContent = `Real Google Search Console query data · ${searchConsole.dateRange?.startDate || ''} to ${searchConsole.dateRange?.endDate || ''}.`;
  if (!searchConsole.rows?.length) {
    list.textContent = 'No query rows returned for this page and date range.';
    return;
  }
  const table = document.createElement('table');
  table.className = 'seo-copilot-search-table';
  const head = document.createElement('tr');
  ['Query', 'Clicks', 'Impressions', 'CTR', 'Avg. position'].forEach(label => {
    const cell = document.createElement('th');
    cell.textContent = label;
    head.appendChild(cell);
  });
  const thead = document.createElement('thead');
  thead.appendChild(head);
  const tbody = document.createElement('tbody');
  searchConsole.rows.slice(0, 20).forEach(row => {
    const tr = document.createElement('tr');
    [
      row.query,
      Number(row.clicks).toLocaleString(),
      Number(row.impressions).toLocaleString(),
      `${(Number(row.ctr) * 100).toFixed(1)}%`,
      Number(row.averagePosition).toFixed(1),
    ].forEach(value => {
      const cell = document.createElement('td');
      cell.textContent = value;
      tr.appendChild(cell);
    });
    tbody.appendChild(tr);
  });
  table.append(thead, tbody);
  list.appendChild(table);
}

function renderAnalysis(result) {
  currentAnalysis = result;
  const analysis = result.analysis || {};
  renderAnalysisSummary(document.getElementById('seoCopilotSummary'), analysis);
  renderContentQuality(document.getElementById('seoCopilotQuality'), analysis.contentQuality);
  appendTextList(
    document.getElementById('seoCopilotHeadings'),
    analysis.headingSuggestions,
    'No heading suggestions returned.'
  );
  appendTextList(
    document.getElementById('seoCopilotFaqs'),
    (analysis.faqRecommendations || []).map(item => `${item.question} — ${item.reason}`),
    'No FAQ opportunities returned.'
  );
  createInternalLinkList(
    document.getElementById('seoCopilotInternalLinks'),
    analysis.internalLinkOpportunities
  );
  renderSearchConsole(analysis.searchConsole);
  const recommendationList = document.getElementById('seoCopilotRecommendations');
  renderRecommendationList(recommendationList, analysis.recommendations, {
    allowInsert: true,
    sectionDrafts,
  });

  const notice = document.getElementById('seoCopilotOpportunityNotice');
  const newOpportunity = (analysis.recommendations || []).find(item =>
    item.status === 'pending' && !notifiedRecommendationIds.has(item.id)
  );
  (analysis.recommendations || []).forEach(item => notifiedRecommendationIds.add(item.id));
  if (notice) {
    if (newOpportunity) {
      notice.hidden = false;
      notice.textContent = `Sir, I found a new keyword opportunity: ${newOpportunity.keyword}. Review its recommendation below.`;
    } else {
      notice.hidden = true;
      notice.textContent = '';
    }
  }

  const provenance = document.getElementById('seoCopilotProvenance');
  if (provenance) {
    const cost = result.usage?.costUsd === null || result.usage?.costUsd === undefined
      ? 'Cost unavailable (configure optional token rates)'
      : `Estimated API cost $${Number(result.usage.costUsd).toFixed(6)}`;
    provenance.textContent = `${result.cached ? 'Cached analysis' : 'New analysis'} · ${result.model || 'Groq model'} · ${Number(result.usage?.totalTokens || 0).toLocaleString()} tokens · ${cost}`;
  }
  setStatus(result.cached ? 'Analysis loaded from cache.' : 'Analysis complete.', false);
}

async function runAnalysis(force = false) {
  const payload = getEditorArticlePayload();
  const plainText = document.getElementById('richEditorArea')?.innerText || '';
  if (!payload.title.trim() || plainText.trim().length < 200) {
    setStatus('Add a title and at least 200 characters of article content to start analysis.');
    return;
  }
  const snapshot = JSON.stringify(payload);
  if (!force && snapshot === lastAnalyzedSnapshot) return;
  lastAnalyzedSnapshot = snapshot;
  if (activeRequest) activeRequest.abort();
  const controller = new AbortController();
  activeRequest = controller;
  setStatus('Analyzing article with Groq…');
  const button = document.getElementById('seoCopilotRun');
  if (button) button.disabled = true;
  try {
    const result = await analyzeArticle(payload, { force, signal: controller.signal });
    if (activeRequest !== controller) return;
    renderAnalysis(result);
  } catch (error) {
    if (error.name === 'AbortError') return;
    setStatus(error.message || 'Analysis failed. Retry or continue editing.', true);
  } finally {
    if (activeRequest === controller) {
      activeRequest = null;
      if (button) button.disabled = false;
    }
  }
}

function scheduleAnalysis(force = false) {
  window.clearTimeout(analysisTimer);
  if (activeRequest) {
    activeRequest.abort();
    activeRequest = null;
    const runButton = document.getElementById('seoCopilotRun');
    if (runButton) runButton.disabled = false;
  }
  const payload = getEditorArticlePayload();
  if (JSON.stringify(payload) === lastAnalyzedSnapshot && !force) return;
  setStatus('Article changed; analysis will refresh shortly.');
  analysisTimer = window.setTimeout(() => void runAnalysis(force), force ? 0 : 1400);
}

function getSectionRecommendation(recommendationId) {
  return currentAnalysis?.analysis?.recommendations?.find(item => item.id === recommendationId) ||
    currentAnalysis?.recommendations?.find(item => item.id === recommendationId) ||
    null;
}

function getSectionRequestContext(recommendation) {
  const article = getEditorArticlePayload();
  const recommendations = currentAnalysis?.analysis?.recommendations || currentAnalysis?.recommendations || [];
  return {
    title: article.title,
    content: article.content,
    category: article.category,
    searchIntent: article.searchIntent,
    primaryKeyword: currentAnalysis?.analysis?.primaryTopic || '',
    secondaryKeywords: recommendations
      .map(item => item.keyword)
      .filter(keyword => keyword && keyword !== recommendation.keyword)
      .slice(0, 8),
    topic: recommendation.keyword,
    reason: recommendation.reason,
    suggestedHeading: recommendation.suggestedHeading,
    opportunitySearchIntent: recommendation.searchIntent,
  };
}

function getEditedSectionDraft() {
  const draft = sectionDrafts.get(activeSectionRecommendationId);
  const fields = document.getElementById('seoCopilotSectionFields');
  if (!draft || !fields) return draft;
  const heading = fields.querySelector('[data-section-heading]');
  const blocks = Array.from(fields.querySelectorAll('[data-section-block]')).map(row => ({
    type: row.dataset.blockType,
    text: row.querySelector('textarea')?.value.trim() || '',
  }));
  return { ...draft, heading: heading?.value.trim() || '', blocks };
}

function updateInsertButtonState() {
  const draft = getEditedSectionDraft();
  const button = document.getElementById('seoCopilotInsertSection');
  const paragraphCount = draft?.blocks.filter(block => block.type === 'p' && block.text.trim()).length || 0;
  if (button) button.disabled = !draft?.heading || paragraphCount < 2;
}

function renderSectionPreview(recommendationId) {
  const draft = sectionDrafts.get(recommendationId);
  const preview = document.getElementById('seoCopilotSectionPreview');
  const fields = document.getElementById('seoCopilotSectionFields');
  if (!draft || !preview || !fields) return;
  activeSectionRecommendationId = recommendationId;
  document.getElementById('seoCopilotSectionTopic').textContent =
    `Topic: ${getSectionRecommendation(recommendationId)?.keyword || 'Selected SEO opportunity'}`;
  fields.replaceChildren();

  const headingLabel = document.createElement('label');
  headingLabel.className = 'form-label';
  headingLabel.textContent = 'H2 heading';
  const headingInput = document.createElement('textarea');
  headingInput.className = 'form-textarea seo-copilot-section-heading-input';
  headingInput.dataset.sectionHeading = 'true';
  headingInput.value = draft.heading;
  headingInput.rows = 2;
  headingLabel.appendChild(headingInput);
  fields.appendChild(headingLabel);

  draft.blocks.forEach((block, index) => {
    const row = document.createElement('div');
    row.className = 'seo-copilot-section-block';
    row.dataset.sectionBlock = 'true';
    row.dataset.blockType = block.type;
    row.dataset.blockIndex = String(index);
    const label = document.createElement('label');
    label.className = 'form-label';
    const paragraphNumber = draft.blocks
      .slice(0, index + 1)
      .filter(item => item.type === 'p').length;
    label.textContent = block.type === 'h3' ? 'H3 subheading' : `Paragraph ${paragraphNumber}`;
    const textarea = document.createElement('textarea');
    textarea.className = 'form-textarea';
    textarea.value = block.text;
    textarea.rows = block.type === 'h3' ? 2 : 4;
    label.appendChild(textarea);
    const actions = document.createElement('div');
    actions.className = 'seo-copilot-actions';
    if (block.type === 'p') {
      const regenerate = document.createElement('button');
      regenerate.type = 'button';
      regenerate.className = 'action-btn-sm';
      regenerate.dataset.copilotParagraphAction = 'regenerate';
      regenerate.textContent = 'Regenerate Paragraph';
      actions.appendChild(regenerate);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'action-btn-sm';
    remove.dataset.copilotParagraphAction = 'remove';
    remove.textContent = block.type === 'p' ? 'Remove Paragraph' : 'Remove H3';
    actions.appendChild(remove);
    row.append(label, actions);
    fields.appendChild(row);
  });
  preview.hidden = false;
  updateInsertButtonState();
}

function createSectionHtml(draft) {
  const section = document.createElement('section');
  const heading = document.createElement('h2');
  heading.textContent = draft.heading;
  section.appendChild(heading);
  draft.blocks.forEach(block => {
    if (!block.text.trim()) return;
    const element = document.createElement(block.type === 'h3' ? 'h3' : 'p');
    element.textContent = block.text;
    section.appendChild(element);
  });
  return section.outerHTML;
}

async function generateSection(recommendation, { paragraphIndex = null } = {}) {
  if (!recommendation) return;
  const button = document.querySelector(`[data-copilot-action="generate-section"][data-recommendation-id="${CSS.escape(recommendation.id)}"]`);
  const regenerateButton = document.getElementById('seoCopilotRegenerateSection');
  if (button) button.disabled = true;
  if (regenerateButton) regenerateButton.disabled = true;
  setStatus(paragraphIndex === null ? 'Generating a complete article section with Groq…' : 'Regenerating paragraph with Groq…');
  try {
    const context = getSectionRequestContext(recommendation);
    if (!context.title.trim() || !context.topic.trim()) {
      throw new Error('Add an article title and select an SEO topic before generating a section.');
    }
    if (paragraphIndex === null) {
      const result = await generateArticleSection(context);
      sectionDrafts.set(recommendation.id, result.section);
      activeSectionRecommendationId = recommendation.id;
      renderSectionPreview(recommendation.id);
      renderRecommendationList(document.getElementById('seoCopilotRecommendations'),
        currentAnalysis?.analysis?.recommendations || currentAnalysis?.recommendations || [],
        { allowInsert: true, sectionDrafts });
      setStatus(`Section generated with ${result.model || 'Groq'}. Review and edit it before insertion.`);
    } else {
      const draft = getEditedSectionDraft();
      if (draft.blocks.some(block => !block.text.trim())) {
        throw new Error('Complete or remove empty preview blocks before regenerating a paragraph.');
      }
      const result = await regenerateSectionParagraph(context, draft, paragraphIndex);
      draft.blocks[paragraphIndex].text = result.paragraph;
      sectionDrafts.set(recommendation.id, draft);
      renderSectionPreview(recommendation.id);
      setStatus(`Paragraph regenerated with ${result.model || 'Groq'}. Review the section before insertion.`);
    }
  } catch (error) {
    setStatus(error.message || 'Section generation failed.', true);
  } finally {
    if (button?.isConnected) button.disabled = false;
    if (regenerateButton?.isConnected) regenerateButton.disabled = false;
  }
}

async function onRecommendationAction(event) {
  const button = event.target.closest('[data-copilot-action]');
  if (!button) return;
  const recommendation = getSectionRecommendation(button.dataset.recommendationId);
  if (!recommendation) return;
  const action = button.dataset.copilotAction;
  if (action === 'generate-section') {
    await generateSection(recommendation);
    return;
  }
  if (action === 'preview-section') {
    renderSectionPreview(recommendation.id);
    return;
  }
  if (!['accept', 'reject'].includes(action)) return;

  button.disabled = true;
  setStatus(action === 'accept' ? 'Saving recommendation acceptance…' : 'Saving recommendation rejection…');
  try {
    const decision = await decideRecommendation(
      recommendation.id,
      action === 'accept' ? 'accepted' : 'rejected'
    );
    recommendation.status = decision.status;
    renderRecommendationList(
      document.getElementById('seoCopilotRecommendations'),
      currentAnalysis.analysis.recommendations,
      { allowInsert: true, sectionDrafts }
    );
    setStatus(decision.status === 'accepted'
      ? 'Accepted. Generate a complete section for this topic and review it before insertion.'
      : 'Rejected. This keyword will not be suggested again for this article.');
  } catch (error) {
    button.disabled = false;
    setStatus(error.message || 'Could not save this decision.', true);
  }
}

function setupSectionPreview() {
  const preview = document.getElementById('seoCopilotSectionPreview');
  const fields = document.getElementById('seoCopilotSectionFields');
  preview?.addEventListener('click', event => {
    if (event.target.closest('[data-copilot-preview-close]')) {
      preview.hidden = true;
      return;
    }
    if (event.target.id === 'seoCopilotRegenerateSection') {
      void generateSection(getSectionRecommendation(activeSectionRecommendationId));
    }
    if (event.target.id === 'seoCopilotInsertSection') {
      const draft = getEditedSectionDraft();
      if (!draft?.heading ||
          draft.blocks.filter(block => block.type === 'p' && block.text.trim()).length < 2) {
        setStatus('A section needs an H2 and at least two non-empty paragraphs before insertion.', true);
        return;
      }
      if (!editorSectionInserter) {
        setStatus('The article editor insertion feature is unavailable. Reload the editor and try again.', true);
        return;
      }
      editorSectionInserter(createSectionHtml(draft));
      preview.hidden = true;
      setStatus('Complete section inserted at the editor cursor. Review it in the article before saving.');
    }
  });
  fields?.addEventListener('input', () => {
    const draft = getEditedSectionDraft();
    if (draft) sectionDrafts.set(activeSectionRecommendationId, draft);
    updateInsertButtonState();
  });
  fields?.addEventListener('click', event => {
    const button = event.target.closest('[data-copilot-paragraph-action]');
    if (!button) return;
    const row = button.closest('[data-section-block]');
    if (!row) return;
    const index = Number(row.dataset.blockIndex);
    const draft = getEditedSectionDraft();
    if (!draft) return;
    if (button.dataset.copilotParagraphAction === 'remove') {
      draft.blocks.splice(index, 1);
      sectionDrafts.set(activeSectionRecommendationId, draft);
      renderSectionPreview(activeSectionRecommendationId);
    } else {
      const recommendation = getSectionRecommendation(activeSectionRecommendationId);
      void generateSection(recommendation, { paragraphIndex: index });
    }
  });
}

export function setupEditorSeoCopilot({ insertSection } = {}) {
  if (initialized) return;
  initialized = true;
  editorSectionInserter = insertSection || null;
  const container = document.getElementById('seoCopilotPanel');
  if (!container) return;

  setupSectionPreview();
  document.getElementById('seoCopilotRun')?.addEventListener('click', () => scheduleAnalysis(true));
  document.getElementById('seoCopilotRecommendations')?.addEventListener('click', onRecommendationAction);
  document.getElementById('postEditorForm')?.addEventListener('input', event => {
    const target = event.target;
    if (target?.id === 'richEditorArea' ||
        ['postTitle', 'postExcerpt', 'postSeoTitle', 'postSeoDescription', 'postAnimeTitle'].includes(target?.id)) {
      scheduleAnalysis();
    }
  });
  document.getElementById('postSearchIntent')?.addEventListener('change', () => scheduleAnalysis());
  const params = new URLSearchParams({
    mode: 'dashboard',
    ...(getEditorArticlePayload().articleId ? { articleId: getEditorArticlePayload().articleId } : {}),
  });
  if (params.has('articleId')) {
    void getSeoCopilotJson(`/api/analytics?service=seo-copilot&${params}`)
      .then(data => {
        currentAnalysis = { recommendations: data.recommendations };
        renderRecommendationList(
          document.getElementById('seoCopilotRecommendations'),
          data.recommendations.filter(item => item.status !== 'pending'),
          { allowInsert: true, sectionDrafts }
        );
      })
      .catch(error => setStatus(error.message || 'Could not load recommendation history.', true));
  }
  scheduleAnalysis();
}
