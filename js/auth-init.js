import { getAuth } from 'firebase/auth';
import { app, isConfigured } from './firebase-app-init.js';

let authInstance = null;
if (isConfigured && app) {
  try {
    authInstance = getAuth(app);
  } catch (error) {
    console.error('Firebase Authentication initialization failed:', error);
  }
}

export const auth = authInstance;
