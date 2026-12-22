import { FIREBASE_PROJECT_ID, getAdminServices } from './firebase-admin.js';

function logAuthorizationDiagnostic({
  projectId = FIREBASE_PROJECT_ID,
  databaseId = '(default)',
  uid = null,
  adminDocumentExists = null,
  adminRoleIsAdmin = null,
  authorizationFailureReason = null,
}) {
  const diagnostic = {
    firebaseProjectId: projectId,
    firestoreDatabaseId: databaseId,
    authenticatedUid: uid,
    adminDocumentExists,
    adminRoleIsAdmin,
    authorizationFailureReason,
  };
  const log = authorizationFailureReason ? console.warn : console.info;
  log('[admin-auth] Authorization check', diagnostic);
}

export async function authorizeAdminRequest(req, getServices = getAdminServices) {
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!tokenMatch) {
    logAuthorizationDiagnostic({ authorizationFailureReason: 'missing_bearer_token' });
    return { authorized: false, status: 401, message: 'Authentication required.' };
  }

  let services;
  try {
    services = getServices();
  } catch {
    logAuthorizationDiagnostic({ authorizationFailureReason: 'admin_sdk_initialization_failed' });
    return { authorized: false, status: 500, message: 'Admin authentication is not configured on the server.' };
  }

  const projectId = services?.projectId || services?.auth?.app?.options?.projectId || null;
  const databaseId = services.databaseId || '(default)';
  if (projectId !== FIREBASE_PROJECT_ID) {
    logAuthorizationDiagnostic({
      projectId,
      databaseId,
      authorizationFailureReason: 'firebase_project_mismatch',
    });
    return { authorized: false, status: 500, message: 'Admin authentication is not configured for this project.' };
  }

  let decodedToken;
  try {
    decodedToken = await services.auth.verifyIdToken(tokenMatch[1], true);
  } catch {
    logAuthorizationDiagnostic({
      projectId,
      databaseId,
      authorizationFailureReason: 'invalid_or_revoked_firebase_token',
    });
    return { authorized: false, status: 401, message: 'Authentication required.' };
  }

  let adminDocument;
  try {
    adminDocument = await services.firestore.collection('admins').doc(decodedToken.uid).get();
  } catch {
    logAuthorizationDiagnostic({
      projectId,
      databaseId,
      uid: decodedToken.uid,
      authorizationFailureReason: 'admin_document_read_failed',
    });
    return { authorized: false, status: 500, message: 'Could not verify admin authorization.' };
  }

  const adminDocumentExists = adminDocument.exists;
  const adminRoleIsAdmin = adminDocumentExists && adminDocument.data()?.role === 'admin';
  if (!adminRoleIsAdmin) {
    logAuthorizationDiagnostic({
      projectId,
      databaseId,
      uid: decodedToken.uid,
      adminDocumentExists,
      adminRoleIsAdmin,
      authorizationFailureReason: adminDocumentExists ? 'admin_role_not_admin' : 'admin_document_missing',
    });
    return { authorized: false, status: 403, message: 'Admin access required.' };
  }

  logAuthorizationDiagnostic({
    projectId,
    databaseId,
    uid: decodedToken.uid,
    adminDocumentExists,
    adminRoleIsAdmin,
  });
  return { authorized: true, services, uid: decodedToken.uid, email: decodedToken.email || '' };
}
