import { readFile } from 'node:fs/promises';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  deleteDoc,
} from 'firebase/firestore';

const projectId = 'demo-animoro-live';
const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const testEnv = await initializeTestEnvironment({
  projectId,
  firestore: { rules },
});

try {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'admins', 'admin-user'), { role: 'admin' });
  });

  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, 'live_public_events', 'published'), {
      title: 'Published', publicationStatus: 'published', visibility: 'public', verificationStatus: 'verified',
    });
    await setDoc(doc(db, 'live_public_events', 'legacy-published'), {
      title: 'Legacy published', publicationStatus: 'published', visibility: 'public',
    });
    await setDoc(doc(db, 'live_public_events', 'draft'), {
      title: 'Draft', publicationStatus: 'draft', visibility: 'public',
    });
    await setDoc(doc(db, 'live_public_events', 'pending'), {
      title: 'Pending', publicationStatus: 'pending_approval', visibility: 'public',
    });
    await setDoc(doc(db, 'live_public_events', 'private'), {
      title: 'Private', publicationStatus: 'published', visibility: 'private',
    });
    await setDoc(doc(db, 'live_public_events', 'unverified'), {
      title: 'Unverified', publicationStatus: 'published', visibility: 'public', verificationStatus: 'unverified',
    });
    await setDoc(doc(db, 'live_events', 'canonical'), {
      title: 'Canonical', publicationStatus: 'published', visibility: 'public',
    });
    await setDoc(doc(db, 'liveEvents', 'legacy'), { title: 'Legacy' });
    await setDoc(doc(db, 'news_articles', 'news'), { title: 'News' });
  });

  const publicDb = testEnv.unauthenticatedContext().firestore();
  await assertSucceeds(getDoc(doc(publicDb, 'live_public_events', 'published')));
  await assertSucceeds(getDoc(doc(publicDb, 'live_public_events', 'legacy-published')));
  await assertFails(getDoc(doc(publicDb, 'live_public_events', 'draft')));
  await assertFails(getDoc(doc(publicDb, 'live_public_events', 'pending')));
  await assertFails(getDoc(doc(publicDb, 'live_public_events', 'private')));
  await assertFails(getDoc(doc(publicDb, 'live_public_events', 'unverified')));
  await assertFails(getDoc(doc(publicDb, 'live_events', 'canonical')));
  await assertFails(getDoc(doc(publicDb, 'liveEvents', 'legacy')));
  await assertFails(getDoc(doc(publicDb, 'news_articles', 'news')));
  await assertFails(getDocs(collection(publicDb, 'live_discovery_state')));
  await assertFails(getDocs(collection(publicDb, 'live_source_state')));
  await assertFails(getDocs(collection(publicDb, 'live_discovery_runs')));

  const publicQuery = query(
    collection(publicDb, 'live_public_events'),
    where('publicationStatus', '==', 'published'),
    where('visibility', '==', 'public'),
    where('verificationStatus', 'in', ['verified', 'admin_verified']),
  );
  const publicSnapshot = await assertSucceeds(getDocs(publicQuery));
  if (publicSnapshot.docs.length !== 1) {
    throw new Error(`Expected 1 public projection document, received ${publicSnapshot.docs.length}`);
  }

  const adminDb = testEnv.authenticatedContext('admin-user').firestore();
  await assertSucceeds(setDoc(doc(adminDb, 'live_events', 'admin-created'), {
    title: 'Admin', publicationStatus: 'published', visibility: 'public',
  }));
  await assertSucceeds(updateDoc(doc(adminDb, 'live_events', 'admin-created'), { title: 'Updated' }));
  await assertSucceeds(deleteDoc(doc(adminDb, 'live_events', 'admin-created')));
  await assertFails(setDoc(doc(adminDb, 'live_public_events', 'admin-projection'), {
    title: 'Projection', publicationStatus: 'published', visibility: 'public',
  }));

  const verifiedEmailAdminDb = testEnv.authenticatedContext('verified-email-admin', {
    email: 'softcrafta@gmail.com',
    email_verified: true,
  }).firestore();
  await assertSucceeds(setDoc(doc(verifiedEmailAdminDb, 'live_events', 'verified-email-admin'), {
    title: 'Verified email admin',
  }));
  const unverifiedEmailDb = testEnv.authenticatedContext('unverified-email-admin', {
    email: 'softcrafta@gmail.com',
    email_verified: false,
  }).firestore();
  await assertFails(setDoc(doc(unverifiedEmailDb, 'live_events', 'unverified-email-admin'), {
    title: 'Unverified email is not an admin',
  }));

  const unauthorizedDb = testEnv.authenticatedContext('unauthorized-user').firestore();
  await assertFails(setDoc(doc(unauthorizedDb, 'live_events', 'unauthorized'), {
    title: 'Unauthorized', publicationStatus: 'published', visibility: 'public',
  }));
  await assertFails(setDoc(doc(unauthorizedDb, 'live_public_events', 'unauthorized'), {
    title: 'Unauthorized', publicationStatus: 'published', visibility: 'public',
  }));

  console.log('Firestore Live rules emulator tests passed.');
} finally {
  await testEnv.cleanup();
}
