import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getCalendarDateKey,
  getCountdownParts,
  getCurrentBroadcastInstant,
  getEpisodeCountdownState,
  getNextBroadcastInstant,
  getNextEpisodeSchedule,
  getUpcomingAnimeForPeriod,
  getUpcomingReleaseDate,
  getCalendarWindow,
  getBroadcastSchedulesForPeriod,
  getReleaseInstant,
  getSchedulesForPeriod,
  getZonedDateTimeInstant,
  isValidReleaseSchedule,
} from './anime-release-calendar.js';

test('parses exact Upcoming Anime dates without shifting date-only values by timezone', () => {
  const dateOnly = getUpcomingReleaseDate('2026-10-22', 'America/Los_Angeles');
  assert.equal(dateOnly.dateKey, '2026-10-22');
  assert.equal(dateOnly.isInstant, false);
  assert.equal(getUpcomingReleaseDate('October 2026', 'UTC'), null);
  assert.equal(getUpcomingReleaseDate('2026-02-30', 'UTC'), null);
});

test('normalizes Firestore Timestamp values to the viewer calendar date', () => {
  const timestamp = { toDate: () => new Date('2026-10-22T00:30:00.000Z') };
  const release = getUpcomingReleaseDate(timestamp, 'America/Los_Angeles');

  assert.equal(release.dateKey, '2026-10-21');
  assert.equal(release.isInstant, true);
});

test('filters published upcoming anime by exact dates and preserves release statuses', () => {
  const records = [
    { id: 'today', title: 'Today', status: 'published', releaseStatus: 'Upcoming', releaseDate: '2026-10-22' },
    { id: 'delayed', title: 'Delayed', status: 'published', releaseStatus: 'Delayed', releaseDate: '2026-10-23' },
    { id: 'airing', title: 'Airing', status: 'published', releaseStatus: 'Airing', releaseDate: '2026-10-24' },
    { id: 'draft', title: 'Draft', status: 'draft', releaseStatus: 'Upcoming', releaseDate: '2026-10-22' },
    { id: 'completed', title: 'Completed', status: 'published', releaseStatus: 'Completed', releaseDate: '2026-10-22' },
    { id: 'tba', title: 'TBA', status: 'published', releaseStatus: 'TBA', releaseDate: '2026-10-22' },
    { id: 'missing', title: 'Missing', status: 'published', releaseStatus: 'Upcoming', releaseDate: null },
    { id: 'invalid', title: 'Invalid', status: 'published', releaseStatus: 'Upcoming', releaseDate: 'October 2026' },
    { id: 'next-week', title: 'Next week', status: 'published', releaseStatus: 'Upcoming', releaseDate: '2026-10-26' },
    { id: 'today', title: 'Duplicate', status: 'published', releaseStatus: 'Upcoming', releaseDate: '2026-10-22' },
  ];
  const now = new Date('2026-10-21T18:45:00.000Z');

  assert.deepEqual(
    getUpcomingAnimeForPeriod(records, now, 'Asia/Kolkata', 'today').map(item => item.title),
    ['Completed', 'TBA', 'Today']
  );
  assert.deepEqual(
    getUpcomingAnimeForPeriod(records, now, 'Asia/Kolkata', 'tomorrow').map(item => item.title),
    ['Delayed']
  );
  assert.deepEqual(
    getUpcomingAnimeForPeriod(records, now, 'Asia/Kolkata', 'week').map(item => item.title),
    ['Completed', 'TBA', 'Today', 'Delayed', 'Airing']
  );
});

test('validates explicit schedules independently of series release fields', () => {
  assert.equal(isValidReleaseSchedule({
    episodeReleaseDate: '2026-10-22',
    episodeReleaseTime: '20:30',
    episodeTimezone: 'Asia/Kolkata',
    episodeReleaseStatus: 'Scheduled',
  }), true);
  assert.equal(isValidReleaseSchedule({
    episodeReleaseDate: '2026-02-30',
    episodeReleaseTime: '20:30',
    episodeTimezone: 'Asia/Kolkata',
    episodeReleaseStatus: 'Scheduled',
  }), false);
});

test('converts a scheduled local time to the correct instant', () => {
  const release = getReleaseInstant({
    episodeReleaseDate: '2026-10-22',
    episodeReleaseTime: '20:30',
    episodeTimezone: 'Asia/Kolkata',
    episodeReleaseStatus: 'Scheduled',
  });
  assert.equal(new Date(release).toISOString(), '2026-10-22T15:00:00.000Z');
  assert.equal(getCalendarDateKey(new Date(release), 'America/Los_Angeles'), '2026-10-22');
});

test('calculates the next weekly broadcast in its source timezone and falls back to India time', () => {
  const now = new Date('2026-12-15T16:30:00.000Z');

  assert.equal(
    new Date(getNextBroadcastInstant({
      day: 'Wednesdays',
      time: '03:35',
      timezone: 'Asia/Kolkata',
    }, now)).toISOString(),
    '2026-12-15T22:05:00.000Z'
  );
  assert.equal(
    new Date(getNextBroadcastInstant({
      day: 'Wednesdays',
      time: '03:35',
      timezone: 'Asia/Tokyo',
    }, now)).toISOString(),
    '2026-12-15T18:35:00.000Z'
  );
  assert.equal(
    getNextBroadcastInstant({ day: 'Wednesdays', time: '03:35' }, now),
    getNextBroadcastInstant({ day: 'Wednesdays', time: '03:35', timezone: 'Asia/Kolkata' }, now)
  );
});

test('rolls a passed weekly broadcast forward and handles all weekday names', () => {
  const now = new Date('2026-12-15T22:30:00.000Z');
  const expectedNextWednesday = '2026-12-22T22:05:00.000Z';

  assert.equal(
    new Date(getNextBroadcastInstant({
      day: 'Wednesday',
      time: '03:35',
      timezone: 'Asia/Kolkata',
    }, now)).toISOString(),
    expectedNextWednesday
  );

  for (const [weekday, dayNumber] of [
    ['Sunday', 0],
    ['Monday', 1],
    ['Tuesday', 2],
    ['Wednesday', 3],
    ['Thursday', 4],
    ['Friday', 5],
    ['Saturday', 6],
  ]) {
    const instant = getNextBroadcastInstant({
      day: weekday,
      time: '12:00',
      timezone: 'Asia/Kolkata',
    }, now);
    assert.ok(instant > now.getTime());
    assert.equal(new Date(instant).getUTCDay(), (dayNumber + 0) % 7);
  }
});

test('returns no broadcast time for missing or invalid weekly schedule data', () => {
  const now = new Date('2026-12-15T16:30:00.000Z');

  assert.equal(getNextBroadcastInstant(null, now), null);
  assert.equal(getNextBroadcastInstant({ day: 'Funday', time: '03:35' }, now), null);
  assert.equal(getNextBroadcastInstant({ day: 'Wednesday', time: '25:35' }, now), null);
  assert.equal(getNextBroadcastInstant({
    day: 'Wednesday',
    time: '03:35',
    timezone: 'Not/A_Timezone',
  }, now), null);
  assert.equal(getCurrentBroadcastInstant({ day: 'Wednesday', time: '' }, now), null);
});

test('skips nonexistent local broadcast times during a daylight-saving transition', () => {
  const next = getNextBroadcastInstant({
    day: 'Sunday',
    time: '02:30',
    timezone: 'America/New_York',
  }, new Date('2026-03-07T12:00:00.000Z'));

  assert.equal(new Date(next).toISOString(), '2026-03-15T06:30:00.000Z');
});

test('countdown state distinguishes unknown, upcoming, releasing, released, and cancelled episodes', () => {
  const releaseInstant = Date.parse('2026-10-22T15:00:00.000Z');

  assert.equal(getEpisodeCountdownState(null, 'Scheduled', releaseInstant - 1), 'unknown');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Scheduled', releaseInstant - 1), 'upcoming');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Scheduled', releaseInstant), 'released');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Scheduled', releaseInstant + 60_000), 'released');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Released', releaseInstant - 1), 'released');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Cancelled', releaseInstant - 1), 'cancelled');
});

test('marks a scheduled episode as airing only while its explicit duration remains', () => {
  const releaseInstant = Date.parse('2026-10-22T15:00:00.000Z');

  assert.equal(getEpisodeCountdownState(releaseInstant, 'Scheduled', releaseInstant, 24), 'releasing');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Scheduled', releaseInstant + 23 * 60_000, 24), 'releasing');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Scheduled', releaseInstant + 24 * 60_000, 24), 'released');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Scheduled', releaseInstant + 60_000), 'released');
  assert.equal(getEpisodeCountdownState(releaseInstant, 'Scheduled', releaseInstant + 60_000, 0), 'released');
});

test('selects the nearest confirmed episode across schedule records and ignores unusable times', () => {
  const now = Date.parse('2026-10-22T14:00:00.000Z');
  const records = [
    { title: 'Later', episodeReleaseDate: '2026-10-23', episodeReleaseTime: '20:30', episodeTimezone: 'Asia/Kolkata', episodeReleaseStatus: 'Scheduled' },
    { title: 'Nearest', episodeReleaseDate: '2026-10-22', episodeReleaseTime: '20:30', episodeTimezone: 'Asia/Kolkata', episodeReleaseStatus: 'Scheduled' },
    { title: 'No time', episodeReleaseDate: '2026-10-22', episodeTimezone: 'Asia/Kolkata', episodeReleaseStatus: 'Scheduled' },
    { title: 'Cancelled', episodeReleaseDate: '2026-10-22', episodeReleaseTime: '20:00', episodeTimezone: 'Asia/Kolkata', episodeReleaseStatus: 'Cancelled' },
  ];

  assert.equal(getNextEpisodeSchedule(records, now).anime.title, 'Nearest');
  assert.equal(getNextEpisodeSchedule(records.slice(2), now), null);
});

test('countdown parts round up remaining seconds and never become negative', () => {
  assert.deepEqual(getCountdownParts(86_461_000), {
    days: 1,
    hours: 0,
    minutes: 1,
    seconds: 1,
  });
  assert.deepEqual(getCountdownParts(1), {
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 1,
  });
  assert.deepEqual(getCountdownParts(-1), {
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
  });
});

test('calculates today, tomorrow, and the remaining calendar-week boundaries in the chosen timezone', () => {
  const now = new Date('2026-10-21T18:45:00.000Z');
  const today = getCalendarWindow(now, 'Asia/Kolkata', 'today');
  const tomorrow = getCalendarWindow(now, 'Asia/Kolkata', 'tomorrow');
  const week = getCalendarWindow(now, 'Asia/Kolkata', 'week');

  assert.equal(new Date(today.start).toISOString(), '2026-10-21T18:30:00.000Z');
  assert.equal(new Date(today.end).toISOString(), '2026-10-22T18:30:00.000Z');
  assert.equal(new Date(tomorrow.start).toISOString(), new Date(today.end).toISOString());
  assert.equal(new Date(week.end).toISOString(), '2026-10-25T18:30:00.000Z');
  assert.equal(today.startDate, '2026-10-20');
  assert.equal(today.endDate, '2026-10-25');
});

test('ends the calendar week at the next Monday in the selected timezone', () => {
  const monday = getCalendarWindow(new Date('2026-10-26T06:30:00.000Z'), 'Asia/Kolkata', 'week');
  const sunday = getCalendarWindow(new Date('2026-10-25T06:30:00.000Z'), 'Asia/Kolkata', 'week');

  assert.equal(new Date(monday.end).toISOString(), '2026-11-01T18:30:00.000Z');
  assert.equal(new Date(sunday.end).toISOString(), '2026-10-25T18:30:00.000Z');
});

test('uses timezone-aware midnight boundaries across daylight saving changes', () => {
  const window = getCalendarWindow(new Date('2026-03-08T17:00:00.000Z'), 'America/Los_Angeles', 'today');

  assert.equal(new Date(window.start).toISOString(), '2026-03-08T08:00:00.000Z');
  assert.equal(new Date(window.end).toISOString(), '2026-03-09T07:00:00.000Z');
});

test('rejects a nonexistent daylight-saving local release time', () => {
  assert.equal(
    getZonedDateTimeInstant('2026-03-08', '02:30', 'America/Los_Angeles'),
    null
  );
});

test('filters schedules into today, tomorrow, and the remaining calendar week', () => {
  const schedules = [
    { title: 'Today', episodeReleaseDate: '2026-10-22', episodeReleaseTime: '00:30', episodeTimezone: 'Asia/Kolkata', episodeReleaseStatus: 'Scheduled' },
    { title: 'Tomorrow', episodeReleaseDate: '2026-10-23', episodeReleaseTime: '00:30', episodeTimezone: 'Asia/Kolkata', episodeReleaseStatus: 'Delayed' },
    { title: 'Sunday', episodeReleaseDate: '2026-10-25', episodeReleaseTime: '23:30', episodeTimezone: 'Asia/Kolkata', episodeReleaseStatus: 'Scheduled' },
    { title: 'Monday', episodeReleaseDate: '2026-10-26', episodeReleaseTime: '00:30', episodeTimezone: 'Asia/Kolkata', episodeReleaseStatus: 'Scheduled' },
  ];
  const now = new Date('2026-10-21T20:00:00.000Z');

  assert.deepEqual(
    getSchedulesForPeriod(schedules, now, 'Asia/Kolkata', 'today').map(item => item.title),
    ['Today']
  );
  assert.deepEqual(
    getSchedulesForPeriod(schedules, now, 'Asia/Kolkata', 'tomorrow').map(item => item.title),
    ['Tomorrow']
  );
  assert.deepEqual(
    getSchedulesForPeriod(schedules, now, 'Asia/Kolkata', 'week').map(item => item.title),
    ['Today', 'Tomorrow', 'Sunday']
  );
});

test('filters Tenrai broadcasts correctly in the Asia/Calcutta timezone', () => {
  const schedules = [{
    malId: 123,
    title: 'Broadcast',
    broadcast: { day: 'Thursday', time: '00:10', timezone: 'Asia/Calcutta' },
  }];
  const now = new Date('2026-10-21T18:00:00.000Z');

  assert.equal(getBroadcastSchedulesForPeriod(schedules, now, 'Asia/Calcutta', 'today').length, 0);
  assert.equal(getBroadcastSchedulesForPeriod(schedules, now, 'Asia/Calcutta', 'tomorrow')[0].calendarDate, '2026-10-22');
  assert.equal(getBroadcastSchedulesForPeriod(schedules, now, 'Asia/Calcutta', 'week').length, 1);
});
