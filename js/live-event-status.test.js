import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveLiveEventStatus } from './live-event-status.js';

test('events without an end time complete after their start time', () => {
  const now = new Date('2027-01-02T12:00:00Z');
  assert.equal(deriveLiveEventStatus({ startAt: '2027-01-02T10:00:00Z' }, now), 'completed');
});

test('event status preserves upcoming, ongoing, explicit completion, cancellation and rescheduling', () => {
  const now = new Date('2027-01-02T12:00:00Z');
  assert.equal(deriveLiveEventStatus({ startAt: '2027-01-03T10:00:00Z' }, now), 'upcoming');
  assert.equal(deriveLiveEventStatus({
    startAt: '2027-01-02T10:00:00Z',
    endAt: '2027-01-02T14:00:00Z',
  }, now), 'ongoing');
  assert.equal(deriveLiveEventStatus({ status: 'completed' }, now), 'completed');
  assert.equal(deriveLiveEventStatus({
    startAt: '2027-01-03T10:00:00Z',
    status: 'completed',
  }, now), 'upcoming');
  assert.equal(deriveLiveEventStatus({ status: 'cancelled' }, now), 'cancelled');
  assert.equal(deriveLiveEventStatus({ status: 'rescheduled' }, now), 'rescheduled');
});

test('an event without verified schedule data is never marked ongoing', () => {
  const now = new Date('2027-01-02T12:00:00Z');
  assert.equal(deriveLiveEventStatus({
    startAt: '2027-01-02T10:00:00Z',
    endAt: '2027-01-02T14:00:00Z',
    verificationStatus: 'unverified',
  }, now), 'upcoming');
});
