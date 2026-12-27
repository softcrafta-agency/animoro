import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterLibraryItems,
  getLibraryTabCounts,
  sortLibraryItems,
} from './my-list-core.js';

const items = [
  { kind: 'anime', title: 'Akira', genres: ['Sci-Fi'], addedAt: '2025-01-01' },
  { kind: 'article', title: 'A guide to Ghibli', categories: ['Guides'], publishedAt: '2025-02-01', addedAt: '2025-02-02' },
  { kind: 'anime', title: 'Berserk', genres: ['Fantasy'], addedAt: '2025-03-01' },
];

test('library filters support tabs, item types, and case-insensitive metadata search', () => {
  assert.deepEqual(filterLibraryItems(items, { tab: 'anime' }).map(item => item.title), ['Akira', 'Berserk']);
  assert.deepEqual(filterLibraryItems(items, { tab: 'all', type: 'article' }).map(item => item.title), ['A guide to Ghibli']);
  assert.deepEqual(filterLibraryItems(items, { query: 'sci-fi' }).map(item => item.title), ['Akira']);
});

test('library sorting supports added, updated, alphabetical, and publication dates', () => {
  assert.deepEqual(sortLibraryItems(items, 'recent-added').map(item => item.title), ['Berserk', 'A guide to Ghibli', 'Akira']);
  assert.deepEqual(sortLibraryItems(items, 'alphabetical').map(item => item.title), ['A guide to Ghibli', 'Akira', 'Berserk']);
  assert.deepEqual(sortLibraryItems(items, 'publication-date').map(item => item.title), ['A guide to Ghibli', 'Akira', 'Berserk']);
  assert.deepEqual(sortLibraryItems([
    { title: 'Old', updatedAt: '2025-01-01' },
    { title: 'New', updatedAt: '2025-04-01' },
  ], 'recent-updated').map(item => item.title), ['New', 'Old']);
});

test('tab counters derive only from supplied user-library counts', () => {
  assert.deepEqual(getLibraryTabCounts({
    anime: 2,
    articles: 3,
    comics: 1,
    favourites: 4,
    readLater: 2,
    history: 5,
  }), {
    all: 6,
    anime: 2,
    articles: 3,
    favourites: 4,
    'read-later': 2,
    history: 5,
  });
});
