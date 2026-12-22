import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAdminDocument } from './admin-auth-core.js';

test('admin document authorizes only an existing admin role', () => {
  assert.deepEqual(evaluateAdminDocument({ exists: true, role: 'admin' }), {
    authorized: true,
    adminDocumentExists: true,
    adminRoleIsAdmin: true,
    authorizationFailureReason: null,
  });
  assert.equal(evaluateAdminDocument({ exists: false, role: null }).authorizationFailureReason, 'admin_document_missing');
  assert.equal(evaluateAdminDocument({ exists: true, role: 'editor' }).authorizationFailureReason, 'admin_role_not_admin');
});
