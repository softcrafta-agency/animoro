export function createPublicLiveController(repository) {
  if (!repository) throw new TypeError('Public Live controller requires a repository.');
  return {
    async loadHome() {
      const [events, programmes, announcements, streams] = await Promise.all([
        repository.listEvents(),
        repository.listProgrammes(),
        repository.listAnnouncements(),
        repository.listStreams(),
      ]);
      return { events, programmes, announcements, streams };
    },
  };
}

export function deriveLiveLoadState({ loading = false, events = [], error = null } = {}) {
  if (loading) return 'loading';
  if (error) return 'error';
  return Array.isArray(events) && events.length === 0 ? 'empty' : 'ready';
}
