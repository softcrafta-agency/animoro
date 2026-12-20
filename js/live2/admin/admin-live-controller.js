export function createAdminLiveController(repository) {
  if (!repository) throw new TypeError('Admin Live controller requires a repository.');
  return {
    list: (collectionName) => repository.list(collectionName),
    create: (collectionName, record) => repository.create(collectionName, record),
    update: (collectionName, id, patch) => repository.update(collectionName, id, patch),
    remove: (collectionName, id) => repository.remove(collectionName, id),
  };
}
