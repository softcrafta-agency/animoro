import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeManualAnimeDetail } from './anime-detail-core.js';

test('merges manual anime fields over provider fields and preserves provider identity', () => {
  const merged = mergeManualAnimeDetail(
    { id: 'tenrai-16498', malId: 16498, slug: 'attack-on-titan--16498', title: 'Provider title', rating: 8.58, source: 'tenrai' },
    { id: 'manual-1', malId: 16498, slug: 'attack-on-titan--16498', title: 'Manual title', synopsis: 'Manual synopsis', rating: 9 }
  );

  assert.equal(merged.id, 'manual-1');
  assert.equal(merged.malId, 16498);
  assert.equal(merged.slug, 'attack-on-titan--16498');
  assert.equal(merged.title, 'Manual title');
  assert.equal(merged.synopsis, 'Manual synopsis');
  assert.equal(merged.rating, 9);
  assert.equal(merged.source, 'manual');
  assert.equal(merged.sourceLabel, 'Animoro editorial');
  assert.equal(merged.ratingProvider, 'Animoro editorial');
  assert.equal(merged.ratingScale, 10);
});

test('ignores empty manual values and retains provider MAL identity', () => {
  const provider = { malId: 16498, slug: 'attack-on-titan--16498', title: 'Attack on Titan', synopsis: 'Provider synopsis', genres: ['Action'] };
  const merged = mergeManualAnimeDetail(provider, { title: ' ', synopsis: null, genres: [], malId: 16498 });

  assert.equal(merged.title, 'Attack on Titan');
  assert.equal(merged.synopsis, 'Provider synopsis');
  assert.deepEqual(merged.genres, ['Action']);
  assert.equal(merged.malId, 16498);
});

test('returns provider data when manual record is absent', () => {
  const provider = { malId: 16498, title: 'Attack on Titan' };
  assert.strictEqual(mergeManualAnimeDetail(provider, null), provider);
});
