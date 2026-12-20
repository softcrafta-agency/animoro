import * as firestore from 'firebase/firestore';
import { db } from '../../firebase-init.js';
import { auth } from '../../auth-init.js';
import { createFirebaseLiveAdapters } from './firebase-live-adapters.js';

export function createBrowserLiveAdapters() {
  return createFirebaseLiveAdapters({
    db,
    firestore,
    authorization: async () => {
      if (!auth?.currentUser) return false;
      const token = await auth.currentUser.getIdToken();
      const response = await fetch('/api/analytics?operation=admin-status', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return false;
      const status = await response.json();
      return status?.authorized === true && status?.role === 'admin';
    },
  });
}
