/**
 * ANIMORO 2.0 genre catalogue.
 * One record per indexable /genre/:slug page. `tenrai` is the MyAnimeList genre/theme ID
 * accepted by the Tenrai proxy (see js/tenrai-genres.js). Every page has original copy
 * and related links so no genre page is thin or duplicated.
 */
export const GENRES = [
  {
    slug: 'action', name: 'Action', tenrai: '1', tint: '#ff8a3d',
    short: 'Fights, chases and battles where every episode raises the stakes.',
    intro: 'Action anime is built on momentum: duels choreographed frame by frame, escalating power systems and heroes who win by pushing past their limits. It ranges from street brawls to continent-wide wars.',
    guide: 'Start with a recent hit if you want polished animation, or a long-running shounen if you want a cast to grow up with. Pair action with fantasy for power systems, with sci-fi for mecha and military stories, or with drama when you want the fights to cost something.',
    related: ['adventure', 'fantasy', 'supernatural', 'sci-fi'],
  },
  {
    slug: 'adventure', name: 'Adventure', tenrai: '2', tint: '#f5b748',
    short: 'Journeys into the unknown, from pirate seas to forgotten ruins.',
    intro: 'Adventure anime is about the road. Characters leave home, map strange places and meet people who change them, so the world itself becomes a main character.',
    guide: 'Look here when you want a long series with a sense of discovery. Adventure overlaps heavily with fantasy and action; quieter adventure stories lean into travel and slice of life instead of combat.',
    related: ['fantasy', 'action', 'isekai', 'comedy'],
  },
  {
    slug: 'comedy', name: 'Comedy', tenrai: '4', tint: '#facc15',
    short: 'Gag series, sharp parodies and casts with perfect timing.',
    intro: 'Comedy anime covers everything from rapid-fire gag shows to warm ensemble series where the jokes come from characters you get to know. Visual timing and exaggerated reactions are part of the craft.',
    guide: 'Short-episode gag series are easy to dip into. For something longer, try comedies blended with romance or slice of life, where the humour supports a story that keeps moving.',
    related: ['slice-of-life', 'romance', 'sports', 'supernatural'],
  },
  {
    slug: 'drama', name: 'Drama', tenrai: '8', tint: '#f472b6',
    short: 'Character-driven stories about loss, ambition and growing up.',
    intro: 'Drama anime puts emotional stakes first. Families, rivalries, illness, grief and big life choices give these series their weight, and many of the medium’s most acclaimed titles sit here.',
    guide: 'Expect slower pacing and payoffs that build over a full season. Drama blends well with romance, sports and psychological stories when you want tension that comes from people rather than monsters.',
    related: ['romance', 'psychological', 'slice-of-life', 'sports'],
  },
  {
    slug: 'fantasy', name: 'Fantasy', tenrai: '10', tint: '#a78bfa',
    short: 'Magic systems, mythic creatures and worlds built from scratch.',
    intro: 'Fantasy anime builds worlds with their own rules: magic schools, guild economies, demon kings and quiet villages after the hero’s quest ends. It is the widest genre on Animoro.',
    guide: 'Pick high fantasy for epic quests, dark fantasy for grim worlds with real consequences, or cosy fantasy for gentle stories in magical settings. Isekai is a fantasy subgenre where someone arrives from our world.',
    related: ['adventure', 'isekai', 'action', 'supernatural'],
  },
  {
    slug: 'horror', name: 'Horror', tenrai: '14', tint: '#ef4444',
    short: 'Curses, creatures and dread that lingers after the credits.',
    intro: 'Horror anime uses sound, silence and unsettling art to build fear, from folklore curses and body horror to survival stories where no one is safe.',
    guide: 'Horror often overlaps with mystery and psychological thrillers. Check age ratings before you start; some series contain graphic violence.',
    related: ['mystery', 'psychological', 'supernatural', 'drama'],
  },
  {
    slug: 'isekai', name: 'Isekai', tenrai: '62', tint: '#38bdf8',
    short: 'Ordinary people transported or reborn into another world.',
    intro: 'Isekai means “another world”. A character is summoned, transported or reincarnated into a fantasy realm, often with game-like skills, and has to make a new life there.',
    guide: 'Some isekai are power fantasies with overpowered heroes; others are slow-burn survival or management stories. If you enjoy the reincarnation angle specifically, browse Recommendations by story.',
    related: ['fantasy', 'adventure', 'comedy', 'action'],
  },
  {
    slug: 'mystery', name: 'Mystery', tenrai: '7', tint: '#60a5fa',
    short: 'Detectives, conspiracies and puzzles you can solve along with the cast.',
    intro: 'Mystery anime hands you clues and asks you to keep up: locked-room cases, supernatural investigations, time loops and conspiracies that unravel over a season.',
    guide: 'Watch closely; many mysteries reward rewatching. The genre pairs naturally with psychological and supernatural stories when the puzzle is about the people involved.',
    related: ['psychological', 'supernatural', 'horror', 'drama'],
  },
  {
    slug: 'psychological', name: 'Psychological', tenrai: '40', tint: '#c084fc',
    short: 'Mind games, moral dilemmas and characters under pressure.',
    intro: 'Psychological anime is about what happens inside characters’ heads: manipulation, guilt, obsession and the slow erosion of certainty. The twists are usually personal rather than physical.',
    guide: 'Expect unreliable narrators and endings that invite debate. Pair it with mystery for cat-and-mouse thrillers or with drama for intense character studies.',
    related: ['mystery', 'drama', 'horror', 'sci-fi'],
  },
  {
    slug: 'romance', name: 'Romance', tenrai: '22', tint: '#fb7185',
    short: 'First crushes, slow burns and relationships worth rooting for.',
    intro: 'Romance anime follows relationships from awkward first conversations to commitment, across school stories, workplace romances, fantasy courtships and adult relationships.',
    guide: 'Romantic comedies keep things light; romance dramas lean into heartbreak. If you want a slow burn, look for series with a full season of character development before the confession.',
    related: ['comedy', 'drama', 'slice-of-life', 'fantasy'],
  },
  {
    slug: 'sci-fi', name: 'Sci-Fi', tenrai: '24', tint: '#22d3ee',
    short: 'Space operas, mecha, cyberpunk cities and near-future what-ifs.',
    intro: 'Science-fiction anime imagines other futures: giant robots, starships, artificial minds and societies reshaped by technology. Many genre-defining classics were made in anime first.',
    guide: 'Choose space opera for scale, cyberpunk for street-level stories about technology, or near-future sci-fi for ideas grounded in today. Psychological sci-fi asks what technology does to identity.',
    related: ['action', 'psychological', 'mystery', 'adventure'],
  },
  {
    slug: 'slice-of-life', name: 'Slice of Life', tenrai: '36', tint: '#4ade80',
    short: 'Everyday moments, cosy routines and small victories.',
    intro: 'Slice-of-life anime finds meaning in ordinary days: school clubs, part-time jobs, cooking, camping and friendships that grow without a villain in sight.',
    guide: 'These are the series to watch when you want to relax. Many are “iyashikei”, healing stories designed to be calming, and they blend easily with comedy and romance.',
    related: ['comedy', 'romance', 'drama', 'sports'],
  },
  {
    slug: 'supernatural', name: 'Supernatural', tenrai: '37', tint: '#818cf8',
    short: 'Spirits, demons and hidden powers just beneath everyday life.',
    intro: 'Supernatural anime adds ghosts, yokai, curses and secret powers to the real world. The tension comes from the ordinary and the impossible sharing the same streets.',
    guide: 'Supernatural action is full of exorcists and curse users; supernatural mysteries take a slower, eerier route. It sits between fantasy and horror.',
    related: ['action', 'mystery', 'horror', 'fantasy'],
  },
  {
    slug: 'sports', name: 'Sports', tenrai: '30', tint: '#34d399',
    short: 'Teams, rivalries and tournament arcs that make you care about every point.',
    intro: 'Sports anime turns matches into drama. Volleyball, football, basketball, swimming and more become stories about training, teamwork and the rival who pushes you further.',
    guide: 'You do not need to know the sport. The best sports anime explain the rules through the characters and make every match feel decisive.',
    related: ['drama', 'comedy', 'slice-of-life', 'action'],
  },
  {
    slug: 'suspense', name: 'Suspense', tenrai: '41', tint: '#f97316',
    short: 'Thrillers that keep you guessing until the final episode.',
    intro: 'Suspense anime runs on tension: deadly games, hidden identities and countdowns where one mistake ends everything.',
    guide: 'Pick suspense when you want to binge. It overlaps with psychological and mystery anime and often has the strongest cliffhangers in a season.',
    related: ['psychological', 'mystery', 'horror', 'drama'],
  },
  {
    slug: 'mecha', name: 'Mecha', tenrai: '18', tint: '#94a3b8',
    short: 'Giant robots, pilots and the wars they are built for.',
    intro: 'Mecha anime is about machines and the people inside them, from super-robot spectacle to grounded military stories about the cost of war.',
    guide: 'Real-robot mecha treat robots like military hardware; super-robot shows are louder and more heroic. Both sit under sci-fi.',
    related: ['sci-fi', 'action', 'drama', 'psychological'],
  },
  {
    slug: 'school', name: 'School', tenrai: '23', tint: '#fde047',
    short: 'Classrooms, clubs, festivals and the friendships made there.',
    intro: 'School anime uses classrooms and club rooms as a stage for comedy, romance, sport and even battle royales. Graduation gives every story a natural deadline.',
    guide: 'Combine school with romance for coming-of-age stories, or with supernatural for academies where the curriculum is magic.',
    related: ['slice-of-life', 'romance', 'comedy', 'sports'],
  },
  {
    slug: 'historical', name: 'Historical', tenrai: '13', tint: '#d6a35c',
    short: 'Samurai, empires and real eras reimagined.',
    intro: 'Historical anime takes place in real periods such as feudal Japan, Viking-age Europe or the Meiji era, sometimes faithfully, sometimes with a fantastical twist.',
    guide: 'Expect political intrigue and battles grounded in their era. Historical series often double as action or drama.',
    related: ['action', 'drama', 'adventure', 'romance'],
  },
];

export const FEATURED_GENRE_SLUGS = [
  'action', 'romance', 'isekai', 'fantasy', 'adventure', 'comedy', 'drama', 'horror',
  'mystery', 'psychological', 'sci-fi', 'slice-of-life', 'supernatural', 'sports',
];

const BY_SLUG = new Map(GENRES.map(genre => [genre.slug, genre]));

export function getGenre(slug) {
  return BY_SLUG.get(String(slug || '').toLowerCase()) || null;
}

export function getGenrePath(slugOrGenre) {
  const slug = typeof slugOrGenre === 'string' ? slugOrGenre : slugOrGenre?.slug;
  return `/genre/${encodeURIComponent(slug)}`;
}

export function getRelatedGenres(slug) {
  return (getGenre(slug)?.related || []).map(getGenre).filter(Boolean);
}

export function getGenreSeo(genre) {
  const title = `${genre.name} Anime: Best Series & Where to Start | Animoro`;
  const description = `${genre.intro.split('. ')[0]}. Browse popular and top-rated ${genre.name.toLowerCase()} anime on Animoro.`.slice(0, 158);
  return {
    title,
    description,
    heading: `${genre.name} anime`,
    canonical: `https://www.animoro.in${getGenrePath(genre)}`,
  };
}
