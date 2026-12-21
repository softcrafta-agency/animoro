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

for (const name of [
  'live_events',
  'live_event_days',
  'live_event_stages',
  'live_event_programmes',
  'live_announcements',
  'live_event_streams',
  'live_public_events',
  'live_public_event_days',
  'live_public_event_stages',
  'live_public_event_programmes',
  'live_public_announcements',
  'live_public_event_streams',
  'live_publication_audit',
]) {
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

const managementRecords = [
  {
    collectionName: 'live_event_days',
    publicCollection: 'live_public_event_days',
    id: 'day-1',
    record: { eventId: 'approved', eventSlug: 'approved-event', title: 'Day 1', date: '2027-01-01', order: 0 },
    publicField: 'title',
  },
  {
    collectionName: 'live_event_stages',
    publicCollection: 'live_public_event_stages',
    id: 'stage-1',
    record: { eventId: 'approved', eventSlug: 'approved-event', dayId: 'day-1', name: 'Main Stage', order: 0 },
    publicField: 'name',
  },
  {
    collectionName: 'live_event_programmes',
    publicCollection: 'live_public_event_programmes',
    id: 'programme-1',
    record: { eventId: 'approved', eventSlug: 'approved-event', dayId: 'day-1', stageId: 'stage-1', title: 'Test programme', status: 'upcoming' },
    publicField: 'title',
  },
  {
    collectionName: 'live_announcements',
    publicCollection: 'live_public_announcements',
    id: 'announcement-1',
    record: { eventId: 'approved', eventSlug: 'approved-event', headline: 'Test announcement', content: 'Test-only emulator content' },
    publicField: 'headline',
  },
  {
    collectionName: 'live_event_streams',
    publicCollection: 'live_public_event_streams',
    id: 'stream-1',
    record: { eventId: 'approved', eventSlug: 'approved-event', title: 'Official replay', url: 'https://example.test/replay', type: 'youtube', primary: true },
    publicField: 'title',
  },
];

for (const item of managementRecords) {
  await firestore.collection(item.collectionName).doc(item.id).set({
    ...item.record,
    privateMetadata: { testOnly: true },
    approvalStatus: 'approved',
  });
  await executeLivePublicationOperation({
    firestore,
    principal: { admin: true, uid: 'admin-1' },
    collectionName: item.collectionName,
    id: item.id,
    operation: 'publish',
  });
  const projection = await firestore.collection(item.publicCollection).doc(item.id).get();
  assert(projection.exists, `${item.collectionName} did not create its public projection.`);
  assert(projection.data()[item.publicField] === item.record[item.publicField], `${item.collectionName} projection omitted its public content.`);
  assert(!('privateMetadata' in projection.data()), `${item.collectionName} leaked private metadata.`);
}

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
