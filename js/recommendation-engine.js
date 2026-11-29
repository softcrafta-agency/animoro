function text(value) {
  return String(value || '').toLowerCase();
}

function genresFor(anime) {
  return (Array.isArray(anime.genres) ? anime.genres : [])
    .map(genre => text(typeof genre === 'object' ? genre.name : genre))
    .filter(Boolean);
}

function themesFor(anime) {
  return (Array.isArray(anime.themes) ? anime.themes : [])
    .map(theme => text(typeof theme === 'object' ? theme.name : theme))
    .filter(Boolean);
}

export const RECOMMENDATION_CATEGORIES = [
  { id: 'overpowered', title: 'Overpowered main character', terms: ['overpowered', 'op mc', 'one punch'], genres: ['action', 'fantasy'] },
  { id: 'revenge', title: 'Best revenge anime', terms: ['revenge', 'vengeance'], genres: ['action', 'drama', 'thriller'] },
  { id: 'dark-fantasy', title: 'Dark fantasy anime', terms: ['dark fantasy', 'supernatural'], genres: ['dark fantasy', 'fantasy', 'horror'] },
  { id: 'psychological', title: 'Psychological anime', terms: ['psychological', 'mind games'], genres: ['psychological', 'thriller'] },
  { id: 'romance', title: 'Best romance anime', terms: ['romance', 'romantic'], genres: ['romance'] },
  { id: 'hidden-gems', title: 'Hidden gem anime', terms: ['underrated', 'hidden gem'], genres: [] },
  { id: 'intelligent', title: 'Intelligent protagonist', terms: ['strategy', 'tactical', 'genius'], genres: ['psychological', 'thriller'] },
  { id: 'world-building', title: 'Best world-building', terms: ['world-building', 'world building', 'isekai'], genres: ['fantasy', 'sci-fi'] },
];

export function recommendAnime(entries, categoryId, limit = 6) {
  const category = RECOMMENDATION_CATEGORIES.find(item => item.id === categoryId);
  if (!category) return [];

  return (Array.isArray(entries) ? entries : [])
    .map((anime, originalIndex) => {
      const genres = genresFor(anime);
      const themes = themesFor(anime);
      const synopsis = text(anime.synopsis || anime.shortDescription);
      const title = text(anime.title);
      const genreMatches = category.genres.filter(genre => genres.includes(genre)).length;
      const themeMatches = themes.filter(theme =>
        category.terms.some(term => theme.includes(term))
      ).length;
      const textMatches = category.terms.filter(term =>
        `${title} ${synopsis}`.includes(term)
      ).length;
      return {
        anime,
        score: genreMatches * 3 + themeMatches * 3 + textMatches * 2,
        originalIndex,
      };
    })
    .filter(entry => entry.score > 0)
    .sort((left, right) =>
      right.score - left.score ||
      Number(right.anime.score || right.anime.rating || 0) - Number(left.anime.score || left.anime.rating || 0) ||
      left.originalIndex - right.originalIndex
    )
    .slice(0, limit)
    .map(({ anime, score }) => ({ anime, score }));
}

export function explainRecommendation(anime, categoryId) {
  const category = RECOMMENDATION_CATEGORIES.find(item => item.id === categoryId);
  if (!category) return 'Recommended based on catalogue metadata.';

  const genres = genresFor(anime);
  const matches = category.genres.filter(genre => genres.includes(genre));
  if (matches.length) {
    return `Recommended because it shares ${matches.join(', ')} ${matches.length === 1 ? 'genre' : 'genres'} and ${category.title.toLowerCase()} themes.`;
  }
  return `Recommended for its matching ${category.title.toLowerCase()} metadata.`;
}
