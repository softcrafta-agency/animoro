import assert from 'node:assert/strict';
import test from 'node:test';
import { findEpisodeScheduleForAnime } from './episode-countdown.js';

test('matches published episode schedules by MAL ID before falling back to a unique title', () => {
  const byId = { title: 'Different spelling', malId: 42, episodeReleaseDate: '2026-12-15' };
  const byTitle = { title: 'Series Name', episodeReleaseDate: '2026-12-16' };

  assert.equal(findEpisodeScheduleForAnime({ title: 'Series Name', malId: 42 }, [byId, byTitle]), byId);
  assert.equal(findEpisodeScheduleForAnime({ title: ' series   name ' }, [byTitle]), byTitle);
});

test('does not associate ambiguous or unrelated episode schedules with a weekly card', () => {
  const duplicateTitleRecords = [{ title: 'Series Name' }, { title: 'series name' }];
  const wrongSeriesId = { title: 'Series Name', malId: 7 };

  assert.equal(findEpisodeScheduleForAnime({ title: 'Series Name' }, duplicateTitleRecords), null);
  assert.equal(findEpisodeScheduleForAnime({ title: 'Other Series', malId: 99 }, duplicateTitleRecords), null);
  assert.equal(findEpisodeScheduleForAnime({ title: 'Series Name', malId: 99 }, [wrongSeriesId]), null);
});
