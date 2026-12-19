import { FieldValue } from 'firebase-admin/firestore';
import { authorizeAdminRequest } from './admin-auth.js';
import { getAdminServices } from './firebase-admin.js';
import { runNewsAutomation, generateNewsDraft } from './news-automation.js';
import { runNewsAutomationWithLock } from './news-automation-lock.js';
import { buildPublishedPost, canApproveNewsArticle, findAvailableNewsSlug, sanitizeNewsArticleEdit } from './news-approval.js';

function sendJson(response, statusCode, payload) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.statusCode = statusCode;
  return response.end(JSON.stringify(payload));
}

function readBody(request) {
  if (typeof request.body === 'string') {
    try { return JSON.parse(request.body); } catch { return null; }
  }
  return request.body && typeof request.body === 'object' ? request.body : null;
}

function bounded(value, limit = 1000) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function serializableDocument(doc) {
  const data = doc.data ? doc.data() : doc;
  return { id: doc.id, ...data };
}

async function writeAudit(firestore, event, articleId, uid, details = {}) {
  await firestore.collection('news_logs').add({
    level: 'info',
    event,
    articleId,
    uid,
    details,
    createdAt: FieldValue.serverTimestamp(),
  });
}

export function createNewsAutomationHandler({
  authorize = authorizeAdminRequest,
  run = runNewsAutomation,
  runWithLock = runNewsAutomationWithLock,
  getServices = getAdminServices,
} = {}) {
  return async function newsAutomationHandler(request, response) {
    if (!['GET', 'POST'].includes(request.method)) {
      response.setHeader('Allow', 'GET, POST');
      return sendJson(response, 405, { error: 'Method Not Allowed' });
    }
    const cronSecret = process.env.CRON_SECRET;
    const isCronRequest = Boolean(cronSecret &&
      request.headers?.authorization === `Bearer ${cronSecret}`);
    let authorization;
    if (isCronRequest) {
      try {
        authorization = { authorized: true, services: getServices(), uid: 'vercel-cron', email: '' };
      } catch {
        return sendJson(response, 500, { error: 'Cron Firebase configuration is unavailable.' });
      }
    } else {
      authorization = await authorize(request);
    }
    if (!authorization.authorized) return sendJson(response, authorization.status, { error: authorization.message });

    const firestore = authorization.services.firestore;
    const executeRun = async (triggerType, jobId) => {
      try {
        const execution = await runWithLock({ firestore, triggerType, run, jobId });
        if (!execution.acquired) {
          return sendJson(response, 409, { error: 'News Automation is already running.' });
        }
        return sendJson(response, 200, execution.result);
      } catch (error) {
        const message = error?.code === 'NEWS_AUTOMATION_LOCK_LOST'
          ? 'News Automation stopped because its run lock was lost.'
          : 'News Automation failed.';
        return sendJson(response, 500, { error: message });
      }
    };
    if (isCronRequest) {
      if (request.method !== 'GET') return sendJson(response, 405, { error: 'Cron requests must use GET.' });
      return executeRun('cron', `cron-${Date.now()}`);
    }
    if (request.method === 'GET') {
      const [discovered, articles, logs, settingsSnapshot] = await Promise.all([
        firestore.collection('news_discovered').count().get(),
        firestore.collection('news_articles').get(),
        firestore.collection('news_logs').orderBy('createdAt', 'desc').limit(50).get(),
        firestore.collection('news_settings').doc('main').get(),
      ]);
      const queue = articles.docs
        .map(doc => serializableDocument(doc))
        .filter(article => ['pending_review', 'draft', 'rejected'].includes(article.status))
        .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
      return sendJson(response, 200, {
        discovered: discovered.data().count,
        articles: articles.docs.length,
        queue,
        logs: logs.docs.map(doc => ({ id: doc.id, ...doc.data() })),
        settings: settingsSnapshot.exists ? settingsSnapshot.data() : null,
      });
    }

    const body = readBody(request);
    if (!body || typeof body.action !== 'string') return sendJson(response, 400, { error: 'An action is required.' });

    if (body.action === 'run') {
      return executeRun('manual', body.jobId || `news-${Date.now()}`);
    }

    if (body.action === 'source-upsert') {
      const id = bounded(body.id, 150);
      let url;
      try {
        url = new URL(String(body.url || '').trim());
        if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
      } catch {
        return sendJson(response, 400, { error: 'A valid HTTP(S) RSS URL is required.' });
      }
      if (!id) return sendJson(response, 400, { error: 'A source id is required.' });
      await firestore.collection('news_sources').doc(id).set({
        type: 'rss',
        name: bounded(body.name || id, 200),
        publisher: bounded(body.publisher || body.name || id, 200),
        url: url.toString(),
        enabled: body.enabled !== false,
        reliability: ['official', 'trusted', 'established', 'secondary'].includes(body.reliability) ? body.reliability : 'secondary',
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return sendJson(response, 200, { ok: true, id });
    }

    if (body.action === 'source-remove') {
      const id = bounded(body.id, 150);
      if (!id) return sendJson(response, 400, { error: 'A source id is required.' });
      await firestore.collection('news_sources').doc(id).delete();
      return sendJson(response, 200, { ok: true, id });
    }

    const articleId = bounded(body.articleId, 150);
    if (!articleId) return sendJson(response, 400, { error: 'An article id is required.' });
    const articleRef = firestore.collection('news_articles').doc(articleId);
    const articleSnapshot = await articleRef.get();
    if (!articleSnapshot.exists) return sendJson(response, 404, { error: 'News article not found.' });
    const article = { id: articleSnapshot.id, ...articleSnapshot.data() };

    if (body.action === 'edit' || body.action === 'save-draft') {
      const edit = sanitizeNewsArticleEdit(body.article);
      if (!edit?.title || !edit.content) return sendJson(response, 400, { error: 'Title and content are required.' });
      await articleRef.set({
        ...edit,
        ...(edit.sources ? { sources: edit.sources } : {}),
        status: body.action === 'save-draft' ? 'draft' : 'pending_review',
        updatedAt: FieldValue.serverTimestamp(),
        reviewUpdatedBy: authorization.uid,
      }, { merge: true });
      await writeAudit(firestore, body.action === 'save-draft' ? 'news_draft_saved' : 'news_draft_edited', articleId, authorization.uid);
      return sendJson(response, 200, { ok: true, id: articleId });
    }

    if (body.action === 'reject') {
      const reason = bounded(body.reason, 1000);
      await articleRef.set({
        status: 'rejected',
        rejectionReason: reason,
        rejectedAt: FieldValue.serverTimestamp(),
        rejectedBy: authorization.uid,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      await writeAudit(firestore, 'news_draft_rejected', articleId, authorization.uid, { reason });
      return sendJson(response, 200, { ok: true, id: articleId });
    }

    if (body.action === 'regenerate') {
      if (!article.discoveredId) return sendJson(response, 400, { error: 'No discovered source record is linked.' });
      const discoveredSnapshot = await firestore.collection('news_discovered').doc(article.discoveredId).get();
      if (!discoveredSnapshot.exists) return sendJson(response, 404, { error: 'Discovered story not found.' });
      const story = { id: discoveredSnapshot.id, ...discoveredSnapshot.data() };
      story.url = story.url || story.canonicalUrl || '';
      const generated = await generateNewsDraft(story, article.verification || {}, fetch);
      await articleRef.set({
        title: generated.draft.title,
        excerpt: generated.draft.excerpt,
        content: generated.draft.content,
        seo: generated.draft,
        status: 'pending_review',
        aiModel: generated.model,
        aiUsage: generated.usage,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      await writeAudit(firestore, 'news_draft_regenerated', articleId, authorization.uid, { model: generated.model });
      return sendJson(response, 200, { ok: true, id: articleId });
    }

    if (body.action === 'approve-publish') {
      if (!canApproveNewsArticle(article)) return sendJson(response, 409, { error: 'Only pending_review or draft news articles can be published.' });
      if (article.status === 'published' || article.publishedPostId) return sendJson(response, 409, { error: 'This news article has already been published.' });

      const edit = sanitizeNewsArticleEdit(body.article || article);
      if (!edit?.title || !edit.content) return sendJson(response, 400, { error: 'Title and content are required.' });
      if (!edit.seo.title || !edit.seo.metaDescription) return sendJson(response, 400, { error: 'SEO title and meta description are required.' });
      const slug = await findAvailableNewsSlug(firestore, edit.title);
      const post = buildPublishedPost({ id: articleId, ...article }, edit, slug, {
        uid: authorization.uid,
        email: authorization.email || '',
      });
      const postRef = firestore.collection('posts').doc();
      try {
        await firestore.runTransaction(async transaction => {
          const latest = await transaction.get(articleRef);
          const latestData = latest.exists ? latest.data() : null;
          if (!latestData || latestData.status === 'published' || latestData.publishedPostId) {
            const error = new Error('This news article has already been published.');
            error.code = 'ALREADY_PUBLISHED';
            throw error;
          }
          transaction.set(postRef, post);
          transaction.set(articleRef, {
            status: 'published',
            publishedPostId: postRef.id,
            publishedAt: FieldValue.serverTimestamp(),
            approvedAt: FieldValue.serverTimestamp(),
            approvedBy: authorization.uid,
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
        });
      } catch (error) {
        if (error?.code === 'ALREADY_PUBLISHED') return sendJson(response, 409, { error: error.message });
        throw error;
      }
      await writeAudit(firestore, 'news_draft_published', articleId, authorization.uid, { postId: postRef.id, slug });
      return sendJson(response, 200, { ok: true, id: articleId, postId: postRef.id, slug });
    }

    return sendJson(response, 400, { error: 'Unsupported action.' });
  };
}
