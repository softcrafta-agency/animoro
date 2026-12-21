import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateAnimeRankings,
  getUtcRankingWindow,
  parseAnimeDetailPath,
} from './anime-rankings.js';

test('UTC today window starts at UTC midnight and excludes the end boundary', () => {
  const now = new Date('2026-12-21T08:50:35.588Z');
  const window = getUtcRankingWindow('today', now);
  assert.equal(window.start.toISOString(), '2026-12-21T00:00:00.000Z');
  assert.equal(window.end.toISOString(), now.toISOString());
});

test('calendar week uses Monday at UTC midnight and handles year boundary', () => {
  const window = getUtcRankingWindow('week', new Date('2026-01-01T12:00:00.000Z'));
  assert.equal(window.start.toISOString(), '2025-12-29T00:00:00.000Z');
});

test('calendar month and all-time windows use UTC boundaries', () => {
  const now = new Date('2026-03-01T00:30:00.000Z');
  const month = getUtcRankingWindow('month', now);
  const all = getUtcRankingWindow('all', now);
  assert.equal(month.start.toISOString(), '2026-03-01T00:00:00.000Z');
  assert.equal(all.start.toISOString(), '1970-01-01T00:00:00.000Z');
});

test('anime detail paths use MAL ID or stable slug identifiers', () => {
  assert.deepEqual(parseAnimeDetailPath('/anime/one-piece--21'), {
    slug: 'one-piece--21',
    animeId: 'mal:21',
  });
  assert.deepEqual(parseAnimeDetailPath('/anime/editor-managed-anime'), {
    slug: 'editor-managed-anime',
    animeId: 'slug:editor-managed-anime',
  });
  assert.equal(parseAnimeDetailPath('/anime-list'), null);
});

test('ranking aggregation deduplicates document events, excludes invalid timestamps and bots, and tie-breaks deterministically', () => {
  const now = new Date('2026-12-21T08:50:35.588Z');
  const window = getUtcRankingWindow('week', now);
  const events = [
    { eventType: 'page_view', pagePath: '/anime/one-piece--21', pageTitle: 'One Piece | Animoro', timestamp: new Date('2026-12-21T07:00:00.000Z') },
    { eventType: 'page_view', pagePath: '/anime/one-piece--21', pageTitle: 'One Piece | Animoro', timestamp: new Date('2026-12-21T07:30:00.000Z') },
    { eventType: 'page_view', pagePath: '/anime/naruto--20', pageTitle: 'Naruto | Animoro', timestamp: new Date('2026-12-21T08:00:00.000Z') },
    { eventType: 'page_view', pagePath: '/anime/naruto--20', pageTitle: 'Naruto | Animoro', timestamp: new Date('2026-12-21T08:10:00.000Z') },
    { eventType: 'page_view', pagePath: '/anime/bleach--269', pageTitle: 'Bleach | Animoro', timestamp: new Date('2026-12-21T08:20:00.000Z'), isBot: true },
    { eventType: 'page_view', pagePath: '/anime/bad', pageTitle: 'Bad', timestamp: 'not-a-date' },
  ];
  const items = aggregateAnimeRankings(events, window);
  assert.deepEqual(items.map(item => [item.slug, item.views]), [
    ['naruto--20', 2],
    ['one-piece--21', 2],
  ]);
  assert.equal(items[0].title, 'Naruto');
  assert.equal(items[1].title, 'One Piece');
});
