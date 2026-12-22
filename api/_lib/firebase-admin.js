import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

export const FIREBASE_PROJECT_ID = 'animoro-b9268';
const FIRESTORE_DATABASE_ID = '(default)';
const FIREBASE_ADMIN_APP_NAME = 'animoro-admin';

let adminApp;

export function getAdminServices() {
  if (!adminApp) {
    const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!serviceAccountJson) {
      throw new Error('Firebase Admin is not configured.');
    }

    const serviceAccount = JSON.parse(serviceAccountJson);
    if (serviceAccount.project_id !== FIREBASE_PROJECT_ID) {
      console.error('[firebase-admin] Project configuration mismatch', {
        expectedProjectId: FIREBASE_PROJECT_ID,
        configuredProjectId: typeof serviceAccount.project_id === 'string' ? serviceAccount.project_id : null,
      });
      throw new Error('Firebase Admin service account project does not match the application project.');
    }
    if (typeof serviceAccount.private_key === 'string') {
      serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
    }

    const existingApp = getApps().find(app => app.name === FIREBASE_ADMIN_APP_NAME);
    if (existingApp && existingApp.options.projectId !== FIREBASE_PROJECT_ID) {
      console.error('[firebase-admin] Existing app project mismatch', {
        expectedProjectId: FIREBASE_PROJECT_ID,
        configuredProjectId: existingApp.options.projectId,
      });
      throw new Error('Existing Firebase Admin app is connected to a different project.');
    }
    adminApp = existingApp || initializeApp({
      credential: cert(serviceAccount),
      projectId: FIREBASE_PROJECT_ID,
    }, FIREBASE_ADMIN_APP_NAME);
  }

  return {
    auth: getAuth(adminApp),
    firestore: getFirestore(adminApp, FIRESTORE_DATABASE_ID),
    storage: getStorage(adminApp),
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIRESTORE_DATABASE_ID,
  };
}
