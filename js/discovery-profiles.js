/**
 * Metadata-based recommendation profiles for /recommendations and homepage mood tiles.
 * Each profile maps to catalogue genres/themes (queried through the existing Tenrai service)
 * plus synopsis terms used to re-rank results. Only verified catalogue records are returned.
 */
import { getAnimeDirectory } from './anime-api.js';
import { safeList } from './anime-filters.js';

export const PROFILE_GROUPS = [
  { id: 'mood', label: 'Mood', question: 'How do you want to feel?' },
  { id: 'story', label: 'Story', question: 'What kind of story?' },
  { id: 'hero', label: 'Main character', question: 'Who should lead it?' },
  { id: 'more', label: 'More ways to discover', question: 'Or try' },
];

export const PROFILES = [
  // Mood
  { id: 'happy', group: 'mood', label: 'Happy', glyph: '☀︎', color: '#facc15', blurb: 'Feel-good comedies and warm casts.', genres: ['comedy', 'slice-of-life'], terms: ['friends', 'club', 'fun', 'cheerful', 'daily'], avoid: ['horror', 'gore'] },
  { id: 'sad', group: 'mood', label: 'Sad', glyph: '☂︎', color: '#60a5fa', blurb: 'Stories that earn their tears.', genres: ['drama'], terms: ['death', 'loss', 'illness', 'grief', 'farewell', 'memories'] },
  { id: 'excited', group: 'mood', label: 'Excited', glyph: '⚡︎', color: '#ff8a3d', blurb: 'High-octane fights and big set pieces.', genres: ['action'], terms: ['battle', 'fight', 'tournament', 'power', 'war'] },
  { id: 'emotional', group: 'mood', label: 'Emotional', glyph: '♡', color: '#fb7185', blurb: 'Romance and drama with real weight.', genres: ['drama', 'romance'], terms: ['love', 'family', 'promise', 'heart', 'feelings'] },
  { id: 'dark', group: 'mood', label: 'Dark', glyph: '☾', color: '#a78bfa', blurb: 'Grim worlds, moral grey and dread.', genres: ['psychological', 'horror', 'suspense'], terms: ['dark', 'despair', 'murder', 'curse', 'survive', 'brutal'] },
  { id: 'relaxing', group: 'mood', label: 'Relaxing', glyph: '❀', color: '#4ade80', blurb: 'Cosy, gentle, low-stakes comfort.', genres: ['iyashikei', 'slice-of-life'], terms: ['peaceful', 'countryside', 'cooking', 'camping', 'gentle', 'quiet'], avoid: ['gore', 'horror'] },
  // Story
  { id: 'revenge', group: 'story', label: 'Revenge', blurb: 'Wronged heroes settling the score.', genres: ['action', 'drama', 'suspense'], terms: ['revenge', 'vengeance', 'avenge', 'betray', 'retribution'], requireTerms: true },
  { id: 'survival', group: 'story', label: 'Survival', blurb: 'Death games, disasters and last stands.', genres: ['survival'], terms: ['survive', 'survival', 'game', 'escape', 'death'] },
  { id: 'romance', group: 'story', label: 'Romance', blurb: 'Slow burns and confessions.', genres: ['romance'], terms: ['love', 'confess', 'relationship', 'date'] },
  { id: 'friendship', group: 'story', label: 'Friendship', blurb: 'Found family and loyal crews.', genres: ['adventure', 'comedy', 'sports'], terms: ['friend', 'friendship', 'team', 'crew', 'together', 'bond'], requireTerms: true },
  { id: 'reincarnation', group: 'story', label: 'Reincarnation', blurb: 'Second lives in new worlds.', genres: ['reincarnation'], terms: ['reincarnat', 'reborn', 'past life', 'another world'] },
  { id: 'adventure', group: 'story', label: 'Adventure', blurb: 'Quests across uncharted maps.', genres: ['adventure', 'fantasy'], terms: ['journey', 'quest', 'travel', 'explore', 'treasure'] },
  // Main character
  { id: 'overpowered', group: 'hero', label: 'Overpowered', blurb: 'Leads who are already the strongest.', genres: ['action', 'fantasy'], terms: ['strongest', 'overpowered', 'invincible', 'one punch', 'powerful', 'level'], requireTerms: true },
  { id: 'intelligent', group: 'hero', label: 'Intelligent', blurb: 'Strategists and geniuses who out-think everyone.', genres: ['strategy-game', 'psychological', 'detective'], terms: ['genius', 'strategy', 'intellect', 'plan', 'tactic', 'mind'] },
  { id: 'weak-to-strong', group: 'hero', label: 'Weak to strong', blurb: 'Underdogs who train their way up.', genres: ['action', 'sports'], terms: ['weak', 'weakest', 'train', 'stronger', 'dream', 'become'], requireTerms: true },
  { id: 'antihero', group: 'hero', label: 'Antihero', blurb: 'Protagonists with questionable methods.', genres: ['psychological', 'action', 'suspense'], terms: ['ruthless', 'criminal', 'mercenary', 'assassin', 'morally', 'cold'], requireTerms: true },
  { id: 'villain', group: 'hero', label: 'Villain protagonist', blurb: 'Stories told from the dark side.', genres: ['psychological', 'suspense', 'fantasy'], terms: ['villain', 'demon lord', 'evil', 'conquer', 'dark lord', 'killer'], requireTerms: true },
  // More
  { id: 'hidden-gems', group: 'more', label: 'Hidden gems', blurb: 'Highly rated, less watched.', genres: [], sort: 'score', hidden: true },
  { id: 'underrated', group: 'more', label: 'Underrated', blurb: 'Solid scores, small audiences.', genres: [], sort: 'score', hidden: true, pageOffset: 3 },
  { id: 'best-by-genre', group: 'more', label: 'Best by genre', blurb: 'Top-rated picks in each genre.', href: '/genres' },
  { id: 'similar', group: 'more', label: 'Similar to a favourite', blurb: 'Pick an anime, get its siblings.', href: '#similar' },
];

const BY_ID = new Map(PROFILES.map(profile => [profile.id, profile]));
export function getProfile(id) { return BY_ID.get(id) || null; }
export function getProfilesByGroup(group) { return PROFILES.filter(profile => profile.group === group); }

function lower(value) { return String(value || '').toLowerCase(); }

/** Score a catalogue record against a profile. Pure: used by tests and the page. */
export function scoreAgainstProfile(anime, profile) {
  const genres = (anime.genres || []).map(lower);
  const text = `${lower(anime.title)} ${lower(anime.synopsis)}`;
  const genreHits = profile.genres.filter(slug => genres.includes(slug.replace(/-/g, ' ')) || genres.includes(slug)).length;
  const termHits = (profile.terms || []).filter(term => text.includes(term)).length;
  const avoided = (profile.avoid || []).some(slug => genres.includes(slug));
  if (avoided) return -1;
  if (profile.requireTerms && termHits === 0) return 0;
  const rating = Number(anime.rating) || 0;
  return genreHits * 3 + termHits * 2 + rating / 2;
}

export function explainMatch(anime, profile) {
  const genres = (anime.genres || []).map(lower);
  const matchedGenres = profile.genres.filter(slug => genres.includes(slug.replace(/-/g, ' ')) || genres.includes(slug));
  const text = lower(anime.synopsis);
  const matchedTerm = (profile.terms || []).find(term => text.includes(term));
  if (profile.hidden) return `Rated ${anime.rating || 'well'} by fans but outside the most-watched titles.`;
  const parts = [];
  if (matchedGenres.length) parts.push(`${matchedGenres.map(slug => slug.replace(/-/g, ' ')).join(' + ')}`);
  if (matchedTerm) parts.push(`story mentions “${matchedTerm}”`);
  return parts.length ? `Matched on ${parts.join('; ')}.` : `Fits the ${profile.label.toLowerCase()} profile.`;
}

export function rankForProfile(items, profile, limit = 24) {
  return safeList(items)
    .map((anime, index) => ({ anime, score: scoreAgainstProfile(anime, profile), index }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(entry => entry.anime);
}

/** Hidden gem rule: strong score, outside the top-popularity band. */
export function isHiddenGem(anime, { minScore = 7.6, minPopularityRank = 900 } = {}) {
  return Number(anime.rating) >= minScore && Number(anime.popularity) >= minPopularityRank;
}

/**
 * Fetch and rank recommendations for a profile from the live catalogue.
 * Uses existing cached Tenrai requests; never invents records.
 */
export async function getProfileRecommendations(profile, { limit = 24 } = {}) {
  if (profile.hidden) {
    const start = profile.pageOffset || 2;
    const pages = await Promise.allSettled([start, start + 1, start + 2].map(page =>
      getAnimeDirectory({ page, limit: 25, orderBy: 'score', sort: 'desc', type: 'tv' })));
    const items = pages.filter(result => result.status === 'fulfilled').flatMap(result => result.value.items);
    if (!items.length && pages[0].status === 'rejected') throw pages[0].reason;
    return safeList(items).filter(anime => isHiddenGem(anime)).slice(0, limit);
  }
  const requests = profile.genres.slice(0, 2).map(genre =>
    getAnimeDirectory({ genre, limit: 25, orderBy: 'score', sort: 'desc' }));
  const results = await Promise.allSettled(requests);
  const items = results.filter(result => result.status === 'fulfilled').flatMap(result => result.value.items);
  if (!items.length) {
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
  const ranked = rankForProfile(items, profile, limit);
  // Profiles that require synopsis terms can be strict; fall back to genre order rather than empty pages.
  return ranked.length >= 6 ? ranked : safeList(items).slice(0, limit);
}

/**
 * Similar-anime: metadata overlap with a seed title (genres, themes, type, era).
 * Candidates come from the seed's top genres in the catalogue.
 */
export function similarityScore(seed, candidate) {
  if (!seed || !candidate || (seed.malId && seed.malId === candidate.malId)) return -1;
  const seedGenres = new Set((seed.genres || []).map(lower));
  const shared = (candidate.genres || []).map(lower).filter(genre => seedGenres.has(genre));
  let score = shared.length * 3;
  if (seed.type && seed.type === candidate.type) score += 1;
  const yearGap = Math.abs(Number(seed.releaseYear) - Number(candidate.releaseYear));
  if (Number.isFinite(yearGap) && yearGap <= 5) score += 1;
  if (seed.studio && candidate.studio && seed.studio === candidate.studio) score += 2;
  score += (Number(candidate.rating) || 0) / 3;
  return shared.length ? score : 0;
}

export async function getSimilarAnime(seed, { limit = 12 } = {}) {
  const slugs = (seed.genres || []).map(name => lower(name).replace(/\s+/g, '-'));
  const { TENRAI_GENRES } = await import('./tenrai-genres.js');
  const usable = slugs.filter(slug => Object.hasOwn(TENRAI_GENRES, slug)).slice(0, 2);
  if (!usable.length) return [];
  const results = await Promise.allSettled(usable.map(genre =>
    getAnimeDirectory({ genre, limit: 25, orderBy: 'popularity' })));
  const candidates = results.filter(result => result.status === 'fulfilled').flatMap(result => result.value.items);
  return safeList(candidates)
    .map(anime => ({ anime, score: similarityScore(seed, anime) }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(entry => entry.anime);
}
