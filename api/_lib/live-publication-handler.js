import { getAdminServices } from './firebase-admin.js';
import { isServerDocumentAdmin, isServerSuperAdmin } from './admin-status.js';
import { executeLivePublicationOperation } from './live-publication.js';

export function createLivePublicationHandler({ getServices = getAdminServices } = {}) {
  return async function handler(req, res) {
    const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
    if (!match) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    let services;
    try {
      services = getServices();
    } catch {
      res.status(500).json({ error: 'Admin authentication is not configured on the server.' });
      return;
    }

    let decodedToken;
    try {
      decodedToken = await services.auth.verifyIdToken(match[1], true);
    } catch {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    let documentAdmin = false;
    try {
      documentAdmin = await isServerDocumentAdmin(services.firestore, decodedToken.uid);
    } catch {
      res.status(500).json({ error: 'Could not verify admin authorization.' });
      return;
    }
    if (!isServerSuperAdmin(decodedToken) && !documentAdmin) {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }

    const body = req.body || {};
    try {
      await executeLivePublicationOperation({
        firestore: services.firestore,
        principal: { admin: true, uid: decodedToken.uid, email: decodedToken.email || '' },
        collectionName: body.collectionName,
        id: body.id,
        operation: body.operation,
      });
      res.status(200).json({ ok: true });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Live publication operation failed.' });
    }
  };
}
