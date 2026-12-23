import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createNewsAutomationHandler } from './news-automation-handler.js';
import { buildPublishedPost, canApproveNewsArticle, sanitizeNewsArticleEdit } from './news-approval.js';

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = body; },
  };
}

test('news automation API requires admin authorization', async () => {
  const handler = createNewsAutomationHandler({
    authorize: async () => ({ authorized: false, status: 403, message: 'Admin access required.' }),
  });
  const response = responseRecorder();
  await handler({ method: 'POST', headers: {}, body: { action: 'run' } }, response);
  assert.equal(response.statusCode, 403);
  assert.match(response.body, /Admin access required/);
});

test('Vercel cron secret executes discovery without an admin Firebase token', async () => {
  const previous = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-cron-secret';
  try {
    const handler = createNewsAutomationHandler({
      authorize: async () => ({ authorized: false, status: 401, message: 'Authentication required.' }),
      getServices: () => ({ firestore: {} }),
      run: async ({ jobId }) => ({ jobId, discovered: 1, drafts: 1, skipped: 0, errors: [] }),
    });
    const response = responseRecorder();
    await handler({ method: 'GET', headers: { authorization: 'Bearer test-cron-secret' }, body: null }, response);
    assert.equal(response.statusCode, 200);
    assert.match(response.body, /cron-/);
  } finally {
    if (previous === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = previous;
  }
});

test('news automation API runs through the authorized backend', async () => {
  const handler = createNewsAutomationHandler({
    authorize: async () => ({ authorized: true, services: { firestore: {} } }),
    run: async ({ jobId }) => ({ jobId, discovered: 2, drafts: 1, skipped: 0, errors: [] }),
  });
  const response = responseRecorder();
  await handler({ method: 'POST', headers: {}, body: { action: 'run', jobId: 'test-job' } }, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.body, /test-job/);
});

test('news queue preview HTML is sanitized before it reaches the admin browser', async () => {
  const article = {
    title: 'Preview',
    status: 'pending_review',
    content: '<p>Safe content</p><script>alert(1)</script><img src="x" onerror="alert(1)">',
  };
  const firestore = {
    collection(name) {
      if (name === 'news_discovered') return { count: () => ({ get: async () => ({ data: () => ({ count: 0 }) }) }) };
      if (name === 'news_articles') return { get: async () => ({ docs: [{ id: 'draft-1', data: () => article }] }) };
      if (name === 'news_logs') return { orderBy() { return this; }, limit() { return this; }, get: async () => ({ docs: [] }) };
      if (name === 'news_settings') return { doc: () => ({ get: async () => ({ exists: false }) }) };
      if (name === 'news_sources') return { get: async () => ({ docs: [] }) };
      assert.fail(`Unexpected collection: ${name}`);
    },
  };
  const handler = createNewsAutomationHandler({
    authorize: async () => ({ authorized: true, uid: 'admin-1', services: { firestore } }),
  });
  const response = responseRecorder();
  await handler({ method: 'GET', headers: {} }, response);
  const { queue } = JSON.parse(response.body);
  assert.match(queue[0].previewContent, /Safe content/);
  assert.doesNotMatch(queue[0].previewContent, /<script|onerror/);
  assert.match(queue[0].content, /<script/);
});

test('news approval actions require authorization', async () => {
  for (const action of ['edit', 'save-draft', 'reject', 'regenerate', 'approve-publish']) {
    const handler = createNewsAutomationHandler({
      authorize: async () => ({ authorized: false, status: 403, message: 'Admin access required.' }),
    });
    const response = responseRecorder();
    await handler({ method: 'POST', headers: {}, body: { action, articleId: 'draft-1' } }, response);
    assert.equal(response.statusCode, 403);
  }
});

test('only pending review and saved drafts can enter the approval publish transition', () => {
  assert.equal(canApproveNewsArticle({ status: 'pending_review' }), true);
  assert.equal(canApproveNewsArticle({ status: 'draft' }), true);
  assert.equal(canApproveNewsArticle({ status: 'rejected' }), false);
  assert.equal(canApproveNewsArticle({ status: 'published' }), false);
});

test('publishing plan preserves SEO, sources and published post identity', () => {
  const edit = sanitizeNewsArticleEdit({
    title: 'Official Anime Announcement',
    excerpt: 'Summary',
    content: '<h2>Details</h2><p>Confirmed.</p>',
    category: 'Anime News',
    sources: [{ name: 'Official', url: 'https://example.com/official', reliability: 'official' }],
    seo: { title: 'Official Anime Announcement', metaDescription: 'SEO summary', focusKeywords: ['anime'], newsArticleSchema: { '@type': 'NewsArticle' } },
  });
  const post = buildPublishedPost({ id: 'news-1', sources: [] }, edit, 'official-anime-announcement', { uid: 'admin-1', email: 'admin@example.com' });
  assert.equal(post.status, 'published');
  assert.equal(post.slug, 'official-anime-announcement');
  assert.equal(post.newsArticleId, 'news-1');
  assert.equal(post.seo.metaTitle, 'Official Anime Announcement');
  assert.equal(post.sources[0].url, 'https://example.com/official');
});

test('Firestore rules deny client access to news automation collections', async () => {
  const rules = await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8');
  for (const collection of ['news_sources', 'news_discovered', 'news_articles', 'news_reviews', 'news_logs', 'news_settings']) {
    assert.match(rules, new RegExp(`match /${collection}/\\{[^}]+\\}[\\s\\S]*?allow read, write: if false;`));
  }
});

test('pending review automation drafts are not a public posts or client-read route', async () => {
  const rules = await readFile(new URL('../../firestore.rules', import.meta.url), 'utf8');
  assert.doesNotMatch(rules, /match \/news_articles\/[^]*allow get:[^]*true/s);
  assert.match(rules, /match \/posts\/\{postId\}[\s\S]*?allow get: if \(resource\.data\.status == 'published'\)/);
});

function fakeNewsFirestore(article) {
  let articleData = { ...article };
  const posts = [];
  const logs = [];
  const articleRef = {
    id: 'news-1',
    get: async () => ({ exists: true, id: 'news-1', data: () => ({ ...articleData }) }),
    set: (data, options) => { articleData = options?.merge ? { ...articleData, ...data } : data; },
  };
  const postsCollection = {
    get: async () => ({ docs: posts.map(post => ({ data: () => post })) }),
    doc: () => {
      const id = `post-${posts.length + 1}`;
      return {
        id,
        set: data => posts.push({ id, ...data }),
      };
    },
  };
  const collections = {
    news_articles: { doc: () => articleRef },
    posts: postsCollection,
    news_logs: { add: async data => logs.push(data) },
  };
  return {
    firestore: {
      collection: name => collections[name],
      runTransaction: async callback => callback({
        get: async ref => ref.get(),
      set: (ref, data, options) => ref.set(data, options),
      }),
    },
    getArticle: () => articleData,
    getPosts: () => posts,
  };
}

test('authorized rejection records status and reason', async () => {
  const fake = fakeNewsFirestore({ title: 'Draft', status: 'pending_review' });
  const handler = createNewsAutomationHandler({
    authorize: async () => ({ authorized: true, uid: 'admin-1', email: 'admin@example.com', services: { firestore: fake.firestore } }),
  });
  const response = responseRecorder();
  await handler({ method: 'POST', body: { action: 'reject', articleId: 'news-1', reason: 'Not sufficiently verified' } }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(fake.getArticle().status, 'rejected');
  assert.equal(fake.getArticle().rejectionReason, 'Not sufficiently verified');
});

test('authorized approval publishes once and records duplicate publishing protection', async () => {
  const fake = fakeNewsFirestore({
    title: 'Official Anime Announcement',
    excerpt: 'Summary',
    content: '<h2>Details</h2><p>Confirmed.</p>',
    category: 'Anime News',
    sources: [{ name: 'Official', url: 'https://example.com', reliability: 'official' }],
    seo: { title: 'Official Anime Announcement', metaDescription: 'SEO summary', focusKeywords: ['anime'], relatedKeywords: [] },
    status: 'pending_review',
  });
  const handler = createNewsAutomationHandler({
    authorize: async () => ({ authorized: true, uid: 'admin-1', email: 'admin@example.com', services: { firestore: fake.firestore } }),
  });
  const response = responseRecorder();
  await handler({
    method: 'POST',
    body: {
      action: 'approve-publish',
      articleId: 'news-1',
      article: fake.getArticle(),
    },
  }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(fake.getPosts().length, 1);
  assert.equal(fake.getArticle().status, 'published');
  assert.equal(fake.getArticle().publishedPostId, 'post-1');

  const duplicate = responseRecorder();
  await handler({
    method: 'POST',
    body: { action: 'approve-publish', articleId: 'news-1', article: fake.getArticle() },
  }, duplicate);
  assert.equal(duplicate.statusCode, 409);
  assert.equal(fake.getPosts().length, 1);
});
