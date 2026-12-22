import { getAdminServices } from './firebase-admin.js';
import { isServerDocumentAdmin, isServerSuperAdmin } from './admin-status.js';
import { executeLivePublicationOperation } from './live-publication.js';

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  res.setHeader?.('Cache-Control', 'no-store');
  if (typeof res.status === 'function') return res.status(status).json(payload);
  return res.end(JSON.stringify(payload));
}

export function createLiveReviewHandler({ getServices = getAdminServices } = {}) {
  return async function handler(req, res) {
    const match = /^Bearer\s+(.+)$/i.exec(req.headers?.authorization || '');
    if (!match) return send(res, 401, { error: 'Authentication required.' });
    let services;
    try { services = getServices(); } catch {
      return send(res, 500, { error: 'Admin authentication is not configured on the server.' });
    }
    let principal;
    try { principal = await services.auth.verifyIdToken(match[1], true); } catch {
      return send(res, 401, { error: 'Authentication required.' });
    }
    let documentAdmin = false;
    try { documentAdmin = await isServerDocumentAdmin(services.firestore, principal.uid); } catch {
      return send(res, 500, { error: 'Could not verify admin authorization.' });
    }
    if (!isServerSuperAdmin(principal) && !documentAdmin) return send(res, 403, { error: 'Admin access required.' });

    const body = req.body || {};
    const operation = String(body.operation || 'list');
    try {
      if (operation === 'list') {
        const snapshot = await services.firestore.collection('live_discovery_pending').get();
        return send(res, 200, { records: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) });
      }
      const id = String(body.id || '');
      if (!id) return send(res, 400, { error: 'Pending record ID is required.' });
      const pendingRef = services.firestore.collection('live_discovery_pending').doc(id);
      const pending = await pendingRef.get();
      if (!pending.exists) return send(res, 404, { error: 'Pending record not found.' });
      const record = pending.data() || {};
      if (operation === 'reject') {
        await pendingRef.set({
          reviewStatus: 'rejected',
          rejectedBy: principal.uid,
          rejectedAt: new Date(),
          updatedAt: new Date(),
        }, { merge: true });
        return send(res, 200, { ok: true });
      }
      if (operation !== 'approve' && operation !== 'publish') return send(res, 400, { error: 'Unsupported review operation.' });

      const type = record.type;
      const collectionName = type === 'event' ? 'live_events' : 'live_announcements';
      const canonicalId = record.id || id;
      const canonicalRef = services.firestore.collection(collectionName).doc(canonicalId);
      const existing = await canonicalRef.get();
      if (!existing.exists) {
        const canonical = { ...record };
        delete canonical.mutableSource;
        delete canonical.sourceId;
        delete canonical.type;
        delete canonical.reviewStatus;
        canonical.discoveryMethod = 'official';
        canonical.publicationStatus = 'draft';
        canonical.visibility = 'private';
        canonical.approvalStatus = 'approved';
        canonical.approvedBy = principal.uid;
        canonical.approvedAt = new Date();
        await canonicalRef.set(canonical);
      } else {
        await canonicalRef.set({ approvalStatus: 'approved', approvedBy: principal.uid, approvedAt: new Date() }, { merge: true });
      }
      await pendingRef.set({
        reviewStatus: operation === 'publish' ? 'published' : 'approved',
        approvedBy: principal.uid,
        approvedAt: new Date(),
        updatedAt: new Date(),
      }, { merge: true });
      if (operation === 'publish') {
        await executeLivePublicationOperation({
          firestore: services.firestore,
          principal: { admin: true, uid: principal.uid, email: principal.email || '' },
          collectionName,
          id: canonicalId,
          operation: 'publish',
        });
      }
      return send(res, 200, { ok: true });
    } catch {
      return send(res, 500, { error: 'Pending review operation failed.' });
    }
  };
}
