const LIVE_COLLECTIONS = {
  live_events: {
    publicCollection: 'live_public_events',
    fields: ['title', 'slug', 'description', 'timezone', 'originalTimezone', 'startAt', 'endAt', 'businessStartAt', 'businessEndAt', 'eventStartAt', 'eventEndAt', 'trailerPremiereAt', 'sourcePublicationDate', 'sourcePublishedAt', 'dateDiscovered', 'dateAddedToAnimoro', 'classification', 'classificationReason', 'dateStatus', 'status', 'category', 'bannerUrl', 'location', 'venue', 'organizer', 'coverImageUrl', 'officialWebsite', 'sourceName', 'sourceUrl', 'discoveryMethod', 'verificationStatus', 'featured', 'createdAt', 'updatedAt', 'statusUpdatedAt'],
    required: ['title', 'slug'],
  },
  live_event_days: {
    publicCollection: 'live_public_event_days',
    fields: ['eventId', 'eventSlug', 'title', 'date', 'order'],
    required: ['title'],
  },
  live_event_stages: {
    publicCollection: 'live_public_event_stages',
    fields: ['eventId', 'eventSlug', 'dayId', 'name', 'order'],
    required: ['name'],
  },
  live_event_programmes: {
    publicCollection: 'live_public_event_programmes',
    fields: ['eventId', 'eventSlug', 'dayId', 'stageId', 'stageSlug', 'title', 'description', 'timezone', 'startLocal', 'endLocal', 'status', 'posterUrl', 'animeTitle'],
    required: ['title'],
  },
  live_announcements: {
    publicCollection: 'live_public_announcements',
    fields: ['eventId', 'eventSlug', 'headline', 'content', 'category', 'imageUrl', 'youtubeUrl', 'sourceUrl', 'sourceName', 'officialWebsite', 'discoveryMethod', 'verificationStatus', 'sourcePublishedAt', 'sourcePublicationDate', 'eventStartAt', 'eventEndAt', 'trailerPremiereAt', 'dateDiscovered', 'dateAddedToAnimoro', 'classification', 'classificationReason', 'dateStatus', 'observedAt', 'pinned', 'publishedAt'],
    required: ['headline'],
  },
  live_event_streams: {
    publicCollection: 'live_public_event_streams',
    fields: ['eventId', 'eventSlug', 'title', 'url', 'type', 'primary'],
    required: ['title', 'url'],
  },
};

const PRIVATE_FIELDS = ['sourceRefs', 'sourceMetadata', 'privateMetadata', 'internalApproval', 'approval', 'reviewNotes'];

export function sanitizeLiveProjection(collectionName, record) {
  const config = LIVE_COLLECTIONS[collectionName];
  if (!config) throw new Error(`Unsupported Live collection: ${collectionName}`);
  for (const field of config.required) {
    if (record[field] === undefined || record[field] === null || record[field] === '') {
      throw new Error(`Missing required Live field: ${field}`);
    }
  }
  if (collectionName === 'live_events' && record.status !== undefined &&
      !['draft', 'scheduled', 'live', 'upcoming', 'ongoing', 'completed', 'cancelled', 'rescheduled'].includes(record.status)) {
    throw new Error('Invalid Live event status.');
  }
  if (collectionName === 'live_event_programmes' && record.status !== undefined &&
      !['draft', 'scheduled', 'upcoming', 'in_progress', 'completed', 'cancelled'].includes(record.status)) {
    throw new Error('Invalid Live programme status.');
  }
  if (collectionName === 'live_event_streams') {
    try {
      const url = new URL(record.url);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    } catch {
      throw new Error('Live stream URL must use HTTP(S).');
    }
  }
  const projection = {};
  for (const field of config.fields) {
    if (Object.prototype.hasOwnProperty.call(record, field) && record[field] !== undefined) {
      projection[field] = record[field];
    }
  }
  projection.verificationStatus = record.verificationStatus === 'verified' ? 'verified' : 'admin_verified';
  projection.publicationStatus = 'published';
  projection.visibility = 'public';
  return projection;
}

export function containsPrivateLiveMetadata(record) {
  return PRIVATE_FIELDS.some(field => Object.prototype.hasOwnProperty.call(record || {}, field));
}

export async function executeLivePublicationOperation({
  firestore,
  principal,
  collectionName,
  id,
  operation,
  now = new Date(),
}) {
  if (!principal?.admin) throw new Error('Admin authorization required.');
  const config = LIVE_COLLECTIONS[collectionName];
  if (!config) throw new Error(`Unsupported Live collection: ${collectionName}`);
  if (!id) throw new Error('Document id is required.');
  if (!['approve', 'publish', 'update', 'unpublish', 'reject'].includes(operation)) {
    throw new Error('Unsupported Live publication operation.');
  }

  const canonicalRef = firestore.collection(collectionName).doc(id);
  const snapshot = await canonicalRef.get();
  if (!snapshot.exists) throw new Error('Canonical Live document was not found.');
  const record = snapshot.data() || {};

  if (operation === 'approve') {
    await canonicalRef.set({
      approvalStatus: 'approved',
      approvedBy: principal.uid,
      approvedAt: now,
    }, { merge: true });
  } else if (operation === 'reject') {
    const batch = firestore.batch();
    batch.set(canonicalRef, {
      approvalStatus: 'rejected',
      rejectedBy: principal.uid,
      rejectedAt: now,
    }, { merge: true });
    const projectionRef = firestore.collection(config.publicCollection).doc(id);
    batch.delete(projectionRef);
    await batch.commit();
  } else if (operation === 'publish' || operation === 'update') {
    if (record.approvalStatus !== 'approved') {
      throw new Error('Only approved canonical records may be published.');
    }
    const projection = sanitizeLiveProjection(collectionName, record);
    const batch = firestore.batch();
    batch.set(firestore.collection(config.publicCollection).doc(id), projection, { merge: false });
    batch.set(canonicalRef, {
      publicationStatus: 'published',
      visibility: 'public',
      publishedBy: principal.uid,
      publishedAt: now,
    }, { merge: true });
    await batch.commit();
  } else if (operation === 'unpublish') {
    const batch = firestore.batch();
    batch.delete(firestore.collection(config.publicCollection).doc(id));
    batch.set(canonicalRef, {
      publicationStatus: 'unpublished',
      visibility: 'private',
      unpublishedBy: principal.uid,
      unpublishedAt: now,
    }, { merge: true });
    await batch.commit();
  }

  const auditRef = firestore.collection('live_publication_audit').doc();
  await auditRef.set({
    collectionName,
    documentId: id,
    operation,
    actorUid: principal.uid,
    actorEmail: principal.email || null,
    occurredAt: now,
  });
}

export { LIVE_COLLECTIONS };
