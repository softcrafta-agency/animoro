import { getAdminServices } from './firebase-admin.js';

const DEFAULT_SUPER_ADMIN_UIDS = ['X5WFM4C88cecVqry3wr4luIIVAv1'];
const DEFAULT_SUPER_ADMIN_EMAILS = ['softcrafta@gmail.com'];

function csv(value) {
  return String(value || '').split(',').map(item => item.trim()).filter(Boolean);
}

export function isServerSuperAdmin(decodedToken, env = process.env) {
  const configuredUids = csv(env.SUPER_ADMIN_UIDS);
  const configuredEmails = csv(env.SUPER_ADMIN_EMAILS);
  const superUids = [...DEFAULT_SUPER_ADMIN_UIDS, ...configuredUids];
  const superEmails = [...DEFAULT_SUPER_ADMIN_EMAILS, ...configuredEmails].map(email => email.toLowerCase());
  const email = String(decodedToken?.email || '').toLowerCase();
  return superUids.includes(decodedToken?.uid) ||
    (decodedToken?.email_verified === true && superEmails.includes(email));
}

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

    const isSuperAdmin = isServerSuperAdmin(decodedToken);

    let isDocumentAdmin = false;
    try {
      const adminDocument = await services.firestore.collection('admins').doc(decodedToken.uid).get();
      isDocumentAdmin = adminDocument.exists && adminDocument.data()?.role === 'admin';
    } catch {
      res.status(500).json({ authorized: false, message: 'Could not verify admin authorization.' });
      return;
    }

    res.status(isSuperAdmin || isDocumentAdmin ? 200 : 403).json({
      authorized: isSuperAdmin || isDocumentAdmin,
      role: isSuperAdmin || isDocumentAdmin ? 'admin' : null,
    });
  };
}
