export function evaluateAdminDocument({ exists, role }) {
  const adminRoleIsAdmin = exists && role === 'admin';
  return {
    authorized: adminRoleIsAdmin,
    adminDocumentExists: exists,
    adminRoleIsAdmin,
    authorizationFailureReason: adminRoleIsAdmin
      ? null
      : exists ? 'admin_role_not_admin' : 'admin_document_missing',
  };
}
