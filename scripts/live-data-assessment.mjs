import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { LIVE_COLLECTIONS, containsPrivateLiveMetadata } from '../api/_lib/live-publication.js';

const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
if (!serviceAccountJson) {
  console.log(JSON.stringify({ status: 'not_run', reason: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured.' }, null, 2));
  process.exit(0);
}

const serviceAccount = JSON.parse(serviceAccountJson);
const app = getApps()[0] || initializeApp({ credential: cert(serviceAccount) });
const firestore = getFirestore(app);

const report = { canonical: {}, legacy: {}, generatedAt: new Date().toISOString() };
const requiredFields = Object.fromEntries(Object.entries(LIVE_COLLECTIONS).map(([name, config]) => [name, config.required]));

async function assessCollection(name) {
  const snapshot = await firestore.collection(name).get();
  const result = { total: snapshot.size, eligible: 0, missingPublicationFields: 0, containingPrivateMetadata: 0, manualReview: 0 };
  snapshot.forEach(doc => {
    const data = doc.data() || {};
    const missingPublication = data.publicationStatus === undefined || data.visibility === undefined;
    const privateMetadata = containsPrivateLiveMetadata(data);
    const missingRequired = (requiredFields[name] || []).some(field => !data[field]);
    if (missingPublication) result.missingPublicationFields += 1;
    if (privateMetadata) result.containingPrivateMetadata += 1;
    if (missingRequired || privateMetadata) result.manualReview += 1;
    if (!missingPublication && !privateMetadata && !missingRequired && data.approvalStatus === 'approved') result.eligible += 1;
  });
  return result;
}

for (const name of Object.keys(LIVE_COLLECTIONS)) report.canonical[name] = await assessCollection(name);
for (const name of ['liveEvents', 'liveEventDays', 'liveEventStages', 'liveEventProgrammes', 'liveAnnouncements', 'liveEventStreams', 'liveVideos', 'live_videos']) {
  const snapshot = await firestore.collection(name).get();
  report.legacy[name] = { total: snapshot.size };
}

console.log(JSON.stringify(report, null, 2));
