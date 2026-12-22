import { Timestamp } from 'firebase-admin/firestore';
import { getAdminServices } from './firebase-admin.js';
import { isServerDocumentAdmin, isServerSuperAdmin } from './admin-status.js';
import { validateOfficialSourcePolicy, validateResolvedOfficialSource } from './live-official-source-policy.js';
import { safeFetchOfficialSource } from './live-safe-fetch.js';

const COLLECTION = 'live_official_sources';
const TRANSITIONS = {
  pending: ['verified', 'rejected', 'disabled'],
  verified: ['disabled', 'rejected'],
  disabled: ['verified', 'rejected', 'pending'],
  rejected: ['pending', 'disabled'],
};

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  res.setHeader?.('Cache-Control', 'no-store');
  if (typeof res.status === 'function') return res.status(status).json(payload);
  return res.end(JSON.stringify(payload));
}

function cleanSourceBody(body) {
  return {
    name: body.name,
    url: body.url,
    officialWebsite: body.officialWebsite,
    allowedHosts: body.allowedHosts,
    kind: body.kind,
    method: body.method,
    feedHosts: body.feedHosts,
    apiHosts: body.apiHosts,
    timezone: body.timezone,
  };
}

function publicSource(source) {
  return source;
}

export function createLiveSourceManagementHandler({ getServices = getAdminServices } = {}) {
  return async function handler(req, res) {
    const match = /^Bearer\s+(.+)$/i.exec(req.headers?.authorization || '');
    if (!match) return sendJson(res, 401, { error: 'Authentication required.' });
    let services;
    try { services = getServices(); } catch {
      return sendJson(res, 500, { error: 'Admin authentication is not configured on the server.' });
    }
    let principal;
    try { principal = await services.auth.verifyIdToken(match[1], true); } catch {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }
    let documentAdmin = false;
    try { documentAdmin = await isServerDocumentAdmin(services.firestore, principal.uid); } catch {
      return sendJson(res, 500, { error: 'Could not verify admin authorization.' });
    }
    if (!isServerSuperAdmin(principal) && !documentAdmin) return sendJson(res, 403, { error: 'Admin access required.' });

    const operation = String(req.query?.sourceOperation || req.body?.operation || 'list');
    const now = Timestamp.now();
    try {
      if (operation === 'list') {
        const snapshot = await services.firestore.collection(COLLECTION).orderBy('updatedAt', 'desc').get();
        return sendJson(res, 200, { sources: snapshot.docs.map(doc => publicSource({ id: doc.id, ...doc.data() })) });
      }
      if (operation === 'get') {
        const id = String(req.query?.id || req.body?.id || '');
        if (!id) return sendJson(res, 400, { error: 'Source ID is required.' });
        const snapshot = await services.firestore.collection(COLLECTION).doc(id).get();
        if (!snapshot.exists) return sendJson(res, 404, { error: 'Source not found.' });
        return sendJson(res, 200, { source: publicSource({ id: snapshot.id, ...snapshot.data() }) });
      }
      if (operation === 'create') {
        const body = cleanSourceBody(req.body || {});
        const id = String(req.body?.id || '').trim();
        if (!id || !/^[-a-zA-Z0-9_]{1,100}$/.test(id)) return sendJson(res, 400, { error: 'Valid source ID is required.' });
        const source = { id, ...body, lifecycle: 'pending', enabled: false, verified: false, verificationStatus: 'pending' };
        const policy = validateOfficialSourcePolicy(source);
        if (!policy.valid) return sendJson(res, 400, { error: 'Official source is invalid.', details: policy.errors });
        const ref = services.firestore.collection(COLLECTION).doc(id);
        if ((await ref.get()).exists) return sendJson(res, 409, { error: 'Source ID already exists.' });
        await ref.set({
          name: body.name,
          url: body.url,
          officialWebsite: body.officialWebsite,
          allowedHosts: body.allowedHosts,
          officialHosts: body.allowedHosts,
          kind: body.kind || 'other',
          method: body.method || 'website',
          feedHosts: body.feedHosts || body.allowedHosts,
          apiHosts: body.apiHosts || body.allowedHosts,
          timezone: body.timezone || '',
          lifecycle: 'pending',
          enabled: false,
          verified: false,
          verificationStatus: 'pending',
          createdAt: now,
          updatedAt: now,
          audit: [{ action: 'create', uid: principal.uid, at: now }],
        });
        return sendJson(res, 201, { ok: true, id });
      }
      const id = String(req.body?.id || req.query?.id || '');
      if (!id) return sendJson(res, 400, { error: 'Source ID is required.' });
      const ref = services.firestore.collection(COLLECTION).doc(id);
      const snapshot = await ref.get();
      if (!snapshot.exists) return sendJson(res, 404, { error: 'Source not found.' });
      const existing = snapshot.data() || {};
      if (operation === 'update') {
        const patch = cleanSourceBody(req.body?.patch || {});
        const permitted = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
        const candidate = { id, ...existing, ...permitted };
        const policy = validateOfficialSourcePolicy(candidate);
        if (!policy.valid) return sendJson(res, 400, { error: 'Official source is invalid.', details: policy.errors });
        await ref.set({ ...permitted, updatedAt: now, audit: [...(Array.isArray(existing.audit) ? existing.audit : []), { action: 'update', uid: principal.uid, at: now }] }, { merge: true });
        return sendJson(res, 200, { ok: true });
      }
      if (operation === 'enable' || operation === 'disable') {
        if (operation === 'enable' && existing.lifecycle !== 'verified') return sendJson(res, 409, { error: 'Only verified sources can be enabled.' });
        await ref.set({
          enabled: operation === 'enable',
          updatedAt: now,
          audit: [...(Array.isArray(existing.audit) ? existing.audit : []), { action: operation, uid: principal.uid, at: now }],
        }, { merge: true });
        return sendJson(res, 200, { ok: true });
      }
      if (operation === 'reject') {
        if (!TRANSITIONS[existing.lifecycle]?.includes('rejected')) return sendJson(res, 409, { error: 'Invalid lifecycle transition.' });
        await ref.set({ lifecycle: 'rejected', enabled: false, verified: false, verificationStatus: 'rejected', updatedAt: now, audit: [...(Array.isArray(existing.audit) ? existing.audit : []), { action: 'reject', uid: principal.uid, at: now }] }, { merge: true });
        return sendJson(res, 200, { ok: true });
      }
      if (operation === 'verify') {
        const candidate = { id, ...existing, lifecycle: 'verified', enabled: false, verified: true, verificationStatus: 'verified' };
        const resolved = await validateResolvedOfficialSource(candidate);
        if (!resolved.valid) return sendJson(res, 400, { error: 'Server-side source verification failed.', details: resolved.errors });
        let response;
        try {
          response = await safeFetchOfficialSource(candidate.url, {
            allowedHosts: candidate.allowedHosts || candidate.officialHosts,
            allowedContentTypes: ['text/html', 'application/xhtml+xml', 'application/json', 'application/xml', 'text/xml', 'application/rss+xml', 'application/atom+xml'],
          });
        } catch {
          return sendJson(res, 400, { error: 'Source could not be safely retrieved for verification.' });
        }
        if (!response.body) return sendJson(res, 400, { error: 'Source verification returned no content.' });
        await ref.set({
          lifecycle: 'verified',
          enabled: existing.enabled === true,
          verified: true,
          verificationStatus: 'verified',
          verification: { method: 'server-safe-fetch', checkedAt: now, principalUid: principal.uid },
          updatedAt: now,
          audit: [...(Array.isArray(existing.audit) ? existing.audit : []), { action: 'verify', uid: principal.uid, at: now }],
        }, { merge: true });
        return sendJson(res, 200, { ok: true });
      }
      if (operation === 'archive') {
        await ref.set({ lifecycle: 'disabled', enabled: false, archivedAt: now, updatedAt: now, audit: [...(Array.isArray(existing.audit) ? existing.audit : []), { action: 'archive', uid: principal.uid, at: now }] }, { merge: true });
        return sendJson(res, 200, { ok: true });
      }
      return sendJson(res, 400, { error: 'Unsupported source operation.' });
    } catch (error) {
      return sendJson(res, 500, { error: 'Official-source operation failed.' });
    }
  };
}
