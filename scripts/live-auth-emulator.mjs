import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createLiveDiscoveryStatusHandler } from '../api/_lib/live-discovery-status.js';

const projectId = 'demo-animoro-live';
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
if (!authEmulatorHost || !firestoreEmulatorHost) {
  throw new Error('Live auth integration tests require the Firebase Auth and Firestore emulators.');
}

const app = initializeApp({ projectId }, `live-auth-test-${randomUUID()}`);
const auth = getAuth(app);
const firestore = getFirestore(app);
const authUrl = `http://${authEmulatorHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`;
const password = `Test-${randomUUID()}-Aa1!`;
const createdUids = [];

async function createTestUser(email) {
  const response = await fetch(authUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  const payload = await response.json();
  assert.equal(response.ok, true, 'Firebase Auth emulator could not create the test user.');
  assert.equal(typeof payload.localId, 'string', 'Auth emulator did not return a user ID.');
  assert.equal(typeof payload.idToken, 'string', 'Auth emulator did not return an ID token.');
  createdUids.push(payload.localId);
  return payload;
}

function response() {
  return {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    end(body) { this.body = JSON.parse(body); },
  };
}

try {
  const adminUser = await createTestUser(`live-admin-${randomUUID()}@example.test`);
  await firestore.collection('admins').doc(adminUser.localId).set({ role: 'admin' });
  const viewerUser = await createTestUser(`live-viewer-${randomUUID()}@example.test`);
  const handler = createLiveDiscoveryStatusHandler({ getServices: () => ({ auth, firestore }) });

  const allowed = response();
  await handler({
    method: 'GET',
    headers: { authorization: `Bearer ${adminUser.idToken}` },
  }, allowed);
  assert.equal(allowed.statusCode, 200, 'Admin ID token was not accepted for diagnostics.');
  assert.equal(allowed.body.status, 'never-run');

  const denied = response();
  await handler({
    method: 'GET',
    headers: { authorization: `Bearer ${viewerUser.idToken}` },
  }, denied);
  assert.equal(denied.statusCode, 403, 'Non-admin ID token was not denied.');

  const invalid = response();
  await handler({
    method: 'GET',
    headers: { authorization: 'Bearer invalid-emulator-token' },
  }, invalid);
  assert.equal(invalid.statusCode, 401, 'Invalid ID token was not rejected.');

  console.log('Live auth and diagnostics emulator checks passed for admin, non-admin, and invalid-token paths.');
} finally {
  const cleanupTasks = [];
  for (const uid of createdUids) {
    cleanupTasks.push(firestore.collection('admins').doc(uid).delete());
    cleanupTasks.push(auth.deleteUser(uid));
  }
  const cleanupResults = await Promise.allSettled(cleanupTasks);
  const cleanupFailures = cleanupResults
    .filter(result => result.status === 'rejected')
    .map(result => result.reason);
  try {
    await app.delete();
  } catch (error) {
    cleanupFailures.push(error);
  }
  if (cleanupFailures.length) {
    throw new AggregateError(cleanupFailures, 'Could not clean up Live auth emulator test records.');
  }
}
