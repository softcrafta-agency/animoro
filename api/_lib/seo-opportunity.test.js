import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSeoOpportunityRows,
  decideSeoOpportunity,
} from './seo-opportunity.js';

test('builds high-impression low-CTR opportunities without inventing unavailable metrics', () => {
  const rows = buildSeoOpportunityRows({
    searchConsoleRows: [
      { query: 'anime hindi dubbed', impressions: 500, clicks: 10, ctr: 0.02, position: 8 },
      { query: 'naruto filler', impressions: 40, clicks: 2, ctr: 0.05, position: 12 },
    ],
  });

  assert.equal(rows[0].keyword, 'anime hindi dubbed');
  assert.equal(rows[0].searchVolume, null);
  assert.equal(rows[0].competition, 'unavailable');
  assert.equal(rows[0].category, 'missing-dedicated-page');
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows.length, 1);
});

test('matches existing article coverage and existing targets without claiming a missing page', () => {
  const rows = buildSeoOpportunityRows({
    searchConsoleRows: [
      { query: 'anime watch order', impressions: 300, clicks: 5, ctr: 0.016, position: 9 },
    ],
    existingTargets: ['/anime-watch-order/'],
    existingArticles: [{ primaryKeyword: 'anime watch order' }],
  });

  assert.equal(rows[0].category, 'weak-ctr');
  assert.equal(rows[0].existingTargetUrl, '/anime-watch-order/');
});

test('accepted opportunities remain pending for publication and reject safely', () => {
  const opportunity = { keyword: 'naruto watch order', status: 'pending' };
  assert.deepEqual(decideSeoOpportunity(opportunity, 'accepted'), {
    keyword: 'naruto watch order',
    status: 'accepted',
    published: false,
  });
  assert.equal(decideSeoOpportunity(opportunity, 'rejected').status, 'rejected');
  assert.throws(() => decideSeoOpportunity(opportunity, 'published'), /Invalid opportunity status/);
});
