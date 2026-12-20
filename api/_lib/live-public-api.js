const EVENT_FIELDS = [
  'title', 'slug', 'description', 'timezone', 'originalTimezone', 'startAt', 'endAt',
  'status', 'category', 'bannerUrl', 'location', 'officialWebsite', 'sourceName',
  'sourceUrl', 'discoveryMethod', 'verificationStatus', 'featured', 'createdAt',
  'updatedAt', 'statusUpdatedAt', 'publicationStatus', 'visibility',
];
const ANNOUNCEMENT_FIELDS = [
  'eventId', 'eventSlug', 'headline', 'content', 'category', 'imageUrl', 'youtubeUrl',
  'sourceUrl', 'sourceName', 'officialWebsite',
  'discoveryMethod', 'verificationStatus', 'sourcePublishedAt', 'observedAt',
  'pinned', 'publishedAt', 'createdAt', 'updatedAt', 'publicationStatus', 'visibility',
];
const PUBLICATION_TIME_ZONE = 'Asia/Kolkata';

function valueAsDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateKey(value) {
  const date = valueAsDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PUBLICATION_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function addDays(date, amount) {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + amount);
  return next.toISOString().slice(0, 10);
}

function eventStatus(event, now = new Date()) {
  if (['cancelled', 'rescheduled'].includes(event.status)) return event.status;
  const start = valueAsDate(event.startAt);
  const end = valueAsDate(event.endAt);
  if (start && start.getTime() > now.getTime()) return 'upcoming';
  if (start && end && end.getTime() < now.getTime()) return 'completed';
  if (start && start.getTime() <= now.getTime()) return 'ongoing';
  if (event.status === 'live' || event.status === 'ongoing') return 'ongoing';
  if (event.status === 'scheduled') return 'upcoming';
  return event.status || 'upcoming';
}

function currentWeekStart(now) {
  const localDate = dateKey(now);
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: PUBLICATION_TIME_ZONE,
    weekday: 'short',
  }).format(now);
  const daysSinceMonday = ({ Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 })[weekday] ?? 0;
  return addDays(localDate, -daysSinceMonday);
}

export function isPublishedLiveRecord(record) {
  const verificationStatus = record?.verificationStatus || 'admin_verified';
  return record?.publicationStatus === 'published' &&
    record?.visibility === 'public' &&
    ['verified', 'admin_verified'].includes(verificationStatus);
}

export function filterLiveEvents(events, filter = 'all', now = new Date()) {
  const today = dateKey(now);
  const tomorrow = addDays(today, 1);
  const weekStart = currentWeekStart(now);
  const weekEnd = addDays(weekStart, 6);
  return (Array.isArray(events) ? events : [])
    .filter(isPublishedLiveRecord)
    .filter(event => {
      const start = valueAsDate(event.startAt);
      const key = dateKey(start);
      const status = eventStatus(event, now);
      if (filter === 'ongoing') return status === 'ongoing';
      if (filter === 'upcoming') return ['upcoming', 'rescheduled'].includes(status);
      if (filter === 'today') return key === today && status !== 'cancelled';
      if (filter === 'tomorrow') return key === tomorrow && status !== 'cancelled';
      if (filter === 'this-week') return key >= today && key <= weekEnd && status !== 'cancelled';
      return true;
    })
    .map(event => ({ ...event, status: eventStatus(event, now) }))
    .sort((left, right) => (valueAsDate(left.startAt)?.getTime() ?? Infinity) - (valueAsDate(right.startAt)?.getTime() ?? Infinity));
}

function publicRecord(snapshot, fields) {
  const data = snapshot.data() || {};
  if (!isPublishedLiveRecord(data)) return null;
  const record = { id: snapshot.id };
  for (const field of fields) {
    if (data[field] !== undefined) {
      const value = data[field];
      record[field] = value instanceof Date
        ? value.toISOString()
        : typeof value?.toDate === 'function'
          ? value.toDate().toISOString()
          : value;
    }
  }
  record.verificationStatus ||= 'admin_verified';
  return record;
}

async function listPublicCollection(firestore, name, fields) {
  const snapshot = await firestore.collection(name).get();
  return snapshot.docs.map(document => publicRecord(document, fields)).filter(Boolean);
}

function requestParams(request) {
  if (request.query) return request.query;
  return new URL(request.url || '/', 'https://www.animoro.in').searchParams;
}

function param(params, name) {
  const value = typeof params.get === 'function' ? params.get(name) : params[name];
  return Array.isArray(value) ? String(value[0] || '') : String(value || '');
}

export function createLivePublicApiHandler({ getServices = getAdminServices, now = () => new Date(), logger = console } = {}) {
  return async function livePublicApiHandler(request, response) {
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      response.status(405).json({ error: 'Method Not Allowed' });
      return;
    }
    let firestore;
    try {
      const services = getServices();
      firestore = services.firestore;
    } catch (error) {
      logger.error?.('Live API Firebase initialization failed.', error?.message || String(error));
      response.status(503).json({ error: 'Live events are temporarily unavailable.' });
      return;
    }
    try {
      const params = requestParams(request);
      const slug = param(params, 'slug');
      const filter = param(params, 'filter') || 'all';
      if (!['all', 'ongoing', 'upcoming', 'today', 'tomorrow', 'this-week'].includes(filter)) {
        response.status(400).json({ error: 'Unsupported Live event filter.' });
        return;
      }
      const [events, announcements] = await Promise.all([
        listPublicCollection(firestore, 'live_public_events', EVENT_FIELDS),
        listPublicCollection(firestore, 'live_public_announcements', ANNOUNCEMENT_FIELDS),
      ]);
      const currentTime = now();
      const filteredEvents = filterLiveEvents(events, filter, currentTime);
      if (slug) {
        const event = filteredEvents.find(item => item.slug === slug);
        if (!event) {
          response.status(404).json({ error: 'Published Live event was not found.' });
          return;
        }
        const [eventDays, eventStages, programmes, streams] = await Promise.all([
          listPublicCollection(firestore, 'live_public_event_days', ['eventId', 'eventSlug', 'title', 'date', 'order', 'publicationStatus', 'visibility']),
          listPublicCollection(firestore, 'live_public_event_stages', ['eventId', 'eventSlug', 'dayId', 'name', 'order', 'publicationStatus', 'visibility']),
          listPublicCollection(firestore, 'live_public_event_programmes', ['eventId', 'eventSlug', 'dayId', 'stageId', 'stageSlug', 'title', 'description', 'timezone', 'startLocal', 'endLocal', 'status', 'posterUrl', 'animeTitle', 'publicationStatus', 'visibility']),
          listPublicCollection(firestore, 'live_public_event_streams', ['eventId', 'eventSlug', 'title', 'url', 'type', 'primary', 'publicationStatus', 'visibility']),
        ]);
        response.status(200).json({
          event,
          announcements: announcements
            .filter(item => item.eventSlug === slug || item.eventId === event.id)
            .map(item => {
              const { id, ...record } = item;
              return { id, ...record };
            }),
          eventDays: eventDays.filter(item => item.eventSlug === slug || item.eventId === event.id),
          eventStages: eventStages.filter(item => item.eventSlug === slug || item.eventId === event.id),
          programmes: programmes.filter(item => item.eventSlug === slug || item.eventId === event.id),
          streams: streams.filter(item => item.eventSlug === slug || item.eventId === event.id),
        });
        return;
      }
      response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      response.status(200).json({
        events: filteredEvents,
        announcements: announcements.sort((left, right) =>
          (valueAsDate(right.sourcePublishedAt || right.publishedAt || right.observedAt)?.getTime() || 0) -
          (valueAsDate(left.sourcePublishedAt || left.publishedAt || left.observedAt)?.getTime() || 0)),
      });
    } catch (error) {
      logger.error?.('Live API request failed.', error?.message || String(error));
      response.status(503).json({ error: 'Live events are temporarily unavailable.' });
    }
  };
}
import { getAdminServices } from './firebase-admin.js';

