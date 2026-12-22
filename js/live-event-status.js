function asDate(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function deriveLiveEventStatus(event, now = new Date()) {
  if (event.status === 'cancelled' || event.status === 'rescheduled') return event.status;

  const start = asDate(event.startAt);
  const end = asDate(event.endAt);
  if (!start) {
    if (event.status === 'live' || event.status === 'ongoing') return 'ongoing';
    return event.status || 'upcoming';
  }
  if (start.getTime() > now.getTime()) return 'upcoming';
  if (!end || end.getTime() < now.getTime()) return 'completed';
  const verificationStatus = event.verificationStatus;
  const scheduleVerified = verificationStatus === undefined
    ? true
    : ['verified', 'admin_verified'].includes(verificationStatus) ||
      event.verified === true ||
      event.scheduleVerified === true;
  return scheduleVerified && end.getTime() >= now.getTime() ? 'ongoing' : 'upcoming';
}
