/** Pure helpers shared by discovery surfaces (safe to import in Node tests). */
const BLOCKED_GENRES = new Set(['hentai', 'erotica']);

/** Hide adult catalogue entries from public discovery surfaces. */
export function isSafeForDiscovery(anime) {
  const genres = Array.isArray(anime?.genres) ? anime.genres : [];
  if (genres.some(genre => BLOCKED_GENRES.has(String(genre).toLowerCase()))) return false;
  return !/^rx\b/i.test(String(anime?.ageRating || ''));
}

/** Remove adult entries and duplicates (by MAL ID, slug, id, then title). */
export function safeList(items) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter(item => {
    if (!item || !isSafeForDiscovery(item)) return false;
    const key = item.malId || item.slug || item.id || item.title;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
