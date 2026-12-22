import { validateLiveCollectionRecord } from './live2/schema.js';

export function assertLiveAdminRecord(collectionName, record) {
  const validation = validateLiveCollectionRecord(collectionName, record);
  if (!validation.valid) {
    throw new Error(`Invalid ${collectionName}: ${validation.errors.join(' ')}`);
  }
  return record;
}
