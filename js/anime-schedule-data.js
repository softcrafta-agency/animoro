import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db, isConfigured } from './firebase-init.js';

const FIRESTORE_SCHEDULE_LIMIT = 300;

export async function getPublishedAnimeSchedules() {
  if (!isConfigured || !db) {
    const error = new Error('Firebase is not configured.');
    error.code = 'failed-precondition';
    throw error;
  }

  const snapshot = await getDocs(query(
    collection(db, 'anime'),
    where('visibility', '==', 'published'),
    limit(FIRESTORE_SCHEDULE_LIMIT)
  ));
  return snapshot.docs
    .map(document => ({ id: document.id, ...document.data() }))
    .filter(anime => anime.calendarEnabled === true);
}
