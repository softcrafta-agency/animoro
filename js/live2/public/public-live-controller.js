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
