export function eventModel(record = {}, id = '') {
  return {
    id,
    title: record.title || '',
    slug: record.slug || '',
    description: record.description || '',
    status: record.status || 'draft',
    visibility: record.visibility || 'public',
    timezone: record.timezone || 'Asia/Tokyo',
    sourceRefs: Array.isArray(record.sourceRefs) ? record.sourceRefs : [],
    startAt: record.startAt ?? null,
    endAt: record.endAt ?? null,
  };
}

export function programmeModel(record = {}, id = '') {
  return {
    id,
    eventId: record.eventId || '',
    eventSlug: record.eventSlug || '',
    dayId: record.dayId || '',
    stageId: record.stageId || '',
    stageSlug: record.stageSlug || '',
    title: record.title || record.animeTitle || '',
    description: record.description || '',
    timezone: record.timezone || 'Asia/Tokyo',
    startLocal: record.startLocal || null,
    endLocal: record.endLocal || null,
    status: record.status || 'scheduled',
  };
}

export function officialSourceModel(record = {}, id = '') {
  return {
    id,
    name: record.name || '',
    url: record.url || '',
    kind: record.kind || 'other',
    verified: record.verified === true,
    verificationStatus: record.verificationStatus || 'unverified',
  };
}
