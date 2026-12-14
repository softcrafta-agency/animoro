import assert from 'node:assert/strict';
import test from 'node:test';
import { pickSurpriseAnime } from './surprise-anime.js';

test('Surprise Me picks only entries that match all active filters', () => {
  const entries = [
    { title: 'Action Pick', genres: ['Action'], releaseYear: '2024', type: 'TV', status: 'completed', rating: 8.4 },
    { title: 'Wrong Genre', genres: ['Drama'], releaseYear: '2024', type: 'TV', status: 'completed', rating: 8.8 },
    { title: 'Low Rating', genres: ['Action'], releaseYear: '2024', type: 'TV', status: 'completed', rating: 7.2 },
  ];

  assert.equal(pickSurpriseAnime(entries, {
    genre: 'Action', year: '2024', type: 'TV', status: 'completed', rating: '8',
  }, () => 0).title, 'Action Pick');
  assert.equal(pickSurpriseAnime(entries, { genre: 'Fantasy' }), null);
});
