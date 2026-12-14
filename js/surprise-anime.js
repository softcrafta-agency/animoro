function normalized(value) {
  return String(value || '').trim().toLowerCase();
}

export function pickSurpriseAnime(entries, filters = {}, random = Math.random) {
  const genre = normalized(filters.genre);
  const year = normalized(filters.year);
  const type = normalized(filters.type);
  const status = normalized(filters.status);
  const minimumRating = Number(filters.rating) || 0;

  const matches = (Array.isArray(entries) ? entries : []).filter(anime => {
    if (!anime || typeof anime !== 'object') return false;
    if (genre) {
      const genres = (Array.isArray(anime.genres) ? anime.genres : [])
        .map(item => normalized(typeof item === 'object' ? item.name : item));
      if (!genres.includes(genre)) return false;
    }
    if (year && normalized(anime.releaseYear || anime.year) !== year) return false;
    if (type && normalized(anime.type) !== type) return false;
    if (status && normalized(anime.status) !== status) return false;
    if (minimumRating) {
      const rating = Number(anime.rating ?? anime.score);
      if (!Number.isFinite(rating) || rating < minimumRating) return false;
    }
    return true;
  });

  if (!matches.length) return null;
  const index = Math.min(matches.length - 1, Math.max(0, Math.floor(random() * matches.length)));
  return matches[index];
}
