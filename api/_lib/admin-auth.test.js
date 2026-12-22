import assert from 'node:assert/strict';
import test from 'node:test';
import { authorizeAdminRequest } from './admin-auth.js';
import { getAdminServices } from './firebase-admin.js';

const ADMIN_UID = 'IzZqRLyH5BYCoCVJdYxkO4ADXzh2';

function request(authorization = 'Bearer valid-token') {
  return { headers: { authorization } };
}

function servicesWithDocument({ exists = true, role = 'admin' } = {}) {
  return {
    projectId: 'animoro-b9268',
    databaseId: '(default)',
    auth: {
      async verifyIdToken(token, checkRevoked) {
        assert.equal(token, 'valid-token');
        assert.equal(checkRevoked, true);
        return { uid: ADMIN_UID };
      },
    },
    firestore: {
      collection(name) {
        assert.equal(name, 'admins');
        return {
          doc(uid) {
            assert.equal(uid, ADMIN_UID);
            return {
              async get() {
                return { exists, data: () => ({ role }) };
              },
            };
          },
        };
      },
    },
  };
}

test('admin authorization grants the matching UID with an admin role', async () => {
  const allowed = await authorizeAdminRequest(request(), () => servicesWithDocument());
  assert.equal(allowed.authorized, true);
  assert.equal(allowed.uid, ADMIN_UID);
});

test('admin authorization requires a bearer token', async () => {
  const missing = await authorizeAdminRequest(request(''), () => servicesWithDocument());
  assert.deepEqual([missing.authorized, missing.status], [false, 401]);
});

test('admin authorization denies a missing document', async () => {
  const denied = await authorizeAdminRequest(request(), () => servicesWithDocument({ exists: false }));
  assert.deepEqual([denied.authorized, denied.status], [false, 403]);
});

test('admin authorization denies a document with a non-admin role', async () => {
  const denied = await authorizeAdminRequest(request(), () => servicesWithDocument({ role: 'editor' }));
  assert.deepEqual([denied.authorized, denied.status], [false, 403]);
});

test('admin authorization rejects invalid tokens without revealing verification details', async () => {
  const result = await authorizeAdminRequest(request(), () => ({
    projectId: 'animoro-b9268',
    auth: { async verifyIdToken() { throw new Error('private verification detail'); } },
    firestore: {},
  }));
  assert.equal(result.status, 401);
  assert.equal(result.message, 'Authentication required.');
});

test('admin authorization checks for revoked tokens', async () => {
  const services = servicesWithDocument();
  services.auth.verifyIdToken = async (_token, checkRevoked) => {
    assert.equal(checkRevoked, true);
    throw new Error('revoked');
  };
  const result = await authorizeAdminRequest(request(), () => services);
  assert.equal(result.status, 401);
});

test('admin authorization reports Admin SDK initialization failures', async () => {
  const result = await authorizeAdminRequest(request(), () => {
    throw new Error('initialization failed');
  });
  assert.equal(result.status, 500);
  assert.equal(result.message, 'Admin authentication is not configured on the server.');
});

test('admin authorization rejects an Admin SDK configured for another project', async () => {
  const services = servicesWithDocument();
  services.projectId = 'another-firebase-project';
  let tokenVerified = false;
  services.auth.verifyIdToken = async () => {
    tokenVerified = true;
    return { uid: ADMIN_UID };
  };
  const result = await authorizeAdminRequest(request(), () => services);
  assert.equal(result.status, 500);
  assert.equal(tokenVerified, false);
});

test('Firebase Admin rejects service-account JSON from another project', () => {
  const previousCredential = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ project_id: 'another-firebase-project' });
  try {
    assert.throws(getAdminServices, /does not match the application project/);
  } finally {
    if (previousCredential === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = previousCredential;
  }
});
