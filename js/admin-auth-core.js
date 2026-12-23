export function evaluateAdminDocument({ exists, role, uid, email, emailVerified }) {
  const adminRoleIsAdmin = exists && role === 'admin';
  const superAdmin = uid === 'X5WFM4C88cecVqry3wr4luIIVAv1' ||
    (emailVerified === true && String(email || '').toLowerCase() === 'softcrafta@gmail.com');
  const authorized = adminRoleIsAdmin || superAdmin;
  return {
    authorized,
    adminDocumentExists: exists,
    adminRoleIsAdmin,
    superAdmin,
    authorizationFailureReason: authorized
      ? null
      : exists ? 'admin_role_not_admin' : 'admin_document_missing',
  };
}
