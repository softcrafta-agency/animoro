/** Structured data for anime detail pages (pure; shared by client and server renderers). */
import { getAnimeCanonicalUrl } from './anime-url.js';

export function createAnimeStructuredData(anime) {
  const url = getAnimeCanonicalUrl(anime);
  const isMovie = String(anime?.type || '').toLowerCase() === 'movie';
  const work = {
    '@type': isMovie ? 'Movie' : 'TVSeries',
    '@id': `${url}#work`,
    name: anime?.title || 'Anime',
    url,
    mainEntityOfPage: { '@id': url },
    genre: (anime?.genres || []).slice(0, 8),
  };
  if (anime?.alternativeTitles?.length) work.alternateName = anime.alternativeTitles.slice(0, 5);
  if (anime?.synopsis) work.description = String(anime.synopsis).slice(0, 500);
  if (/^https:\/\//i.test(anime?.coverImage || '')) work.image = anime.coverImage;
  if (anime?.releaseYear) work[isMovie ? 'dateCreated' : 'startDate'] = String(anime.releaseYear);
  if (!isMovie && Number(anime?.episodes) > 0) work.numberOfEpisodes = Number(anime.episodes);
  if (anime?.studio) work.productionCompany = String(anime.studio).split(',').map(name => ({ '@type': 'Organization', name: name.trim() })).filter(org => org.name);
  if (anime?.producers) work.producer = String(anime.producers).split(',').map(name => ({ '@type': 'Organization', name: name.trim() })).filter(org => org.name);
  // Scores come from MyAnimeList, not Animoro users, so no aggregateRating is declared.
  return {
    '@context': 'https://schema.org',
    '@graph': [
      work,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.animoro.in/' },
          { '@type': 'ListItem', position: 2, name: 'Anime List', item: 'https://www.animoro.in/anime-list' },
          { '@type': 'ListItem', position: 3, name: anime?.title || 'Anime', item: url },
        ],
      },
    ],
  };
}
