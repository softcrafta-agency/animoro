export function jstWallTimeToInstant(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?:\:(\d{2}))?$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '0'] = match;
  const utcAsWallTime = Date.UTC(+year, +month - 1, +day, +hour, +minute, +second);
  const instant = new Date(utcAsWallTime - 9 * 60 * 60 * 1000);
  if (Number.isNaN(instant.getTime())) return null;
  return instant;
}

export function formatInstantInZone(instant, timeZone) {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(instant);
  } catch {
    return '';
  }
}

export function formatJstWallTimeForIst(value) {
  const instant = jstWallTimeToInstant(value);
  return instant ? formatInstantInZone(instant, 'Asia/Kolkata') : '';
}
