import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getContactRetentionMetadata,
  isSafeToDeleteContact,
} from './retention-policy.js';

test('contact retention remains disabled when no valid period is configured', () => {
  assert.deepEqual(
    getContactRetentionMetadata(),
    {
      retentionPolicyVersion: '2026-12-31-v1',
      retentionStatus: 'disabled-unconfigured',
      deletionEligible: false,
      deleteAfter: null,
      auditStatus: 'retention-disabled',
    },
  );
});

test('contact deletion is eligible only after a configured policy period', () => {
  const metadata = getContactRetentionMetadata({
    now: new Date('2026-12-31T10:00:00.000Z'),
    retentionDays: 30,
  });
  assert.equal(metadata.retentionStatus, 'configured');
  assert.equal(metadata.deleteAfter, '2027-01-30T10:00:00.000Z');
  assert.equal(isSafeToDeleteContact({ ...metadata }, {
    now: new Date('2027-01-29T10:00:00.000Z'),
    retentionDays: 30,
  }), false);
  assert.equal(isSafeToDeleteContact({ ...metadata }, {
    now: new Date('2027-01-30T10:00:00.000Z'),
    retentionDays: 30,
  }), true);
});

test('contact deletion fails closed for malformed or disabled records', () => {
  assert.equal(isSafeToDeleteContact(null, { retentionDays: 30 }), false);
  assert.equal(isSafeToDeleteContact({
    retentionStatus: 'disabled-unconfigured',
    deletionEligible: false,
  }, { retentionDays: 30 }), false);
  assert.equal(isSafeToDeleteContact({
    retentionStatus: 'configured',
    deletionEligible: true,
    deleteAfter: 'not-a-date',
  }, { retentionDays: 30 }), false);
});
