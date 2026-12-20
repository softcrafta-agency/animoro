import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { executeLivePublicationOperation, sanitizeLiveProjection } from '../api/_lib/live-publication.js';

const app = getApps()[0] || initializeApp({ projectId: 'demo-animoro-live' });
const firestore = getFirestore(app);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function clearCollection(name) {
  const snapshot = await firestore.collection(name).limit(500).get();
  const batch = firestore.batch();
  snapshot.docs.forEach(doc => batch.delete(doc.ref));
  if (!snapshot.empty) await batch.commit();
}

for (const name of ['live_events', 'live_public_events', 'live_publication_audit']) {
  await clearCollection(name);
}

await firestore.collection('live_events').doc('approved').set({
  title: 'Approved Event',
  slug: 'approved-event',
  description: 'Public',
  privateMetadata: { secret: true },
  approval: { notes: 'private' },
  approvalStatus: 'approved',
});
await firestore.collection('live_events').doc('pending').set({
  title: 'Pending Event',
  slug: 'pending-event',
  approvalStatus: 'pending_approval',
});

await executeLivePublicationOperation({
  firestore,
  principal: { admin: true, uid: 'admin-1', email: 'admin@example.com' },
  collectionName: 'live_events',
  id: 'approved',
  operation: 'publish',
});

const projection = await firestore.collection('live_public_events').doc('approved').get();
assert(projection.exists, 'Approved canonical record did not create a projection.');
const projectionData = projection.data();
assert(projectionData.title === 'Approved Event', 'Projection title was not sanitized.');
assert(!('privateMetadata' in projectionData), 'Private metadata reached public projection.');
assert(!('approval' in projectionData), 'Internal approval reached public projection.');

let pendingFailed = false;
try {
  await executeLivePublicationOperation({
    firestore,
    principal: { admin: true, uid: 'admin-1' },
    collectionName: 'live_events',
    id: 'pending',
    operation: 'publish',
  });
} catch {
  pendingFailed = true;
}
assert(pendingFailed, 'Pending record was published.');

let unauthorizedFailed = false;
try {
  await executeLivePublicationOperation({
    firestore,
    principal: { admin: false, uid: 'unauthorized' },
    collectionName: 'live_events',
    id: 'approved',
    operation: 'publish',
  });
} catch {
  unauthorizedFailed = true;
}
assert(unauthorizedFailed, 'Unauthorized publish succeeded.');

await firestore.collection('live_events').doc('approved').set({ title: 'Updated Event' }, { merge: true });
await executeLivePublicationOperation({
  firestore,
  principal: { admin: true, uid: 'admin-1' },
  collectionName: 'live_events',
  id: 'approved',
  operation: 'update',
});
const updated = await firestore.collection('live_public_events').doc('approved').get();
assert(updated.data().title === 'Updated Event', 'Update did not replace projection.');

await executeLivePublicationOperation({
  firestore,
  principal: { admin: true, uid: 'admin-1' },
  collectionName: 'live_events',
  id: 'approved',
  operation: 'unpublish',
});
assert(!(await firestore.collection('live_public_events').doc('approved').get()).exists, 'Unpublish did not remove projection.');

const audit = await firestore.collection('live_publication_audit').get();
assert(audit.size >= 3, 'Publication audit trail was not written.');

console.log('Live publication workflow emulator tests passed.');
