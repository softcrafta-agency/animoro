import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAdminDocument } from './admin-auth-core.js';

test('admin document authorizes only an existing admin role', () => {
  assert.deepEqual(evaluateAdminDocument({ exists: true, role: 'admin' }), {
    authorized: true,
    adminDocumentExists: true,
    adminRoleIsAdmin: true,
    superAdmin: false,
    authorizationFailureReason: null,
  });
  assert.equal(evaluateAdminDocument({ exists: false, role: null }).authorizationFailureReason, 'admin_document_missing');
  assert.equal(evaluateAdminDocument({ exists: true, role: 'editor' }).authorizationFailureReason, 'admin_role_not_admin');
});

test('Firestore super-admin identities remain authorized without an admins document', () => {
  assert.equal(evaluateAdminDocument({
    exists: false,
    uid: 'X5WFM4C88cecVqry3wr4luIIVAv1',
  }).authorized, true);
  assert.equal(evaluateAdminDocument({
    exists: false,
    email: 'SOFTCRAFTA@gmail.com',
    emailVerified: true,
  }).authorized, true);
  assert.equal(evaluateAdminDocument({
    exists: false,
    email: 'softcrafta@gmail.com',
    emailVerified: false,
  }).authorized, false);
});
