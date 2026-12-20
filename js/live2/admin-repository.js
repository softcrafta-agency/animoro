import { validateLiveCollectionRecord } from './schema.js';

export function createAdminLiveRepository(adapter, { isAdmin = () => false } = {}) {
  if (!adapter || typeof adapter.listCollection !== 'function' || typeof adapter.create !== 'function' ||
      typeof adapter.update !== 'function' || typeof adapter.remove !== 'function') {
    throw new TypeError('Admin Live repository requires listCollection, create, update and remove.');
  }

  function assertAdmin(operation) {
    if (!isAdmin()) throw new Error(`Admin authorization required for ${operation}.`);
  }

  function assertValid(collectionName, record) {
    const result = validateLiveCollectionRecord(collectionName, record);
    if (!result.valid) throw new Error(`Invalid ${collectionName}: ${result.errors.join(' ')}`);
  }

  return {
    async list(collectionName) {
      assertAdmin('list');
      return adapter.listCollection(collectionName);
    },
    async create(collectionName, record) {
      assertAdmin('create');
      assertValid(collectionName, record);
      return adapter.create(collectionName, record);
    },
    async update(collectionName, id, patch) {
      assertAdmin('update');
      if (!id) throw new Error('Document id is required.');
      return adapter.update(collectionName, id, patch);
    },
    async remove(collectionName, id) {
      assertAdmin('delete');
      if (!id) throw new Error('Document id is required.');
      return adapter.remove(collectionName, id);
    },
  };
}
