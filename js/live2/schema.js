const TEXT_FIELDS = ['title', 'slug', 'name', 'headline'];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value, max = 300) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
}

export function validateEvent(record) {
  if (!isObject(record)) return { valid: false, errors: ['Event must be an object.'] };
  const errors = [];
  if (!text(record.title, 300)) errors.push('title is required.');
  if (!text(record.slug, 200)) errors.push('slug is required.');
  if (record.status !== undefined && !['draft', 'scheduled', 'live', 'upcoming', 'ongoing', 'completed', 'cancelled', 'rescheduled'].includes(record.status)) {
    errors.push('status is invalid.');
  }
  if (record.visibility !== undefined && !['public', 'private'].includes(record.visibility)) errors.push('visibility is invalid.');
  if (record.sourceRefs !== undefined && (!Array.isArray(record.sourceRefs) || record.sourceRefs.some(ref => !isObject(ref)))) {
    errors.push('sourceRefs must be an array of objects.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateProgramme(record) {
  if (!isObject(record)) return { valid: false, errors: ['Programme must be an object.'] };
  const errors = [];
  if (!text(record.title, 300)) errors.push('title is required.');
  if (!record.eventId && !record.eventSlug) errors.push('eventId or eventSlug is required.');
  if (!record.stageId && !record.stageSlug) errors.push('stageId or stageSlug is required.');
  if (record.status !== undefined && !['draft', 'scheduled', 'upcoming', 'in_progress', 'completed', 'cancelled'].includes(record.status)) {
    errors.push('status is invalid.');
  }
  if (record.startLocal !== undefined && record.startLocal !== null && typeof record.startLocal !== 'string') {
    errors.push('startLocal must be a string.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateOfficialSource(record) {
  if (!isObject(record)) return { valid: false, errors: ['Official source must be an object.'] };
  const errors = [];
  if (!text(record.name, 200)) errors.push('name is required.');
  if (record.id !== undefined && (typeof record.id !== 'string' || !/^[-a-zA-Z0-9_]{1,100}$/.test(record.id))) {
    errors.push('id is invalid.');
  }
  if (typeof record.url !== 'string') errors.push('url is required.');
  else {
    try {
      const url = new URL(record.url);
      if (!['http:', 'https:'].includes(url.protocol)) errors.push('url must use HTTP(S).');
      if (url.protocol !== 'https:' && url.protocol !== 'http:') errors.push('url must use HTTP(S).');
      if (url.username || url.password) errors.push('url cannot contain credentials.');
      if (/^(localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|169\.254(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|0\.0\.0\.0)$/i.test(url.hostname) ||
          url.hostname === '::1' || url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local')) {
        errors.push('url is private or unsafe.');
      }
    } catch {
      errors.push('url is invalid.');
    }
  }
  if (record.kind !== undefined && !['event', 'anime', 'publisher', 'broadcaster', 'youtube', 'other'].includes(record.kind)) {
    errors.push('kind is invalid.');
  }
  if (record.verified !== undefined && typeof record.verified !== 'boolean') errors.push('verified must be a boolean.');
  if (record.enabled !== undefined && typeof record.enabled !== 'boolean') errors.push('enabled must be a boolean.');
  if (record.lifecycle !== undefined && !['pending', 'verified', 'disabled', 'rejected'].includes(record.lifecycle)) {
    errors.push('lifecycle is invalid.');
  }
  if (record.verificationStatus !== undefined &&
      !['unverified', 'pending', 'verified', 'rejected'].includes(record.verificationStatus)) {
    errors.push('verificationStatus is invalid.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateLiveCollectionRecord(collectionName, record) {
  if (collectionName === 'live_events') return validateEvent(record);
  if (collectionName === 'live_event_programmes') return validateProgramme(record);
  if (collectionName === 'live_official_sources') return validateOfficialSource(record);
  if (!isObject(record)) return { valid: false, errors: ['Record must be an object.'] };
  if (collectionName === 'live_event_days' && !text(record.title, 300)) {
    return { valid: false, errors: ['title is required.'] };
  }
  if (collectionName === 'live_event_stages' && !text(record.name, 300)) {
    return { valid: false, errors: ['name is required.'] };
  }
  if (collectionName === 'live_announcements' && !text(record.headline, 300)) {
    return { valid: false, errors: ['headline is required.'] };
  }
  if (collectionName === 'live_event_streams') {
    if (!text(record.title, 300)) return { valid: false, errors: ['title is required.'] };
    if (typeof record.url !== 'string') return { valid: false, errors: ['url is required.'] };
    try {
      const url = new URL(record.url);
      if (!['http:', 'https:'].includes(url.protocol)) return { valid: false, errors: ['url must use HTTP(S).'] };
    } catch {
      return { valid: false, errors: ['url is invalid.'] };
    }
  }
  return { valid: true, errors: [] };
}
