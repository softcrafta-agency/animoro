import test from 'node:test';
import assert from 'node:assert/strict';
import { auditImageAssetRecords } from './audit-image-rights.mjs';

test('flags image assets missing rights evidence', () => {
  const report = auditImageAssetRecords([
    { id: 'one', url: 'https://example.com/one.webp', fileName: 'one.webp' },
    { id: 'two', url: 'https://example.com/two.webp', commercialUseStatus: 'APPROVED', rightsHolder: 'Studio', licenseType: 'Licence', permissionEvidence: 'Evidence', sourceUrl: 'https://example.com/source' },
  ]);
  assert.equal(report.counts.UNKNOWN, 1);
  assert.equal(report.counts.APPROVED, 1);
  assert.ok(report.assets.UNKNOWN[0].issues.includes('MISSING_SOURCE_URL'));
  assert.ok(report.assets.UNKNOWN[0].issues.includes('MISSING_RIGHTS_HOLDER'));
});
