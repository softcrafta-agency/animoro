# Animoro Anime SEO Architecture Audit

Audit date: 2026-12-18

## Existing implementation

- `/anime-list` is a static Vite page with dynamic catalogue JavaScript, metadata, canonical output and CollectionPage/BreadcrumbList/ItemList JSON-LD.
- `/anime/:slug` is served through `api/seo-page.js`, with server-rendered anime metadata and Anime detail structured data.
- Existing `/genre/:slug` routes have original genre copy and server-rendered metadata.
- `/discover`, `/schedule`, upcoming anime and the anime calendar have dedicated templates and existing client integrations.
- `api/sitemap.js` includes static paths, published Firestore anime/upcoming records, article and author pages.
- `public/robots.txt` blocks `/api/` and declares `/sitemap.xml`.
- Vercel has canonical-host redirects and legacy-route redirects.
- The existing code preserves Tenrai/MyAnimeList attribution and normalizes source-provided values.

## Findings and risks

- The broad `/anime/:slug*` rewrite can intercept newly requested anime discovery paths unless more-specific rewrites are placed before it.
- The existing sitemap's anime entries are Firestore-based; Tenrai detail URLs that exist outside that collection are not guaranteed to be represented.
- `/anime/genre/:slug`, year, season, type and curated catalogue routes did not exist as a complete server-rendered architecture.
- Catalogue list pages depend heavily on client JavaScript for meaningful results; crawlable SSR result anchors should be provided for curated discovery views.
- Search/filter query combinations are not suitable for blanket indexing and should remain noindex when exposed.
- Detail metadata is generated only when source fields exist, but more complete Jikan/Tenrai relation, producer and source-field coverage needs source-shape validation.
- Canonical and redirect behavior should be checked after deployment, especially canonical slugs and legacy `/anime.html/:slug*` routes.

## Implemented in this phase

- Added server-rendered, source-backed discovery handlers for:
  - `/anime/genre/:slug`
  - `/anime/year/:year`
  - `/anime/season/:slug`
  - `/anime/type/:slug`
  - `/anime/top-rated`
  - `/anime/most-popular`
  - `/anime/hidden-gems`
- Discovery pages are returned only when at least 12 source records are available; empty or undersized catalogues receive a non-indexable 404 response.
- Discovery HTML includes real crawlable title links, available images, metadata, canonical URLs, BreadcrumbList and ItemList JSON-LD.
- Existing detail and `/genre/:slug` routes remain unchanged.

## Remaining post-deployment work

1. Confirm Vercel rewrite precedence and all required routes in a production crawl.
2. Add discovery URLs to the sitemap only when their live data threshold and canonical route are confirmed.
3. Add server-side pagination and sitemap coverage for large Tenrai/Firestore anime catalogues.
4. Validate source-specific title, title-alternative, relation, producer and rating fields against the live payload shape.
5. Run Lighthouse/PageSpeed and Search Console validation; lab and field Core Web Vitals measurements require deployed data.
6. Audit live external poster responses, dimensions and alt text.

## Phase 2 completion status

- Discovery rewrites precede `/anime/:slug*` in `vercel.json`, preventing structured discovery paths from being interpreted as detail slugs.
- Discovery handlers support source-paginated 24-result pages with bounded `page` values and canonical URLs that include a page number only after page one.
- Discovery, genre, year, season, type and curated URLs are considered for sitemap inclusion only when the live source returns at least 12 usable records.
- Tenrai list/detail payload probes returned HTTP 200 and the renderer assumptions are supported: `mal_id`, titles, images, genres, studios, producers, source, episodes, dates, relations and pagination fields are present when supplied.
- Missing optional fields remain omitted; normalized producers were added to detail metadata and JSON-LD where source data exists.
- Unknown query-string parameters receive `noindex, follow` and canonicalize to the curated route.
- Local route precedence, pagination, sitemap deduplication and focused SEO tests pass. Deployed rewrite and HTTP status behavior cannot be claimed until the updated build is deployed.
