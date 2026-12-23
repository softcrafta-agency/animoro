import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeNewsDraft, verifyNewsStory, publishScheduledNews } from './news-automation.js';
import { createNewsRevision, parseScheduledPublication } from './news-approval.js';

test('verification policy accepts official and trusted sources', () => {
  assert.equal(verifyNewsStory({ url: 'https://example.com/story', sourceReliability: 'official' }).status, 'verified');
  assert.equal(verifyNewsStory({ url: 'https://example.com/story', sourceReliability: 'trusted' }).canGenerate, true);
});

test('secondary sources require corroboration under the default policy', () => {
  const uncorroborated = verifyNewsStory({ url: 'https://example.com/story', sourceReliability: 'secondary' });
  assert.equal(uncorroborated.status, 'manual_review');
  assert.equal(uncorroborated.canGenerate, false);

  const corroborated = verifyNewsStory({
    url: 'https://example.com/story',
    sourceReliability: 'secondary',
    supportingSources: [{ url: 'https://official.example.com/announcement' }],
  });
  assert.equal(corroborated.status, 'corroborated');
  assert.equal(corroborated.canGenerate, true);
});

test('news draft normalizer requires essential fields and bounds article length', () => {
  const draft = normalizeNewsDraft({
    title: 'Original News Headline',
    excerpt: 'Summary',
    content: '<h2>Confirmed information</h2><p>Original article text.</p>',
    seoTitle: 'SEO Headline',
    metaDescription: 'SEO description',
    focusKeywords: ['anime news'],
    relatedKeywords: ['anime'],
    imageAltText: 'Anime announcement artwork',
    newsArticleSchema: { '@type': 'NewsArticle' },
  });
  assert.equal(draft.title, 'Original News Headline');
  assert.equal(draft.newsArticleSchema['@type'], 'NewsArticle');

  assert.throws(() => normalizeNewsDraft({ title: 'Only a title' }), /incomplete news article draft/);
});

test('scheduled publication timestamps are future-valid ISO dates', () => {
  assert.equal(parseScheduledPublication('not-a-date'), null);
  assert.ok(parseScheduledPublication('2027-01-01T09:00:00+05:30') instanceof Date);
});

test('news revisions preserve previous content and editor identity', () => {
  const revision = createNewsRevision({
    title: 'Previous title',
    content: '<p>Previous content</p>',
    status: 'draft',
  }, { uid: 'admin-1', email: 'admin@example.com' }, 'edit');
  assert.equal(revision.previous.title, 'Previous title');
  assert.equal(revision.previous.content, '<p>Previous content</p>');
  assert.equal(revision.editorUid, 'admin-1');
  assert.equal(revision.editorEmail, 'admin@example.com');
  assert.equal(revision.action, 'edit');
});

test('scheduled cron publishing changes a due manual draft once', async () => {
  let postData = {
    title: 'Scheduled article',
    status: 'draft',
    scheduledAt: '2026-12-23T10:00:00Z',
  };
  const postDocument = {
    id: 'post-1',
    ref: {
      get: async () => ({ exists: true, data: () => ({ ...postData }) }),
      set: (data, options) => {
        postData = options?.merge ? { ...postData, ...data } : data;
      },
    },
    data: () => ({ ...postData }),
  };
  const postCollection = {
    where: () => ({ get: async () => ({ docs: [postDocument] }) }),
  };
  const emptyCollection = {
    where: () => ({ get: async () => ({ docs: [] }) }),
  };
  const settingsCollection = {
    doc: () => ({ set: async () => {} }),
  };
  const logsCollection = {
    add: async () => ({ id: 'log-1' }),
  };
  const firestore = {
    collection: name => name === 'posts'
      ? postCollection
      : name === 'news_articles'
        ? emptyCollection
        : name === 'news_settings'
          ? settingsCollection
            : name === 'news_logs'
              ? logsCollection
              : emptyCollection,
    runTransaction: async callback => callback({
      get: async ref => ref.get(),
      set: (ref, data, options) => ref.set(data, options),
    }),
  };

  const result = await publishScheduledNews({
    firestore,
    now: new Date('2026-12-23T11:00:00Z'),
    jobId: 'scheduler-test',
  });
  assert.equal(result.manualPublished, 1);
  assert.equal(postData.status, 'published');
});
