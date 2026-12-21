import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDocFromServer
} from 'firebase/firestore';
import { firebaseConfig } from './firebase-config.js';
import { app, isConfigured } from './firebase-app-init.js';

let dbInstance = null;
let analyticsInstancePromise = null;

if (isConfigured && app) {
  try {
    try {
      dbInstance = initializeFirestore(app, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager()
        })
      });
    } catch (cacheError) {
      console.warn('Persistent Firestore cache unavailable; using the default cache.', cacheError);
      dbInstance = getFirestore(app);
    }
  } catch (err) {
    console.error('Firestore initialization failed:', err);
  }
} else {
  console.info('Animoro: Firebase has not been configured with VITE_FIREBASE_* environment variables.');
}

export { app, isConfigured, storage } from './firebase-app-init.js';
export const db = dbInstance;
export const analyticsReady = initializeAnalytics();

async function initializeAnalytics() {
  if (!app || !firebaseConfig.measurementId) return null;
  if (!analyticsInstancePromise) {
    analyticsInstancePromise = import('firebase/analytics')
      .then(({ getAnalytics, isSupported }) => isSupported()
        .then(supported => supported ? getAnalytics(app) : null))
      .catch(() => {
        console.warn('Firebase Analytics is unavailable in this browser.');
        return null;
      });
  }
  return analyticsInstancePromise;
}

function safeFirestorePath(path) {
  if (typeof path !== 'string') return '';
  return path.split('/').map((segment, index) => index % 2 ? '[document]' : segment).join('/');
}

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    errorCode: typeof error?.code === 'string' ? error.code : 'unknown',
    operationType,
    path: safeFirestorePath(path),
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  return errInfo;
}

export async function testConnection() {
  if (!db) {
    return { success: false, message: 'Firebase is not configured yet with valid environment variables.' };
  }

  try {
    await getDocFromServer(doc(db, 'posts', 'connection-check'));
    return { success: true, message: 'Connected to Cloud Firestore successfully.' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      return { success: false, message: 'Firebase client is offline. Check your internet connection or Firebase setup.' };
    }
    if (msg.includes('permission-denied') || msg.includes('not-found')) {
      return { success: true, message: 'Connected to Firebase project (Rules active).' };
    }
    return { success: false, message: msg };
  }
}
