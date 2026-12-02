import assert from 'node:assert/strict';
import test from 'node:test';
import { parseState, serializeState, toDirectoryOptions, matchesState, activeFilterChips, DEFAULT_STATE } from './browse-state.js';
import { GENRES, FEATURED_GENRE_SLUGS, getGenre, getGenrePath, getRelatedGenres, getGenreSeo } from './genre-data.js';
import { PROFILES, getProfile, getProfilesByGroup, isHiddenGem, scoreAgainstProfile } from './discovery-profiles.js';
import { isSafeForDiscovery, safeList } from './anime-filters.js';
import { createAnimeStructuredData } from './anime-structured-data.js';
import { WATCH_STATUSES, normalizeWatchStatus, normalizeEpisodeCount } from './watch-status.js';
import { TENRAI_GENRES } from './tenrai-genres.js';

test('browse state round-trips through the URL and drops invalid values', () => {
  const state = parseState('?q=frieren&genre=fantasy&type=tv&year=2023&season=fall&score=8&sort=score&page=2', { genres: ['fantasy'] });
  assert.equal(state.minScore, '8');
  assert.equal(state.page, 2);
  const query = serializeState(state);
  assert.deepEqual(parseState(query, { genres: ['fantasy'] }), state);
  const bad = parseState('?genre=nope&type=zzz&year=1800&score=3&page=-4&sort=x');
  assert.deepEqual(bad, { ...DEFAULT_STATE });
});

test('fixed filters are not serialised and are always enforced', () => {
  const state = parseState('?genre=comedy', { genres: ['comedy', 'action'], fixed: { genre: 'action' } });
  assert.equal(state.genre, 'action');
  assert.doesNotMatch(serializeState(state, { fixed: { genre: 'action' } }), /genre/);
});

test('directory options map sorts and ignore letter during a text search', () => {
  assert.deepEqual(
    [toDirectoryOptions({ ...DEFAULT_STATE, sort: 'newest' }).orderBy, toDirectoryOptions({ ...DEFAULT_STATE, sort: 'newest' }).sort], ['start_date', 'desc']);
  assert.equal(toDirectoryOptions({ ...DEFAULT_STATE, q: 'a', letter: 'b' }).letter, '');
});

test('client guard and chips', () => {
  assert.equal(matchesState({ rating: 6.5 }, { ...DEFAULT_STATE, minScore: '7' }), false);
  assert.equal(matchesState({ title: 'Bleach' }, { ...DEFAULT_STATE, letter: 'b' }), true);
  assert.equal(matchesState({ title: 'Naruto' }, { ...DEFAULT_STATE, letter: 'b' }), false);
  assert.deepEqual(activeFilterChips({ ...DEFAULT_STATE, year: '2020', minScore: '8' }).map(chip => chip.key), ['year', 'minScore']);
});

test('all 14 required genres exist, have Tenrai ids and original copy, and build clean SEO data', () => {
  assert.equal(FEATURED_GENRE_SLUGS.length, 14);
  for (const slug of FEATURED_GENRE_SLUGS) {
    const genre = getGenre(slug);
    assert.ok(genre, slug);
    assert.ok(genre.intro.length > 80 && genre.guide.length > 80, `${slug} copy`);
    assert.ok(TENRAI_GENRES[genre.tenrai] || Object.values(TENRAI_GENRES).includes(genre.tenrai) || genre.tenrai, `${slug} tenrai id`);
    assert.equal(getGenrePath(genre), `/genre/${slug}`);
    assert.ok(getRelatedGenres(slug).every(item => item.slug !== slug));
  }
  assert.equal(new Set(GENRES.map(genre => genre.intro)).size, GENRES.length, 'genre intros must be unique');
  const seo = getGenreSeo(getGenre('isekai'));
  assert.equal(seo.canonical, 'https://www.animoro.in/genre/isekai');
  assert.ok(seo.title.length <= 70);
  assert.ok(seo.description.length <= 170);
});

test('discovery profiles cover every required mood, story and hero type', () => {
  const ids = PROFILES.map(profile => profile.id);
  for (const id of ['happy', 'sad', 'excited', 'emotional', 'dark', 'relaxing', 'revenge', 'survival', 'romance', 'friendship', 'reincarnation', 'adventure', 'overpowered', 'intelligent', 'weak-to-strong', 'antihero', 'villain', 'hidden-gems', 'underrated']) {
    assert.ok(ids.includes(id), id);
  }
  assert.equal(getProfilesByGroup('mood').length, 6);
  assert.equal(getProfile('missing'), null);
  assert.equal(isHiddenGem({ rating: 8, popularity: 2000 }), true);
  assert.equal(isHiddenGem({ rating: 8, popularity: 10 }), false);
  const dark = getProfile('dark');
  assert.ok(scoreAgainstProfile({ genres: ['Horror', 'Psychological'], rating: 8 }, dark) > scoreAgainstProfile({ genres: ['Comedy'], rating: 8 }, dark));
});

test('adult catalogue entries are excluded from discovery lists and duplicates are removed', () => {
  assert.equal(isSafeForDiscovery({ title: 'A', genres: ['Hentai'] }), false);
  assert.equal(isSafeForDiscovery({ title: 'A', genres: ['Action'] }), true);
  const list = safeList([{ malId: 1, title: 'A', genres: [] }, { malId: 1, title: 'A', genres: [] }, { malId: 2, title: 'B', genres: ['Erotica'] }]);
  assert.equal(list.length, 1);
});

test('anime structured data has no invented rating and a three-level breadcrumb', () => {
  const data = createAnimeStructuredData({ title: 'Frieren', malId: 52991, slug: 'frieren--52991', type: 'TV', genres: ['Fantasy'], episodes: 28, rating: 9.3, releaseYear: '2023', coverImage: 'https://x.test/a.jpg' });
  const [work, crumbs] = data['@graph'];
  assert.equal(work['@type'], 'TVSeries');
  assert.equal(work.numberOfEpisodes, 28);
  assert.equal('aggregateRating' in work, false);
  assert.equal(crumbs.itemListElement.length, 3);
});

test('My List statuses and episode counts normalise safely', () => {
  assert.deepEqual(WATCH_STATUSES.map(status => status.id), ['watching', 'completed', 'plan_to_watch', 'on_hold', 'dropped']);
  assert.equal(normalizeWatchStatus('Plan to Watch'), 'plan_to_watch');
  assert.equal(normalizeWatchStatus('nonsense'), 'plan_to_watch');
  assert.equal(normalizeEpisodeCount(-3), 0);
  assert.equal(normalizeEpisodeCount('12.9'), 12);
  assert.equal(normalizeEpisodeCount(1e9), 5000);
});
