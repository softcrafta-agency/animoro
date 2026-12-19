import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeNewsDraft, runNewsAutomation, verifyNewsStory } from './news-automation.js';

test('News Automation runner requires an active lock context', async () => {
  await assert.rejects(
    runNewsAutomation({ firestore: {} }),
    /active News Automation lock is required/,
  );
});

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
