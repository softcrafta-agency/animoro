const LEGACY_NAMES = {
  live_events: ['live_events', 'liveEvents'],
  live_videos: ['live_videos', 'liveVideos'],
  live_announcements: ['live_announcements', 'liveAnnouncements'],
  live_event_days: ['live_event_days', 'liveEventDays'],
  live_event_stages: ['live_event_stages', 'liveEventStages'],
  live_event_programmes: ['live_event_programmes', 'liveEventProgrammes'],
  live_event_streams: ['live_event_streams', 'liveEventStreams'],
  live_official_sources: ['live_official_sources'],
};

function mergeRecords(records) {
  const byId = new Map();
  for (const record of records) {
    if (record && record.id && !byId.has(record.id)) byId.set(record.id, record);
  }
  return [...byId.values()];
}

export function createLiveRepository(adapter) {
  if (!adapter || typeof adapter.listCollection !== 'function') throw new TypeError('Live repository requires listCollection.');

  async function listCanonical(collectionName) {
    const names = LEGACY_NAMES[collectionName] || [collectionName];
    const batches = await Promise.all(names.map(async name => {
      return adapter.listCollection(name);
    }));
    return mergeRecords(batches.flat());
  }

  return {
    listEvents: () => listCanonical('live_events'),
    listVideos: () => listCanonical('live_videos'),
    listAnnouncements: () => listCanonical('live_announcements'),
    listDays: () => listCanonical('live_event_days'),
    listStages: () => listCanonical('live_event_stages'),
    listProgrammes: () => listCanonical('live_event_programmes'),
    listStreams: () => listCanonical('live_event_streams'),
    listOfficialSources: () => listCanonical('live_official_sources'),
  };
}
