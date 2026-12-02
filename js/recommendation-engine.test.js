import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendAnime, explainRecommendation } from './recommendation-engine.js';

test('recommendAnime ranks genre and synopsis matches', () => {
  const entries = [
    { title: 'Dark Quest', genres: ['Fantasy', 'Horror'], synopsis: 'A supernatural revenge story', score: 7 },
    { title: 'School Life', genres: ['Slice of Life'], score: 9 },
  ];
  const result = recommendAnime(entries, 'dark-fantasy');
  assert.equal(result[0].anime.title, 'Dark Quest');
  assert.equal(result.length, 1);
});

test('recommendAnime returns no matches for unknown categories', () => {
  assert.deepEqual(recommendAnime([{ title: 'Anything' }], 'unknown'), []);
});

test('explainRecommendation uses matching genre metadata', () => {
  const explanation = explainRecommendation({ genres: ['Fantasy', 'Action'] }, 'overpowered');
  assert.match(explanation, /fantasy|action/i);
});
