export const CONTACT_RETENTION_POLICY_VERSION = '2026-12-31-v1';

export function getContactRetentionMetadata({ now = new Date(), retentionDays = null } = {}) {
  const parsedDays = Number(retentionDays);
  const validDays = Number.isInteger(parsedDays) && parsedDays > 0
    ? parsedDays
    : null;

  if (!validDays) {
    return {
      retentionPolicyVersion: CONTACT_RETENTION_POLICY_VERSION,
      retentionStatus: 'disabled-unconfigured',
      deletionEligible: false,
      deleteAfter: null,
      auditStatus: 'retention-disabled',
    };
  }

  const timestamp = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(timestamp.getTime())) throw new TypeError('A valid retention base time is required.');

  return {
    retentionPolicyVersion: CONTACT_RETENTION_POLICY_VERSION,
    retentionStatus: 'configured',
    deletionEligible: true,
    deleteAfter: new Date(timestamp.getTime() + validDays * 24 * 60 * 60 * 1000).toISOString(),
    auditStatus: 'deletion-scheduled',
  };
}

export function isSafeToDeleteContact(contact, { now = new Date(), retentionDays = null } = {}) {
  if (!contact || typeof contact !== 'object') return false;
  if (!Number.isInteger(Number(retentionDays)) || Number(retentionDays) <= 0) return false;
  if (contact.retentionStatus !== 'configured') return false;
  if (contact.deletionEligible !== true) return false;
  if (!contact.deleteAfter) return false;

  const deleteAfter = new Date(contact.deleteAfter);
  const timestamp = now instanceof Date ? now : new Date(now);
  return !Number.isNaN(deleteAfter.getTime()) &&
    !Number.isNaN(timestamp.getTime()) &&
    timestamp >= deleteAfter;
}
