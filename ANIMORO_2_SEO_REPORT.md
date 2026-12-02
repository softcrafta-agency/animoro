# ANIMORO 2.0 — SEO report

## URL policy
No production URL changed. New canonical routes: `/discover`, `/genres`, `/genre/:slug` (18), `/recommendations`, `/schedule`, `/news`, `/terms`. `.html` duplicates of those redirect 301 to the clean URL; `/genre` → `/genres`; `/profile` → `/account.html` (307). Existing redirects (`/anime`→`/anime-list`, `/articles`→`/blogs.html`, `/anime-airing-today`→`/anime-calendar.html`, apex→www) untouched. Mirrored in `firebase.json`.

## Per-page
| Page | Title / meta | Canonical | Indexing |
|---|---|---|---|
| `/` | Original title + 135-char description kept; H1 changed to "Explore Beyond Anime." | `/` | index |
| `/anime-list` | Original title/description/H1 and "What is the Animoro Anime List?" guide + FAQ kept | `/anime-list` | index |
| `/anime/:slug` | Server-rendered by existing renderer; now injects `TVSeries`/`Movie` + `BreadcrumbList` JSON-LD | self | index |
| `/genre/:slug` | Server-rendered title, description, canonical, H1, original intro + guide, `CollectionPage` + breadcrumb JSON-LD | self | index |
| `/genres`, `/recommendations`, `/schedule`, `/news`, `/terms` | Unique title/description each | self | index |
| `/discover` | Canonical stays `/discover`; **noindex when any filter/query param is present** to avoid thin duplicate URLs | `/discover` | conditional |
| `/my-list`, `/account.html`, login/register | | self | noindex |

## Structured data
Organization/WebSite (home, unchanged), ItemList + FAQ (catalogue only), Anime detail graph, genre CollectionPage, BreadcrumbList. **No `aggregateRating`** — scores come from MyAnimeList, not Animoro users.

## Sitemap / robots / llms
Sitemap gained `/terms`, `/discover`, `/genres`, `/recommendations`, `/schedule`, `/news` and all 18 genre URLs (static list in `api/_lib/sitemap.js`; tests updated). `robots.txt` unchanged (still allows `/api/tenrai`). `llms.txt` lists the new routes.

## Content notes
Genre copy is original (unique per genre, covered by a test). Adult genres (Hentai/Erotica/Rx) are filtered out of discovery surfaces.

## Needs a human
Verify in Search Console after deploy; the H1 change on `/` is the only copy change to an indexed template.
