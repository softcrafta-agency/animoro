import { getAdminServices } from './firebase-admin.js';

export async function isServerDocumentAdmin(firestore, uid) {
  const adminDocument = await firestore.collection('admins').doc(uid).get();
  return adminDocument.exists && adminDocument.data()?.role === 'admin';
}

export function createAdminStatusHandler({ getServices = getAdminServices } = {}) {
  return async function handler(req, res) {
    const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    if (!match) {
      res.status(401).json({ authorized: false, message: 'Authentication required.' });
      return;
    }

    let services;
    try {
      services = getServices();
    } catch {
      res.status(500).json({ authorized: false, message: 'Admin authentication is not configured on the server.' });
      return;
    }

    let decodedToken;
    try {
      decodedToken = await services.auth.verifyIdToken(match[1], true);
    } catch {
      res.status(401).json({ authorized: false, message: 'Authentication required.' });
      return;
    }

    let isDocumentAdmin = false;
    try {
      isDocumentAdmin = await isServerDocumentAdmin(services.firestore, decodedToken.uid);
    } catch {
      res.status(500).json({ authorized: false, message: 'Could not verify admin authorization.' });
      return;
    }

    res.status(isDocumentAdmin ? 200 : 403).json({
      authorized: isDocumentAdmin,
      role: isDocumentAdmin ? 'admin' : null,
    });
  };
}
