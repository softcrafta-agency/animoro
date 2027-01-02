# Cloudflare Migration Report

Status: **Partial migration; not ready for production deployment**

Date: 2027-01-02

## Summary

Added root-level Cloudflare Pages Functions for `/api/jikan`, `/api/tenrai`,
`/api/mangadex`, `/blog/:slug`, `/anime/:slug`, and `/manhwa/:slug`. The detail
routes use Cloudflare Fetch APIs, the Pages `ASSETS` binding, public Firestore
REST reads, and existing provider/rendering code rather than Vercel handlers
or Firebase Admin. Local unit tests and Wrangler Pages testing cover dynamic
route rendering, SEO, visibility, slug validation, missing records, and
browser hydration.

This is not a complete Vercel migration. `/api/analytics-event`, the
Firestore-backed/admin API surface, non-detail SEO routes, and image
management do not yet have Pages Functions. Do not deploy this partial
migration as a production replacement.

## Manhwa production diagnosis

The live request was traced on 2027-01-02:

- `GET /manhwa/falling-for-it--195198` returns **503** with the Manhwa
  Function's `Comics Temporarily Unavailable` HTML. The Pages Function is
  therefore executing; this is not a static-route 404.
- `GET /api/mangadex?...` returns **404**. Vercel previously rewrote
  `/api/mangadex` to `/api/analytics?service=mangadex`; Cloudflare did not
  migrate that Vercel rewrite or the corresponding MangaDex handler.
- Production `GET /api/jikan?...resource=global-popular-week...` returns 503
  with provider diagnostics `anilist:Error` and `jikan:Error`, while
  `/api/tenrai?...` returns 200. A direct AniList detail query succeeds from
  the workstation and from the production browser. The same full Manhwa
  detail service query succeeds in the local Node runtime.
- A direct MangaDex API request from the production browser returns **403**
  with `Bot challenge not passed`. The existing proxy's Animoro `User-Agent`
  receives **200** from the workstation, and the new Pages Function preserves
  that header. The deployed Worker still needs an upstream check. AniList-
  backed Manhwa listing sections render in the browser, with MangaDex metadata
  marked temporarily unavailable because its Pages route is not deployed.

Together this shows two migration failures: the MangaDex API route was
missing, and AniList/Jikan server-side provider requests fail in the deployed
Cloudflare runtime. The public Worker response does not include the underlying AniList/Jikan
provider HTTP status, and no Cloudflare dashboard/log access was available to
identify whether the cause is provider-side blocking, an upstream response, or
another egress issue. MangaDex's browser response explicitly identifies its
bot challenge, while the existing proxy User-Agent succeeds from the
workstation; the Pages proxy still needs a post-deployment check to confirm
how that upstream treats Worker requests. This is not a Firebase, Manhwa ID,
or static asset binding failure. No API key or Firebase secret is required
for these public metadata calls.

The Manhwa detail Function now falls back to the existing Manhwa template on
unconfirmed provider failures, allowing its existing browser client to retry
the same metadata request from the user's browser. Confirmed missing records
remain 404. The Pages MangaDex proxy now uses the existing validation,
normalization, timeout, and cache helpers. These source changes are **not
deployed yet**.

The broader Vercel migration is still incomplete. `vercel.json` includes
additional API rewrites, cron jobs, and runtime asset inclusions that Cloudflare
does not apply automatically. The old `api/seo-page.js` is not a drop-in Worker
handler: it imports Node filesystem and path modules and initializes Firebase
Admin. Those other route families still need native Pages Functions and
Fetch-compatible adapters.

## Route status

| Route(s) | Status | Evidence / remaining work |
| --- | --- | --- |
| `/api/jikan` | **Migrated and tested** | Focused mock tests cover unified global popular week, regional trending, search, AniList-to-Jikan fallback, method handling and validation. Local Pages runtime returned 200 with 20, 25 and 20 data rows for the three requested URLs. Regional ranking currently uses the existing provider-signal fallback only: its Firestore consented-view augmentation is not connected in Workers. |
| `/api/tenrai` | **Migrated and tested** | Focused tests cover valid anime data, query and response validation, method handling. Local Pages runtime returned 200 with 20 rows for the requested URL. Seasonal/upcoming/detail resources are wired through the existing URL/validation helpers but have not each been live-tested. |
| `/api/analytics-event` | **Not migrated / blocked** | Local Pages POST still returned 405. Consent proofs, Firestore transactions, quota writes, retention, bot filtering and ranking updates require a Cloudflare-compatible privileged Firestore/Auth integration. No such implementation or Cloudflare secret bindings were available to verify. |
| `/api/analytics` and `/api/ranking` | **Not migrated / blocked** | Analytics dashboards, rankings, admin status and live-event operation dispatch remain Vercel handlers using Firebase Admin. `/api/ranking` is a Vercel rewrite to this route. Local Pages POST returned 405; GET routes were not migrated. |
| `/api/mangadex` | **Implemented locally; not deployed** | New `functions/api/mangadex.js` preserves search/detail requests, validates query and provider responses, applies timeouts, and retains existing cache headers. |
| `/api/seo-copilot` | **Not migrated** | Vercel rewrite to `/api/analytics?service=seo-copilot`; no Pages route or tested Groq/GSC bindings. |
| `/api/news-automation` | **Not migrated** | Vercel rewrite to `/api/analytics?service=news-automation`; uses Firebase Admin and Vercel cron authorization. |
| `/live-discovery.json`, `/live/:slug*`, live operation APIs | **Not migrated** | Vercel rewrites dispatch into `/api/analytics`; live discovery/admin/source/publication operations are not Pages Functions. |
| `/api/blogs` | **Not migrated** | Firebase-backed homepage/blog/news/category HTML rendering uses filesystem reads from `dist/`; local Pages POST returned 405. GET behavior has not been migrated or verified. |
| `/blog/:slug` | **Migrated locally; not deployed** | `functions/blog/[slug].js` renders the existing `blog.html` template via the Pages `ASSETS` binding and queries Firestore REST with a `status == published` rule-compatible filter. |
| `/api/article` | **Vercel-only** | The existing Node/Firebase Admin handler remains for Vercel; Cloudflare serves article URLs through `/blog/:slug` instead. |
| `/anime/:slug` detail pages | **Migrated locally; not deployed** | `functions/anime/[slug].js` queries only published manual anime records using public Firestore REST, then uses the existing AniList/Jikan providers with the existing Tenrai fallback. It renders `anime.html`, hydrates the existing anime client, and retains canonical metadata and JSON-LD. No Firebase Admin or service-account credential is used. |
| `/manhwa/:slug` detail pages | **Implemented locally; not deployed** | `functions/manhwa/[slug].js` server-renders when providers work and returns the existing browser-hydrated template on transient provider errors. Confirmed missing records remain 404. |
| `/anime.html/:slug*`, `/manhwa.html/:slug*` | **Alias redirects added; not deployed** | Cloudflare `_redirects` maps legacy HTML paths to clean detail URLs. |
| `/anime/genre/:slug`, `/anime/year/:year`, `/anime/season/:slug`, `/anime/type/:slug`, `/anime/top-rated`, `/anime/most-popular`, `/anime/hidden-gems` | **Not migrated** | These are separate Vercel discovery routes, not anime detail slugs. For example, `/anime/hidden-gems` still returns 404 locally. |
| `/api/seo-page`, `/api/author/:slug`, upcoming anime details, genre and collection routes | **Not migrated** | These remain Vercel rewrites/handlers. The anime detail Function does not port the separate discovery/collection handlers. |
| `/api/sitemap` and `/sitemap.xml` | **Not migrated** | Firestore-backed route and Vercel rewrite remain. |
| `/api/featured` | **Not migrated** | Firestore-backed route; no Pages function. |
| `/api/article-slug` | **Not migrated** | Firestore read/write route; no Pages function. |
| `/api/upload-image` | **Not migrated** | Current server route writes to R2. The browser editor already uploads directly to Firebase Storage. A tested Cloudflare-compatible Firebase Storage replacement is required before removing R2 code/config. |
| `/api/delete-image` | **Not migrated** | Current handler uses Firebase Admin authorization, reference checks and Firebase Storage/R2 deletes; no Pages-compatible implementation. |

## Firebase and image findings

- Local `.env.local` contains all six required public Firebase build-variable
  names; values were intentionally not displayed. `npm run build` succeeded
  with that local configuration. This does not establish that Cloudflare
  Preview or Production build variables are configured.
- Firebase client initialization, Auth, Firestore, Storage rules and browser
  upload code were inspected. The full Node test suite passes. No live Auth
  login, Firestore write, Storage access, or admin authorization was exercised;
  a read-only public Firestore query for published posts was exercised by the
  Pages article route.
- Firebase Admin operations are not migrated. Do not expose
  `FIREBASE_SERVICE_ACCOUNT_JSON` in browser code or assume the Admin SDK works
  in a Worker.
- The `/blog/:slug` Pages Function uses the Firestore REST API without service
  account credentials. Its query explicitly filters to published posts, and
  the handler rechecks the public-article visibility fields before rendering.
  Draft previews remain unavailable to anonymous visitors.
- The `/anime/:slug` Function uses Firestore REST only for the public manual
  anime collection and rechecks published visibility/deletion/private flags.
  Provider-backed public catalogue data uses existing AniList/Jikan code and
  the existing Tenrai fallback; no credentials are exposed to clients.
- The repository's browser editor uploads to Firebase Storage. The separate
  `/api/upload-image` endpoint is R2-backed; preserve existing Firebase Storage
  images and keep reference-protected deletion until an authorized replacement
  has been tested.

## Validation evidence

- `node --test tests\cloudflare-pages-functions.test.js`: **5 tests passed**.
- `npm run build`: **passed**. Vite emitted its existing large-chunk warning
  for the Firebase initialization chunk; build completed successfully.
- `npm test`: **329 tests passed, 0 failed**.
- `npm run lint`: **passed** (`tsc --noEmit`).
- `node --test tests/cloudflare-mangadex.test.js tests/cloudflare-dynamic-routes.test.js`:
  **11 tests passed**, including MangaDex search/detail validation, upstream
  errors, timeout, HEAD, Manhwa SSR, provider-error fallback, canonical paths,
  and SEO.
- Latest `npm test`: **333 tests passed, 0 failed**.
- Latest `npm run build`: **passed**; Vite emitted its existing large-chunk
  warning for the Firebase initialization chunk.
- Local Cloudflare Pages runtime (`wrangler pages dev dist`):
  - `GET /api/jikan?...resource=global-popular-week...`: **200**, 20 items.
  - `GET /api/jikan?...resource=regional-trending&region=IN...`: **200**, 25 items.
  - `GET /api/jikan?...resource=anime...`: **200**, 20 items.
  - `GET /api/tenrai?resource=anime...`: **200**, 20 items.
  - `GET /`: **200**, HTML.
  - `POST /api/analytics-event`, `/api/analytics`, `/api/blogs`: **405**; those
    functions are not migrated.
- No deployment or DNS change was made.

Live request checks performed during this continuation:

- Production `/manhwa/falling-for-it--195198`: **503** before these changes.
- Production `/api/mangadex`: **404** before these changes.
- Production `/api/jikan` AniList/Jikan provider request: **503** with both
  upstreams reported unavailable.
- Production `/api/tenrai`: **200**.
- AniList GraphQL detail query from the production browser: **200**.
- MangaDex API call from the production browser: **403**, bot challenge.
- Production Manhwa listing browser check: AniList-backed title sections load;
  the UI reports MangaDex metadata as temporarily unavailable.
- MangaDex request with the existing Animoro proxy User-Agent from the
  workstation: **200**, valid JSON.
- No deployment was made, so the new Pages MangaDex route and browser fallback
  cannot yet be confirmed against production. Wrangler is not a direct
  dependency in this repository; the focused Fetch API tests were run locally.

Dynamic-route follow-up validation:

- `node --test tests\cloudflare-article.test.js tests\cloudflare-dynamic-routes.test.js`:
  **11 focused tests passed**.
- Tests cover five published blog slugs, three provider-backed anime details,
  published Firestore editorial records, unpublished/missing records,
  canonical redirects, SEO tags, JSON-LD, client hydration data, and manhwa
  rendering.
- Local `wrangler pages dev dist` returned **200** for both requested blog
  examples, `/anime/one-piece`, `/anime/bleach`, `/anime/naruto`, the featured
  manhwa detail, `/anime-list`, `/upcoming-anime`, `/manhwa/`, and `/live`.
  Existing published article HTML and canonical URLs were present. Deliberately
  nonexistent blog and anime slugs returned **404**.
- Browser validation opened `/anime/one-piece` directly, refreshed it, and
  confirmed the hydrated detail view remained visible. Clicking an internal
  anime link navigated to `/anime/naruto` and rendered its detail. Direct
  navigation to the featured manhwa rendered its title and detail section.
- `npm test`: **329 tests passed, 0 failed**; `npm run lint` and
  `npm run build`: **passed**. Vite retains the existing large-chunk warning.
- A read-only query of the currently published Firestore posts supplied five
  live test slugs: `best-romance-anime-2026`,
  `rebuild-of-evangelion-movies-netflix-december-18`,
  `dan-da-dan-season-3-space-globalists-arc`,
  `undead-unluck-season-2-2028-teaser-visual`, and
  `top-strongest-anime-villains-of-all-time`. All five returned **200** with
  matching canonical URLs in local Wrangler Pages and on production.
- No deployment was made by this session, so the live article behavior cannot
  be attributed to these source changes or taken as proof that every published
  article works. At that earlier follow-up checkpoint, production
  `/anime/one-piece` and the featured manhwa URL returned **404**. The
  2027-01-02 continuation above rechecked them: `/anime/one-piece` returns
  **200**, while the Manhwa example returns **503** before the current source
  fix is deployed.

## Remaining errors and required manual work

1. Complete the Cloudflare-compatible Firebase server adapter for Auth token
   verification and Firestore reads/writes/transactions using the existing
   project and collections. Preserve admin-document authorization and all
   analytics consent/rate-limit/ranking/retention behavior. Configure secrets
   only after this implementation is reviewed and tested.
2. Add and test `/api/analytics-event` as a Pages Function, including consent
   grant/revoke, all accepted event types, invalid inputs, bot/replay/quota
   cases and database writes. Until then, analytics ingestion is unavailable.
3. Migrate the remaining route families and Vercel rewrites, including author,
   upcoming anime, anime taxonomy/discovery, collection, live, sitemap, and
   article-list endpoints. Adapt HTML template reads to Cloudflare's Pages
   asset mechanism, and preserve status codes, canonical URLs, and redirects.
4. Replace Vercel cron configuration with Cloudflare Cron Triggers only after
   scheduled handlers and `CRON_SECRET` validation are migrated and tested.
5. Migrate R2-backed image upload behavior to Firebase Storage without
   modifying existing objects; retain admin authorization, upload validation,
   reference checks and safe deletion behavior.
6. An authorized Cloudflare operator must set the public `VITE_FIREBASE_*`
   values as build variables in both Preview and Production and server secrets
   as encrypted bindings. The Cloudflare dashboard was not inspected, so
   current binding presence is unknown. Keep local emulator variables out of
   production.
7. Run Firebase emulator/live-safe tests for Auth, Firestore, Storage and admin
   access; test all listed website pages/routes; then rerun build, full tests,
   lint and local Pages tests.

## Deployment preparation

After the remaining routes and Firebase tests pass, configure Pages with:

- Build command: `npm run build`
- Build output directory: `dist`
- Functions directory: root-level `functions/` (Cloudflare Pages convention)
- Build-time public Firebase values and encrypted server bindings from
  [CLOUDFLARE_ENVIRONMENT_VARIABLES.md](./CLOUDFLARE_ENVIRONMENT_VARIABLES.md)

Local Pages Functions can be exercised with
`npx wrangler pages dev dist`. **Do not deploy this partial state to
Production**: multiple current Vercel-backed routes are absent from
`functions/`, and the analytics endpoint is still not migrated.
