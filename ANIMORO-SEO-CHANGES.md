# Animoro SEO Changes

## Source changes

### Sitemap

Modified [api/_lib/sitemap.js](/C:/Users/shoai/Downloads/animoro/api/_lib/sitemap.js).

Removed these paths from the static sitemap bootstrap:

- `/hidden-gems/`
- `/hindi-dubbed-anime/`
- `/anime-status/multiple-seasons/`
- `/anime-by-theme/overpowered-mc/`

The collection routes remain available through collection cache entries only when the collection service marks them indexable and eligible.

### Anime discovery robots

Modified [api/_lib/anime-discovery.js](/C:/Users/shoai/Downloads/animoro/api/_lib/anime-discovery.js).

Canonical discovery responses now declare:

- Meta: `index, follow`
- `X-Robots-Tag: index, follow`

Unknown query variants now declare:

- Meta: `noindex, follow`
- `X-Robots-Tag: noindex, follow`

### Internal links

Updated static HTML templates to replace `/hidden-gems/` with `/anime/hidden-gems`.

Added crawler-visible links:

- [anime.html](/C:/Users/shoai/Downloads/animoro/anime.html): year 2027, year 2025, Comedy, Adventure, Psychological and Slice of Life discovery.
- [genres.html](/C:/Users/shoai/Downloads/animoro/genres.html): Suspense, Mecha, School, Historical, Comedy, Adventure, Psychological and Slice of Life.
- [manhwa.html](/C:/Users/shoai/Downloads/animoro/manhwa.html): the two sitemap Manhwa detail URLs.

### Regression tests

Modified:

- [api/_lib/anime-discovery.test.js](/C:/Users/shoai/Downloads/animoro/api/_lib/anime-discovery.test.js)
- [api/_lib/anime-routing.test.js](/C:/Users/shoai/Downloads/animoro/api/_lib/anime-routing.test.js)
- [api/_lib/sitemap.test.js](/C:/Users/shoai/Downloads/animoro/api/_lib/sitemap.test.js)
