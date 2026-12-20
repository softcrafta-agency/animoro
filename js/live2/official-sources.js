export const OFFICIAL_SOURCE_KINDS = ['event', 'anime', 'publisher', 'broadcaster', 'youtube', 'other'];
export const SOURCE_VERIFICATION_STATES = ['unverified', 'pending', 'verified', 'rejected'];

export function createOfficialSourceInterface(fetchSource, saveSource) {
  if (typeof fetchSource !== 'function' || typeof saveSource !== 'function') {
    throw new TypeError('Official source interface requires fetchSource and saveSource functions.');
  }
  return {
    async synchronize(source) {
      if (!source || source.verified !== true) throw new Error('Only verified official sources may be synchronized.');
      const result = await fetchSource(source);
      if (!result || typeof result !== 'object') throw new Error('Source synchronization returned invalid data.');
      return { sourceId: source.id, result };
    },
    async saveDraft(source, draft) {
      if (!source || !draft) throw new Error('Source and draft are required.');
      return saveSource({ sourceId: source.id, draft, status: 'pending_approval' });
    },
  };
}
