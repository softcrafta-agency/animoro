# Cloudflare Migration Report

Status: **Partial migration; not ready for production deployment**

Date: 2027-01-02

## Summary

Added root-level Cloudflare Pages Functions for `/api/jikan` and
`/api/tenrai`. Both use Fetch API `Request`/`Response`, reuse the existing
provider/query-validation code, and have automated tests. Local Wrangler Pages
testing verified the four reported anime-list URLs return HTTP 200 with
non-empty data, and the built homepage returns HTTP 200.

This is not a complete Vercel migration. `/api/analytics-event`, the
Firestore-backed/admin API surface, SEO HTML routes, and image management do
not yet have Pages Functions. The current local runtime still returns 405 for
POSTs to `/api/analytics-event`, `/api/analytics`, and `/api/blogs`. Do not
deploy this partial migration as a production replacement.

## Route status

| Route(s) | Status | Evidence / remaining work |
| --- | --- | --- |
| `/api/jikan` | **Migrated and tested** | Focused mock tests cover unified global popular week, regional trending, search, AniList-to-Jikan fallback, method handling and validation. Local Pages runtime returned 200 with 20, 25 and 20 data rows for the three requested URLs. Regional ranking currently uses the existing provider-signal fallback only: its Firestore consented-view augmentation is not connected in Workers. |
| `/api/tenrai` | **Migrated and tested** | Focused tests cover valid anime data, query and response validation, method handling. Local Pages runtime returned 200 with 20 rows for the requested URL. Seasonal/upcoming/detail resources are wired through the existing URL/validation helpers but have not each been live-tested. |
| `/api/analytics-event` | **Not migrated / blocked** | Local Pages POST still returned 405. Consent proofs, Firestore transactions, quota writes, retention, bot filtering and ranking updates require a Cloudflare-compatible privileged Firestore/Auth integration. No such implementation or Cloudflare secret bindings were available to verify. |
| `/api/analytics` and `/api/ranking` | **Not migrated / blocked** | Analytics dashboards, rankings, admin status and live-event operation dispatch remain Vercel handlers using Firebase Admin. `/api/ranking` is a Vercel rewrite to this route. Local Pages POST returned 405; GET routes were not migrated. |
| `/api/mangadex` | **Not migrated** | Vercel rewrite to `/api/analytics?service=mangadex`; no Pages route. |
| `/api/seo-copilot` | **Not migrated** | Vercel rewrite to `/api/analytics?service=seo-copilot`; no Pages route or tested Groq/GSC bindings. |
| `/api/news-automation` | **Not migrated** | Vercel rewrite to `/api/analytics?service=news-automation`; uses Firebase Admin and Vercel cron authorization. |
| `/live-discovery.json`, `/live/:slug*`, live operation APIs | **Not migrated** | Vercel rewrites dispatch into `/api/analytics`; live discovery/admin/source/publication operations are not Pages Functions. |
| `/api/blogs` | **Not migrated** | Firebase-backed homepage/blog/news/category HTML rendering uses filesystem reads from `dist/`; local Pages POST returned 405. GET behavior has not been migrated or verified. |
| `/blog/:slug` | **Migrated locally; not deployed** | `functions/blog/[slug].js` renders the existing `blog.html` template via the Pages `ASSETS` binding and queries Firestore REST with a `status == published` rule-compatible filter. |
| `/api/article` | **Vercel-only** | The existing Node/Firebase Admin handler remains for Vercel; Cloudflare serves article URLs through `/blog/:slug` instead. |
| `/api/seo-page`, `/api/author/:slug`, anime/manhwa/upcoming/taxonomy/collection routes | **Not migrated** | Firebase-backed SSR/SEO route dispatch and Vercel rewrites remain. |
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
- The repository's browser editor uploads to Firebase Storage. The separate
  `/api/upload-image` endpoint is R2-backed; preserve existing Firebase Storage
  images and keep reference-protected deletion until an authorized replacement
  has been tested.

## Validation evidence

- `node --test tests\cloudflare-pages-functions.test.js`: **5 tests passed**.
- `npm run build`: **passed**. Vite emitted its existing large-chunk warning
  for the Firebase initialization chunk; build completed successfully.
- `npm test`: **322 tests passed, 0 failed**.
- `npm run lint`: **passed** (`tsc --noEmit`).
- Local Cloudflare Pages runtime (`wrangler pages dev dist`):
  - `GET /api/jikan?...resource=global-popular-week...`: **200**, 20 items.
  - `GET /api/jikan?...resource=regional-trending&region=IN...`: **200**, 25 items.
  - `GET /api/jikan?...resource=anime...`: **200**, 20 items.
  - `GET /api/tenrai?resource=anime...`: **200**, 20 items.
  - `GET /`: **200**, HTML.
  - `POST /api/analytics-event`, `/api/analytics`, `/api/blogs`: **405**; those
    functions are not migrated.
- No deployment or DNS change was made.

Follow-up validation after the article route implementation:

- `node --test tests\cloudflare-article.test.js`: **4 tests passed**.
- Local `wrangler pages dev dist` read five existing published articles from
  Firestore and returned **200** for each, with the expected article heading
  and slug-specific canonical URL. Direct browser navigation rendered the
  Tokyo Revengers article and its page title.
- Missing and unpublished article responses return **404** in focused tests.
- Internal article anchors are retained in the rendered article content.
- `/live` and `/manhwa/` return **200** locally. Removing the redundant
  `/live` to `/live.html` rewrite avoids Cloudflare's clean-URL redirect loop.
- `/anime/hidden-gems` remains **404** because the separate Cloudflare SEO
  Function has not been migrated; this article-route change does not intercept
  `/anime/*`.
- The current production Tokyo Revengers URL still returns **404**. No deploy
  was performed, so production has not been verified with this implementation.

## Remaining errors and required manual work

1. Complete the Cloudflare-compatible Firebase server adapter for Auth token
   verification and Firestore reads/writes/transactions using the existing
   project and collections. Preserve admin-document authorization and all
   analytics consent/rate-limit/ranking/retention behavior. Configure secrets
   only after this implementation is reviewed and tested.
2. Add and test `/api/analytics-event` as a Pages Function, including consent
   grant/revoke, all accepted event types, invalid inputs, bot/replay/quota
   cases and database writes. Until then, analytics ingestion is unavailable.
3. Migrate the other route families and all Vercel rewrites. Adapt HTML template
   reads to Cloudflare's Pages asset mechanism, and preserve status codes,
   canonical URLs and existing redirect behavior.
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

After all remaining routes and Firebase tests pass, configure Pages with:

- Build command: `npm run build`
- Build output directory: `dist`
- Functions directory: root-level `functions/` (Cloudflare Pages convention)
- Build-time public Firebase values and encrypted server bindings from
  [CLOUDFLARE_ENVIRONMENT_VARIABLES.md](./CLOUDFLARE_ENVIRONMENT_VARIABLES.md)

Local Pages Functions can be exercised with
`npx wrangler pages dev dist`. **Do not deploy this partial state to
Production**: multiple current Vercel-backed routes are absent from
`functions/`, and the analytics endpoint still fails its local POST test.
