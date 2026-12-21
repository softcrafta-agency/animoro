import { initializeApp, getApps, getApp } from 'firebase/app';
import { getStorage } from 'firebase/storage';
import { firebaseConfig, getActiveFirebaseConfig, isConfigPlaceholder } from './firebase-config.js';

const config = getActiveFirebaseConfig();
export const isConfigured = !isConfigPlaceholder(config);

let appInstance = null;
if (isConfigured) {
  try {
    appInstance = getApps().length === 0 ? initializeApp(config) : getApp();
  } catch (error) {
    console.error('Firebase app initialization failed:', error);
  }
}

export const app = appInstance;
let storageInstance = null;
if (appInstance && firebaseConfig.storageBucket) {
  try {
    storageInstance = getStorage(appInstance, firebaseConfig.storageBucket);
  } catch (error) {
    console.error('Firebase Storage initialization failed:', error);
  }
}
export const storage = storageInstance;
