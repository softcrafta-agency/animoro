export const MY_LIST_TABS = [
  { id: 'all', label: 'All' },
  { id: 'anime', label: 'My Anime' },
  { id: 'articles', label: 'Saved Articles' },
  { id: 'favourites', label: 'Favourites' },
  { id: 'read-later', label: 'Read Later' },
  { id: 'history', label: 'Reading History' },
];

export function getLibraryTimestamp(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

export function getLibraryTabCounts(counts) {
  return {
    all: (counts.anime || 0) + (counts.articles || 0) + (counts.comics || 0),
    anime: counts.anime || 0,
    articles: counts.articles || 0,
    favourites: counts.favourites || 0,
    'read-later': counts.readLater || 0,
    history: counts.history || 0,
  };
}

export function filterLibraryItems(items, { tab = 'all', type = 'all', query = '' } = {}) {
  const normalizedQuery = String(query).trim().toLocaleLowerCase();
  return items.filter(item => {
    const itemType = item.kind === 'article' ? 'article'
      : item.kind === 'comic' ? 'comic'
        : 'anime';
    if (tab === 'anime' && itemType !== 'anime') return false;
    if (tab === 'articles' && itemType !== 'article') return false;
    if (tab === 'read-later' && item.collection !== 'readLater') return false;
    if (tab === 'history' && item.collection !== 'history') return false;
    if (tab === 'favourites' && item.collection !== 'favourites') return false;
    if (type !== 'all' && itemType !== type) return false;
    if (!normalizedQuery) return true;
    const searchable = [
      item.title,
      item.japaneseTitle,
      item.originalTitle,
      ...(Array.isArray(item.genres) ? item.genres : []),
      ...(Array.isArray(item.categories) ? item.categories : []),
      item.excerpt,
    ].join(' ').toLocaleLowerCase();
    return searchable.includes(normalizedQuery);
  });
}

export function sortLibraryItems(items, sort = 'recent-added') {
  const sorted = [...items];
  if (sort === 'alphabetical') {
    return sorted.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' }));
  }
  if (sort === 'publication-date') {
    return sorted.sort((a, b) => getLibraryTimestamp(b.publishedAt) - getLibraryTimestamp(a.publishedAt));
  }
  if (sort === 'recent-updated') {
    return sorted.sort((a, b) => getLibraryTimestamp(b.updatedAt || b.addedAt) - getLibraryTimestamp(a.updatedAt || a.addedAt));
  }
  return sorted.sort((a, b) => getLibraryTimestamp(b.addedAt || b.lastOpenedAt) - getLibraryTimestamp(a.addedAt || a.lastOpenedAt));
}
