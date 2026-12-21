import { readFile } from 'node:fs/promises';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';
import { doc, setDoc } from 'firebase/firestore';

const projectId = 'demo-animoro-live';
const storageRules = await readFile(new URL('../storage.rules', import.meta.url), 'utf8');
const firestoreRules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
const testEnv = await initializeTestEnvironment({
  projectId,
  firestore: { rules: firestoreRules },
  storage: { rules: storageRules },
});

const bytes = new Uint8Array([0, 1, 2, 3]);
const metadata = { contentType: 'image/png' };

try {
  await testEnv.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'admins', 'document-admin'), { role: 'admin' });
  });

  const publicStorage = testEnv.unauthenticatedContext().storage();
  await assertFails(uploadBytes(ref(publicStorage, 'images/covers/public-write.png'), bytes, metadata));
  const documentAdminStorage = testEnv.authenticatedContext('document-admin').storage();
  await assertSucceeds(uploadBytes(
    ref(documentAdminStorage, 'images/covers/public-read.png'),
    bytes,
    metadata,
  ));
  await assertSucceeds(getBytes(ref(publicStorage, 'images/covers/public-read.png')));
  await assertFails(deleteObject(ref(documentAdminStorage, 'images/covers/public-read.png')));

  const normalStorage = testEnv.authenticatedContext('normal-user').storage();
  await assertFails(uploadBytes(
    ref(normalStorage, 'images/covers/normal.png'),
    bytes,
    metadata,
  ));

  await assertSucceeds(uploadBytes(
    ref(documentAdminStorage, 'images/covers/document-admin.png'),
    bytes,
    metadata,
  ));

  const verifiedSuperAdminStorage = testEnv.authenticatedContext('verified-super-admin', {
    email: 'softcrafta@gmail.com',
    email_verified: true,
  }).storage();
  await assertSucceeds(uploadBytes(
    ref(verifiedSuperAdminStorage, 'images/covers/verified-super-admin.png'),
    bytes,
    metadata,
  ));

  const uidSuperAdminStorage = testEnv.authenticatedContext(
    'X5WFM4C88cecVqry3wr4luIIVAv1',
    { email: 'other@example.test', email_verified: false },
  ).storage();
  await assertSucceeds(uploadBytes(
    ref(uidSuperAdminStorage, 'images/covers/uid-super-admin.png'),
    bytes,
    metadata,
  ));

  const unverifiedSuperAdminStorage = testEnv.authenticatedContext('unverified-super-admin', {
    email: 'softcrafta@gmail.com',
    email_verified: false,
  }).storage();
  await assertFails(uploadBytes(
    ref(unverifiedSuperAdminStorage, 'images/covers/unverified-super-admin.png'),
    bytes,
    metadata,
  ));

  for (const kind of ['covers', 'articles', 'upcoming']) {
    const adminStorage = testEnv.authenticatedContext('document-admin').storage();
    await assertSucceeds(uploadBytes(
      ref(adminStorage, `images/${kind}/allowed.png`),
      bytes,
      metadata,
    ));
  }

  await assertFails(uploadBytes(
    ref(documentAdminStorage, 'images/other/denied.png'),
    bytes,
    metadata,
  ));
  await assertFails(uploadBytes(
    ref(documentAdminStorage, 'images/covers/deleted.png'),
    new Uint8Array(4 * 1024 * 1024),
    { contentType: 'image/png' },
  ));

  console.log('Firebase Storage rules emulator tests passed.');
} finally {
  await testEnv.cleanup();
}
