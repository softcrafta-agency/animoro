import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './auth-init.js';

export function getCurrentUser() {
  return auth?.currentUser || null;
}

export function watchAuthState(callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function logoutUser() {
  if (auth) await signOut(auth);
}
