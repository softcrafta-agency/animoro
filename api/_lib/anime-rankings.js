export const RANKING_PERIODS = new Set(['today', 'week', 'month', 'all']);

export function getUtcRankingWindow(period, now = new Date()) {
  if (!RANKING_PERIODS.has(period)) throw new RangeError('Unknown ranking period.');
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new RangeError('Invalid ranking time.');

  const timestamp = now.toISOString();
  if (period === 'today') {
    return {
      start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
      end: now,
      timestamp,
    };
  }
  if (period === 'week') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    return { start, end: now, timestamp };
  }
  if (period === 'month') {
    return {
      start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
      end: now,
      timestamp,
    };
  }
  return { start: new Date(0), end: now, timestamp };
}

export function parseAnimeDetailPath(pagePath) {
  if (typeof pagePath !== 'string') return null;
  const match = /^\/anime\/([a-z0-9]+(?:-[a-z0-9]+)*(?:--[1-9]\d*)?)\/?$/i.exec(pagePath);
  if (!match) return null;
  const slug = match[1].toLowerCase();
  const malMatch = /--([1-9]\d*)$/.exec(slug);
  return {
    slug,
    animeId: malMatch ? `mal:${malMatch[1]}` : `slug:${slug}`,
  };
}

export function aggregateAnimeRankings(events, window, limit = 50) {
  if (!window?.start || !window?.end) throw new RangeError('A valid ranking window is required.');
  const counts = new Map();
  const metadata = new Map();
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.eventType !== 'page_view') continue;
    if (event?.isBot === true || event?.excludedFromRankings === true) continue;
    const timestamp = event.timestamp?.toDate?.() ||
      (event.timestamp instanceof Date ? event.timestamp : new Date(event.timestamp));
    if (!(timestamp instanceof Date) || Number.isNaN(timestamp.getTime())) continue;
    if (timestamp < window.start || timestamp >= window.end) continue;

    const parsed = parseAnimeDetailPath(event.pagePath);
    if (!parsed) continue;
    const animeId = event.animeId || parsed.animeId;
    const slug = event.animeSlug || parsed.slug;
    const title = typeof event.animeTitle === 'string' && event.animeTitle.trim()
      ? event.animeTitle.trim()
      : typeof event.pageTitle === 'string'
        ? event.pageTitle.replace(/\s*\|\s*Animoro$/i, '').trim()
        : '';
    if (!animeId || !slug || !title) continue;
    counts.set(animeId, (counts.get(animeId) || 0) + 1);
    if (!metadata.has(animeId)) metadata.set(animeId, { animeId, slug, title });
  }

  return [...counts.entries()]
    .map(([animeId, views]) => ({ ...metadata.get(animeId), views }))
    .sort((left, right) =>
      right.views - left.views ||
      left.title.localeCompare(right.title, 'en', { sensitivity: 'base' }) ||
      left.slug.localeCompare(right.slug)
    )
    .slice(0, Math.max(0, Math.min(100, Number(limit) || 50)));
}
