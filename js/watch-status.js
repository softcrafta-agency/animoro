/** Pure My List status helpers (no Firebase dependency). */
export const WATCH_STATUSES = Object.freeze([
  { id: 'watching', label: 'Watching' },
  { id: 'completed', label: 'Completed' },
  { id: 'plan_to_watch', label: 'Plan to Watch' },
  { id: 'on_hold', label: 'On Hold' },
  { id: 'dropped', label: 'Dropped' },
]);
const WATCH_STATUS_IDS = new Set(WATCH_STATUSES.map(status => status.id));

export function normalizeWatchStatus(value) {
  const normalized = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return WATCH_STATUS_IDS.has(normalized) ? normalized : 'plan_to_watch';
}

export function normalizeEpisodeCount(value, maximum = 5000) {
  const number = Math.floor(Number(value));
  if (!Number.isFinite(number) || number < 0) return 0;
  return Math.min(number, maximum);
}
