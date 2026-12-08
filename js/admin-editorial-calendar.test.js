import assert from 'node:assert/strict';
import test from 'node:test';
import { getCalendarDays, getEditorialDate } from './admin-editorial-calendar.js';

test('monthly calendar creates complete Sunday-first weeks', () => {
  const days = getCalendarDays('month', new Date(2026, 1, 15));

  assert.equal(days.length, 28);
  assert.equal(days[0].getDay(), 0);
  assert.equal(days[0].getDate(), 1);
  assert.equal(days[days.length - 1].getDate(), 28);
});

test('weekly calendar spans seven days from Sunday', () => {
  const days = getCalendarDays('week', new Date(2026, 5, 17));

  assert.equal(days.length, 7);
  assert.equal(days[0].getDay(), 0);
  assert.equal(days[6].getDay(), 6);
});

test('published articles use publication dates and drafts use creation dates', () => {
  const createdAt = new Date(2026, 0, 3);
  const publishedAt = new Date(2026, 0, 8);

  assert.equal(getEditorialDate({ status: 'published', createdAt, publishedAt }).getTime(), publishedAt.getTime());
  assert.equal(getEditorialDate({ status: 'draft', createdAt, publishedAt }).getTime(), createdAt.getTime());
  assert.equal(getEditorialDate({ status: 'draft', createdAt: 'invalid' }), null);
});
