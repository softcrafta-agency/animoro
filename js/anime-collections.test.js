import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ANIME_COLLECTIONS,
  COLLECTION_INDEX_MIN_ITEMS,
  COLLECTION_PAGE_SIZE,
  filterAndSortCollectionItems,
  getAnimeCollection,
  normalizeAudioAvailability,
  paginateCollectionItems,
  rankAnimeCollection,
} from './anime-collections.js';

const sample = (overrides = {}) => ({
  malId: 1,
  title: 'Example',
  rating: 8,
  scoredBy: 1200,
  members: 15000,
  popularity: 100,
  source: 'jikan',
  sourceMaterial: 'Manga',
  type: 'TV',
  genres: ['Action', 'Fantasy'],
  releaseYear: '2010',
  ...overrides,
});

test('all collection definitions have unique canonical paths and ranking explanations', () => {
  assert.equal(ANIME_COLLECTIONS.length, 18);
  assert.equal(new Set(ANIME_COLLECTIONS.map(item => item.path)).size, 18);
  assert.ok(ANIME_COLLECTIONS.every(item => item.path.endsWith('/') && item.criterion && item.ranking));
  assert.equal(COLLECTION_INDEX_MIN_ITEMS, 12);
  assert.equal(COLLECTION_PAGE_SIZE, 24);
  assert.equal(getAnimeCollection('/best-anime-in-hindi/').id, 'best-anime-in-hindi');
});

test('Hindi collection includes only evidence-backed Hindi audio and rejects subtitle-only or malformed evidence', () => {
  const verified = {
    animeId: 'mal:1',
    hindiDubStatus: 'VERIFIED',
    audioLanguages: ['Japanese', 'Hindi'],
    verificationSource: 'licensed audio catalogue',
    lastVerifiedAt: '2026-10-01T12:00:00.000Z',
  };
  const audio = new Map([['mal:1', verified], ['mal:2', {
    ...verified,
    animeId: 'mal:2',
    audioLanguages: ['Japanese'],
  }]]);
  const ranked = rankAnimeCollection('best-anime-in-hindi', [
    sample({ malId: 1 }),
    sample({ malId: 2 }),
    sample({ malId: 3 }),
    sample({ malId: 1, title: 'Duplicate entry' }),
  ], { audioAvailability: audio });

  assert.deepEqual(ranked.map(item => item.malId), [1]);
  assert.equal(ranked[0].hindiDubStatus, 'VERIFIED');
  assert.equal(normalizeAudioAvailability({ ...verified, audioLanguages: [] }, 'mal:1').hindiDubStatus, 'UNKNOWN');
  assert.equal(normalizeAudioAvailability({ ...verified, verificationSource: '' }, 'mal:1').hindiDubStatus, 'UNKNOWN');

  const anilistIdentity = { malId: 12, anilistId: 1200, title: 'AniList keyed record' };
  assert.deepEqual(
    rankAnimeCollection('best-anime-in-hindi', [anilistIdentity], {
      audioAvailability: new Map([['anilist:1200', { ...verified, animeId: 'anilist:1200' }]]),
    }).map(item => item.title),
    ['AniList keyed record']
  );
});

test('status and theme collections require explicit provider or editorial evidence', () => {
  assert.deepEqual(rankAnimeCollection('completed-anime', [
    sample({ malId: 20, status: 'Finished Airing' }),
    sample({ malId: 21, status: 'Airing' }),
  ]).map(item => item.malId), [20]);
  assert.deepEqual(rankAnimeCollection('ongoing-anime', [
    sample({ malId: 22, status: 'Currently Airing' }),
    sample({ malId: 23, status: 'Finished Airing' }),
  ]).map(item => item.malId), [22]);
  assert.deepEqual(rankAnimeCollection('multiple-seasons-anime', [
    sample({ malId: 24, seasonCount: 3 }),
    sample({ malId: 25, seasonCount: 1 }),
  ]).map(item => item.malId), [24]);
  assert.deepEqual(rankAnimeCollection('overpowered-mc-anime', [
    sample({ malId: 26, editorialThemes: ['Overpowered Main Character'] }),
    sample({ malId: 27, editorialThemes: [] }),
  ]).map(item => item.malId), [26]);
});

test('2026 and 2027 landing collections use explicit year and status evidence', () => {
  const ranked2026 = rankAnimeCollection('best-anime-2026', [
    sample({ malId: 1, releaseYear: '2026', scoredBy: 999, members: 0 }),
    sample({ malId: 2, releaseYear: '2026', scoredBy: 1200, rating: 8.4 }),
    sample({ malId: 3, releaseYear: '2025', scoredBy: 5000, rating: 9 }),
  ]);
  assert.deepEqual(ranked2026.map(item => item.malId), [2]);

  const rankedUpcoming = rankAnimeCollection('upcoming-anime-2027', [
    sample({ malId: 10, releaseYear: '2027', status: 'Not yet aired', releaseDate: '2027-04-01' }),
    sample({ malId: 11, releaseYear: '2027', status: 'Finished Airing', releaseDate: '2027-04-01' }),
    sample({ malId: 12, releaseYear: '2026', status: 'Not yet aired', releaseDate: '2026-10-01' }),
  ]);
  assert.deepEqual(rankedUpcoming.map(item => item.malId), [10]);
});

test('rankers require provider evidence for vote thresholds, exact source material, genres, and movie format', () => {
  assert.deepEqual(rankAnimeCollection('best-anime-of-all-time', [
    sample({ malId: 1, scoredBy: 999, members: 0, releaseYear: '1990' }),
    sample({ malId: 2, scoredBy: 1000, members: 0, releaseYear: '2020' }),
    sample({ malId: 3, scoredBy: 1000, members: 0, releaseYear: '2000' }),
  ]).map(item => item.malId), [3, 2]);
  assert.deepEqual(rankAnimeCollection('best-manga-adaptation-anime', [
    sample({ malId: 1, sourceMaterial: 'Manga' }),
    sample({ malId: 2, sourceMaterial: 'Light Novel' }),
  ]).map(item => item.malId), [1]);
  assert.deepEqual(rankAnimeCollection('best-manhwa-adaptation-anime', [
    sample({ malId: 1, sourceMaterial: 'Manhwa' }),
    sample({ malId: 2, sourceMaterial: 'Web Novel' }),
  ]).map(item => item.malId), [1]);
  assert.deepEqual(rankAnimeCollection('best-anime-movies', [
    sample({ malId: 1, type: 'Movie' }),
    sample({ malId: 2, type: 'TV' }),
  ]).map(item => item.malId), [1]);
});

test('collection sorting, genre filtering, and pagination are deterministic', () => {
  const ranked = [
    sample({ malId: 1, title: 'B', rating: 8.2, genres: ['Action'], releaseYear: '2015' }),
    sample({ malId: 2, title: 'A', rating: 9.1, genres: ['Fantasy'], releaseYear: '2020' }),
    sample({ malId: 3, title: 'C', rating: 7.5, genres: ['Action'], releaseYear: '2000' }),
  ];
  assert.deepEqual(filterAndSortCollectionItems(ranked, { genre: 'Action', sort: 'rating' }).map(item => item.malId), [1, 3]);
  assert.deepEqual(filterAndSortCollectionItems(ranked, { sort: 'title' }).map(item => item.title), ['A', 'B', 'C']);
  assert.deepEqual(paginateCollectionItems(ranked, 2, 2), {
    items: [ranked[2]],
    page: 2,
    pageSize: 2,
    totalItems: 3,
    totalPages: 2,
    hasPrevious: true,
    hasNext: false,
  });
});
