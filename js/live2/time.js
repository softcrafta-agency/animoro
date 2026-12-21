export function wallTimeToInstant(value, timeZone) {
  if (typeof value !== 'string' || typeof timeZone !== 'string' || !timeZone) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?:\:(\d{2}))?$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '0'] = match;
  const parts = [year, month, day, hour, minute, second].map(Number);
  const [numericYear, numericMonth, numericDay, numericHour, numericMinute, numericSecond] = parts;
  const utcGuess = Date.UTC(numericYear, numericMonth - 1, numericDay, numericHour, numericMinute, numericSecond);
  const inputDate = new Date(utcGuess);
  if (inputDate.getUTCFullYear() !== numericYear || inputDate.getUTCMonth() !== numericMonth - 1 ||
      inputDate.getUTCDate() !== numericDay || inputDate.getUTCHours() !== numericHour ||
      inputDate.getUTCMinutes() !== numericMinute || inputDate.getUTCSeconds() !== numericSecond) return null;
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const partsAt = instant => formatter.formatToParts(instant);
    const representedAt = instant => {
      const formatted = partsAt(instant);
      const get = type => Number(formatted.find(item => item.type === type)?.value);
      return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    };
    const instant = new Date(utcGuess + utcGuess - representedAt(new Date(utcGuess)));
    if (representedAt(instant) !== utcGuess) return null;
    return instant;
  } catch {
    return null;
  }
}

export function jstWallTimeToInstant(value) {
  return wallTimeToInstant(value, 'Asia/Tokyo');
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
