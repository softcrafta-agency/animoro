import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  fetchSignInMethodsForEmail,
  linkWithCredential,
  EmailAuthProvider,
} from 'firebase/auth';
import { app as firebaseApp, isConfigured } from './firebase-app-init.js';
import { auth } from './auth-init.js';
import { getCurrentUser } from './auth-session.js';
import { EXPECTED_FIREBASE_PROJECT_ID } from './firebase-config.js';
import { evaluateAdminDocument } from './admin-auth-core.js';

export { getCurrentUser, watchAuthState, logoutUser } from './auth-session.js';

async function getProfileFirestore() {
  const [{ doc, getDoc, getDocFromServer, setDoc, serverTimestamp }, { db }] = await Promise.all([
    import('firebase/firestore'),
    import('./firebase-init.js'),
  ]);
  return { doc, getDoc, getDocFromServer, setDoc, serverTimestamp, db };
}

export async function ensureUserRecord(user, overrides = {}) {
  if (!user || !isConfigured) return null;
  const { doc, setDoc, serverTimestamp, db } = await getProfileFirestore();
  if (!db) return null;
  const uid = user.uid;
  const userRef = doc(db, 'users', uid);
  const profile = {
    uid,
    email: user.email || '',
    displayName: user.displayName || overrides.displayName || user.email || 'Animoro User',
    photoURL: user.photoURL || overrides.photoURL || '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
  await setDoc(userRef, profile, { merge: true });
  return profile;
}

export async function registerWithEmail({ displayName, email, password }) {
  if (!isConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Add the VITE_FIREBASE_* values in your environment and redeploy.');
  }

  const trimmedEmail = String(email || '').trim();
  const trimmedName = String(displayName || '').trim();
  if (!trimmedEmail || !password) {
    throw new Error('Email and password are required.');
  }
  if (password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const credential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
  if (trimmedName) {
    await updateProfile(credential.user, { displayName: trimmedName });
  }
  await ensureUserRecord(credential.user, {
    displayName: trimmedName || credential.user.displayName || 'Animoro User',
    email: trimmedEmail,
    emailVerified: credential.user.emailVerified,
    authProvider: 'email-password',
  });

  if (!credential.user.emailVerified) {
    await sendEmailVerification(credential.user);
  }
  return credential.user;
}

export async function loginWithEmail(email, password) {
  if (!isConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Add the VITE_FIREBASE_* values in your environment and redeploy.');
  }

  const user = await signInWithEmailAndPassword(auth, String(email || '').trim(), password);
  return user.user;
}

export async function loginWithGoogle({ syncProfile = true } = {}) {
  if (!isConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Add the VITE_FIREBASE_* values in your environment and redeploy.');
  }

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  if (syncProfile) {
    try {
      await ensureUserRecord(result.user, {
        displayName: result.user.displayName || 'Animoro User',
        photoURL: result.user.photoURL || '',
        authProvider: 'google',
      });
    } catch (profileError) {
      console.warn('Could not sync user profile to Firestore:', profileError);
    }
  }
  return result.user;
}

export async function requestPasswordReset(email) {
  if (!isConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Add the VITE_FIREBASE_* values in your environment and redeploy.');
  }
  await sendPasswordResetEmail(auth, String(email || '').trim());
}

export async function sendVerificationEmail(user = getCurrentUser()) {
  if (!user) return null;
  if (user.emailVerified) return user;
  await sendEmailVerification(user);
  return user;
}

export async function updateUserProfile({ displayName, photoURL }) {
  const user = getCurrentUser();
  if (!user || !auth) return null;
  const profile = {};
  if (displayName !== undefined) profile.displayName = displayName;
  if (photoURL !== undefined) profile.photoURL = photoURL;
  if (Object.keys(profile).length) {
    await updateProfile(user, profile);
  }
  await ensureUserRecord(user, profile);
  return user;
}

export async function linkEmailPasswordAccount({ email, password, currentPassword }) {
  const user = getCurrentUser();
  if (!user || !auth) {
    throw new Error('You must be signed in before linking an email/password account.');
  }

  const credential = EmailAuthProvider.credential(email, currentPassword || password);
  try {
    await linkWithCredential(user, credential);
    return user;
  } catch (error) {
    if (error?.code === 'auth/provider-already-linked' || error?.code === 'auth/email-already-in-use') {
      throw new Error('This email is already associated with another sign-in method.');
    }
    throw error;
  }
}

export async function getSignInMethods(email) {
  if (!auth) return [];
  return fetchSignInMethodsForEmail(auth, String(email || '').trim());
}

export async function syncUserProfile(user = getCurrentUser()) {
  if (!user) return null;
  return ensureUserRecord(user, {
    displayName: user.displayName || 'Animoro User',
    photoURL: user.photoURL || '',
    email: user.email || '',
    authProvider: user.providerData?.[0]?.providerId || 'unknown',
  });
}

/**
 * Check if the given authenticated user is authorized as an administrator.
 * Access follows Firestore rules: an admin document or an existing super-admin identity.
 */
// Keep this list synchronized with the explicit UID allowlist in firestore.rules.
// These identities are authorized directly and do not depend on an admins/{uid}
// document being readable. All other administrators must have role == 'admin'
// in their own Firestore admin document.
const EXPLICIT_ADMIN_UIDS = new Set([
  'IzZqRLyH5BYCoCVJdYxkO4ADXzh2',
  'X5WFM4C88cecVqry3wr4luIIVAv1',
]);

async function getAdminAuthorizationStatus(user, { forceServerRead = false } = {}) {
  const firebaseProjectId = auth?.app?.options?.projectId || null;
  let diagnostic = {
    firebaseProjectId,
    firestoreProjectId: firebaseApp?.options?.projectId || null,
    authenticatedUid: user?.uid || null,
    adminDocumentExists: null,
    adminRoleIsAdmin: null,
    authorizationSource: null,
    authorizationFailureReason: null,
  };

  const deny = (authorizationFailureReason, error = null) => {
    console.warn('[admin-auth] Browser authorization check', {
      ...diagnostic,
      authorizationFailureReason,
      errorName: error?.name || null,
      errorCode: typeof error?.code === 'string' ? error.code : null,
      errorMessage: error?.message || (error ? String(error) : null),
    });
    if (error) console.error('[admin-auth] Authorization check exception:', error);
    return { ...diagnostic, authorized: false, authorizationFailureReason };
  };

  if (!user || !isConfigured || !auth) return deny('firebase_auth_unavailable');
  if (firebaseProjectId !== EXPECTED_FIREBASE_PROJECT_ID) {
    return deny('firebase_project_mismatch');
  }

  try {
    const { doc, getDoc, getDocFromServer, db } = await getProfileFirestore();
    if (!db) return deny('firestore_unavailable');

    const firestoreProjectId = db.app?.options?.projectId || firebaseApp?.options?.projectId || null;
    diagnostic = { ...diagnostic, firestoreProjectId };

    if (
      firestoreProjectId !== EXPECTED_FIREBASE_PROJECT_ID ||
      firestoreProjectId !== firebaseProjectId
    ) {
      return deny('firebase_project_mismatch');
    }

    // Explicit UID administrators must not be blocked by a missing or
    // temporarily unreadable admins/{uid} document.
    if (EXPLICIT_ADMIN_UIDS.has(user.uid)) {
      return {
        ...diagnostic,
        authorized: true,
        authorizationSource: 'explicit_uid',
        authorizationFailureReason: null,
      };
    }

    // Mirror the Firestore rule's verified-email path using a freshly
    // refreshed ID token, so the client and Security Rules agree.
    if (String(user.email || '').trim().toLowerCase() === 'softcrafta@gmail.com') {
      try {
        const tokenResult = await user.getIdTokenResult(true);
        const claims = tokenResult?.claims || {};
        const tokenEmail = String(claims.email || user.email || '').trim().toLowerCase();
        if (claims.email_verified === true && tokenEmail === 'softcrafta@gmail.com') {
          return {
            ...diagnostic,
            authorized: true,
            authorizationSource: 'verified_email',
            authorizationFailureReason: null,
          };
        }
      } catch (tokenError) {
        console.warn('[admin-auth] Could not refresh verified-email token; checking admin document instead.', {
          code: tokenError?.code || null,
          message: tokenError?.message || String(tokenError),
        });
      }
    }

    const getAdminDocument = forceServerRead ? getDocFromServer : getDoc;
    const adminDoc = await getAdminDocument(doc(db, 'admins', user.uid));
    const status = evaluateAdminDocument({
      exists: adminDoc.exists(),
      role: adminDoc.exists() ? adminDoc.data()?.role : null,
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
    });

    if (!status.authorized) {
      return deny(status.authorizationFailureReason);
    }

    return {
      ...diagnostic,
      ...status,
      authorizationSource: 'firestore_admin_document',
    };
  } catch (error) {
    const errorCode = typeof error?.code === 'string' ? error.code : 'unknown';
    return deny(`admin_document_read_failed:${errorCode}`, error);
  }
}

export async function verifyAdminStatus(user) {
  const status = await getAdminAuthorizationStatus(user);
  return status.authorized;
}

function adminAuthorizationError(user, status) {
  const uid = user.uid;
  if (status.authorizationFailureReason === 'admin_document_missing') {
    return new Error(`No admin document was found for Firebase UID ${uid} in project ${status.firebaseProjectId}.`);
  }
  if (status.authorizationFailureReason === 'admin_role_not_admin') {
    return new Error(`The admins/${uid} document exists in project ${status.firebaseProjectId}, but role is not 'admin'.`);
  }
  if (status.authorizationFailureReason === 'firebase_project_mismatch') {
    return new Error(`Admin login uses Auth project ${status.firebaseProjectId || 'unknown'} and Firestore project ${status.firestoreProjectId || 'unknown'}; both must be ${EXPECTED_FIREBASE_PROJECT_ID}.`);
  }
  return new Error(`Could not verify admin authorization for Firebase UID ${uid} in project ${status.firebaseProjectId || 'unknown'} (${status.authorizationFailureReason}).`);
}

/**
 * Protect admin pages by checking Firebase auth state.
 */
export function requireAdminAuth(onAuthorized = () => {}) {
  const isLoginPage = window.location.pathname.includes('admin-login.html');

  if (!isConfigured) {
    console.warn("Firebase not configured. Admin panel will operate in setup/guidance mode.");
    onAuthorized(null);
    return;
  }

  if (!auth) {
    if (!isLoginPage) {
      window.location.href = 'admin-login.html';
    }
    return;
  }

  onAuthStateChanged(auth, async (user) => {
    if (user) {
      const status = await getAdminAuthorizationStatus(user, { forceServerRead: true });
      if (status.authorized) {
        if (isLoginPage) {
          window.location.href = 'admin.html';
        } else {
          onAuthorized(user);
        }
      } else {
        console.warn("User signed in but not authorized as admin:", user.email);
        if (!isLoginPage) {
          alert(adminAuthorizationError(user, status).message);
          await signOut(auth);
          window.location.href = 'admin-login.html';
        }
      }
    } else {
      if (!isLoginPage) {
        window.location.href = 'admin-login.html';
      }
    }
  });
}

/**
 * Handle admin login form
 */
export async function loginAdmin(email, password) {
  if (!isConfigured || !auth) {
    throw new Error('Firebase is not configured yet. Add the VITE_FIREBASE_* values in your environment and redeploy.');
  }
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const status = await getAdminAuthorizationStatus(cred.user, { forceServerRead: true });
  if (!status.authorized) {
    await signOut(auth);
    throw adminAuthorizationError(cred.user, status);
  }
  return cred.user;
}


/**
 * Handle admin logout
 */
export async function logoutAdmin() {
  if (auth) {
    await signOut(auth);
  }
  window.location.href = 'admin-login.html';
}
