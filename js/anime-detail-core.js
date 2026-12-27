import { normalizeAnimeSlug } from './anime-url.js';

export function mergeManualAnimeDetail(providerAnime, manualRecord) {
  if (!manualRecord || typeof manualRecord !== 'object') return providerAnime;
  const provider = providerAnime && typeof providerAnime === 'object' ? providerAnime : {};
  const merged = { ...provider };

  for (const [key, value] of Object.entries(manualRecord)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && !value.trim()) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    merged[key] = value;
  }

  merged.id = manualRecord.id || provider.id;
  merged.source = 'manual';
  merged.sourceLabel = 'Animoro editorial';
  merged.anilistId = provider.anilistId || manualRecord.anilistId || null;
  merged.malId = Number(provider.malId) > 0
    ? provider.malId
    : Number(manualRecord.malId) > 0
      ? Number(manualRecord.malId)
      : null;
  merged.slug = manualRecord.slug
    ? normalizeAnimeSlug(manualRecord.slug)
    : normalizeAnimeSlug(provider.slug || '');

  const rating = Number(merged.rating);
  if (Number.isFinite(rating) && rating > 0) {
    merged.ratingProvider = manualRecord.ratingProvider || 'Animoro editorial';
    merged.ratingScale = 10;
  }
  return merged;
}
