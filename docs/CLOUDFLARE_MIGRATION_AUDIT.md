# Cloudflare Pages Migration Audit

Audit date: 2027-01-02

## Scope and current state

The production build is Vite (`npm run build`) with static output in `dist`.
There is no root-level `functions/` directory or Wrangler configuration in the
repository. Backend source remains under root-level `api/`, in the Vercel
serverless function shape. `vercel.json` contains the active rewrites, redirects,
headers, function asset inclusions, and two scheduled jobs. The similarly named
`netlify.toml` and `public/_redirects` are not Cloudflare Pages Function
configuration.

The working tree already contained unrelated local changes at audit time,
including a modified `.env.example`, a `.zip` file, and removed API test files.
They are not part of this migration and must not be restored or overwritten.
Local `.env.local` exists; its contents were not inspected or copied into this
document.

## Existing API routes and business logic

| Existing path | Current implementation / purpose | Vercel/Node coupling | Cloudflare migration status |
| --- | --- | --- | --- |
| `/api/jikan` | `api/jikan.js`; standard Jikan proxy and unified AniList/Jikan provider, popular-week and regional ranking feeds, search, season, upcoming, detail, cache and diagnostics. Regional ranking additionally calls Firebase Admin analytics. | Vercel `(request, response)` shape; Firebase Admin on the ranking branch. | Not yet migrated. |
| `/api/tenrai` | `api/tenrai.js`; validated Tenrai proxy, resource/query validation, timeout, response validation and cache headers. | Vercel `(request, response)` shape. | Not yet migrated. |
| `/api/analytics-event` | `api/analytics-event.js`; consent grant/revoke proof cookie, page-view/engagement/interaction tracking, identity and bot checks, event/session/visitor quotas, duplicate/replay handling, retention, daily summaries and anime ranking updates. | Vercel request/response shape; `Buffer`, `node:crypto`, Firebase Admin Firestore transactions and `process.env`. | Not yet migrated. |
| `/api/analytics` | `api/analytics.js`; public ranking and MangaDex endpoints; admin analytics and SEO Copilot; news automation; scheduled live discovery; live event pages, discovery, publication, review and source management; admin status. | Multiplexed Vercel handler; Firebase Admin, `process.env`, Node crypto/network/DNS/Undici in included libraries. | Not yet migrated. |
| `/api/blogs` | `api/blogs.js`; homepage/blog/news/category/discovery server-rendered HTML backed by published Firestore posts. | Vercel handler; filesystem template reads from `dist/`; Firebase Admin. | Not yet migrated. |
| `/api/article` | `api/article.js`; published article HTML and metadata, author, linked anime and related articles. | Vercel handler; filesystem template reads from `dist/`; Firebase Admin. | Not yet migrated. |
| `/api/seo-page` | `api/seo-page.js` + `api/_lib/seo-page.js` and `anime-discovery.js`; anime, manhwa, author, collection and taxonomy HTML/SEO pages. | Vercel handler; filesystem template reads; Firebase Admin; remote anime services. | Not yet migrated. |
| `/api/sitemap` | `api/sitemap.js`; sitemap from Firestore and eligible discovery paths from Tenrai. | Vercel handler; Firebase Admin. | Not yet migrated. |
| `/api/featured` | `api/featured.js`; published article feed and deferred cover images. | Vercel handler; Firebase Admin. | Not yet migrated. |
| `/api/article-slug` | `api/article-slug.js`; resolves/allocates legacy published article slugs. | Vercel handler; Firebase Admin writes. | Not yet migrated. |
| `/api/upload-image` | `api/upload-image.js`; authenticated image validation/upload. | Node `Buffer`, `node:crypto`, Vercel streamed request; AWS S3 SDK/R2. | Not yet migrated; currently uploads to R2, contrary to the requested Firebase Storage provider requirement. |
| `/api/delete-image` | `api/delete-image.js`; authenticated reference check and image deletion, supports Firebase Storage and R2. | Node `Buffer`, Vercel streamed request; Firebase Admin and AWS S3 SDK/R2. | Not yet migrated; must preserve reference protection and Firebase Storage behavior. |

Frontend call sites also use `/api/ranking` (Vercel rewrite to
`/api/analytics?mode=rankings`), `/api/mangadex` (rewrite to
`/api/analytics?service=mangadex`), `/api/seo-copilot`,
`/api/news-automation`, `/live-discovery.json`, `/blog/:slug`,
`/author/:slug`, anime/manhwa/upcoming/taxonomy/collection SEO routes, and
`/sitemap.xml`. These are rewrites to the multiplexed routes above rather than
separate `api/` files. Existing browser modules call `/api/jikan`,
`/api/tenrai`, `/api/analytics-event`, `/api/analytics`,
`/api/article-slug`, `/api/delete-image`, and `/api/mangadex`.

## Dependencies and runtime assumptions

- Runtime is configured as Node 22 in `package.json`; Vite 6 builds static
  multi-page HTML. Runtime dependencies include `firebase`, `firebase-admin`,
  `@aws-sdk/client-s3`, `undici`, `express`, and `sanitize-html`.
- `firebase-admin` is imported for Auth token verification, Firestore
  transactions/queries/writes, and Storage deletes. It is not a compatible
  drop-in Cloudflare Workers runtime SDK.
- Vercel handlers use Node response methods (`setHeader`, `statusCode`, `end`),
  `request.query`, and in upload/delete routes streamed Node request bodies.
- Node-only imports found in API dependencies include `node:crypto`,
  `node:net`, `node:dns/promises`, `node:fs/promises`, `node:path`,
  `firebase-admin/*`, and `undici`. The server-rendering handlers read files
  from `dist/` at runtime, which Pages Functions do not expose via Node
  filesystem APIs.
- `vercel.json` function `includeFiles` provisions runtime HTML/JSON files;
  Cloudflare requires bundled or static assets through the Pages asset binding
  instead.

## Firebase and image handling

- Browser configuration is read from `import.meta.env.VITE_FIREBASE_*` in
  `js/firebase-config.js`; app, Auth, Firestore, and Storage initialize through
  `js/firebase-app-init.js`, `js/auth-init.js`, and Firebase browser SDK modules.
  Vite embeds those build-time variables in the browser bundle. The current
  missing-config browser warning means the deployed Vite build did not receive
  one or more required values (or received placeholder/empty values); Pages
  runtime bindings alone cannot change an already-built bundle.
- The expected Firebase project is `animoro-b9268`. Firebase Auth and client
  Firestore/Storage use the browser SDK; admin APIs separately require
  `FIREBASE_SERVICE_ACCOUNT_JSON`, with a project-ID check in
  `api/_lib/firebase-admin.js` and admin-document authorization in
  `api/_lib/admin-auth.js`.
- Frontend article image uploads already use Firebase Storage through
  `js/firebase-storage-upload.js` and `js/firebase-storage-upload-core.js`.
  Existing server upload uses R2; image deletion supports both Firebase
  Storage and R2 and prevents deletion while referenced. Preserve existing
  Firebase objects; do not migrate or delete them as part of this project.
- Firestore rules and Storage rules are in `firestore.rules` and
  `storage.rules`; Firebase configuration files and emulation scripts support
  local testing. No Firebase project access/configuration was available for
  this source audit.

## Environment variable audit (names only)

| Variable(s) | Current use / classification |
| --- | --- |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` | Required public Vite build variables for Firebase client initialization. |
| `VITE_FIREBASE_MEASUREMENT_ID` | Optional public Vite build variable for Firebase Analytics. |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Required server-side secret for Firebase Admin-backed endpoints; incompatible with directly instantiating Firebase Admin in a Worker. |
| `FIREBASE_STORAGE_BUCKET` | Optional server-side bucket override for image deletion; public bucket name, not a credential. |
| `CRON_SECRET` | Optional server-side secret used to authorize scheduled automation. |
| `ANALYTICS_RATE_LIMIT_SECRET` | Server-side secret for analytics HMAC/rate-limit identifiers and consent proofs; analytics protection depends on valid configuration. |
| `ANIME_RANKING_MAX_READS` | Optional server-side ranking read ceiling. |
| `GROQ_API_KEY` | Optional server-side secret for SEO/news AI features. |
| `GROQ_MODEL`, `GROQ_INPUT_COST_PER_MILLION`, `GROQ_OUTPUT_COST_PER_MILLION` | Optional server-side model/cost settings. |
| `SEO_COPILOT_RATE_LIMIT` | Optional server-side request limit; source has a default. |
| `GSC_SERVICE_ACCOUNT_JSON` | Optional server-side Google Search Console service-account secret. |
| `GSC_SITE_URL` | Optional server-side Search Console property setting. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL`, `R2_PUBLIC_URL` | Existing optional R2 configuration for current server-side image management; access key and secret are sensitive. R2 conflicts with the requested Firebase Storage-only image provider and requires migration review. |
| `DISABLE_HMR` | Development-only Vite configuration. |
| `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `GCLOUD_PROJECT` | Development/emulator-only values; never configure these for production Pages. |
| `NODE_ENV`, `VERCEL_ENV` | Platform/runtime values referenced in server code; `VERCEL_ENV` preview behavior is Vercel-specific and needs an explicit Pages equivalent or removal after call-site review. |

`process.env` references also include the variables above in `api/` and its
libraries. The Vite config itself reads `DISABLE_HMR`. The `.env.example` file
was already modified in the worktree and was intentionally not changed during
the audit.

## Vercel-specific behavior and Cloudflare compatibility findings

1. File routing is incompatible: Pages Functions must be under root
   `functions/` and export Fetch API handlers. `api/` does not create Pages
   Functions.
2. The Vercel rewrites are responsible for both API aliases and SEO-rendered
   HTML routes. Replacing them without equivalent Pages routing/Functions
   changes would break existing URLs and indexing.
3. Vercel cron entries run live discovery and news automation. Pages Functions
   require Cloudflare Cron Triggers (or another scheduler) and secure bindings;
   `vercel.json` cron entries do not schedule Pages jobs.
4. Server-rendering functions expect runtime filesystem access and Vercel
   `includeFiles`. Cloudflare must serve the generated static templates via the
   Pages `ASSETS` binding or equivalent verified asset-loading approach.
5. Firebase Admin, Node crypto/network/DNS modules, Node body handling and
   S3/R2 SDK assumptions cannot be assumed to work in Workers merely by
   copying handlers. Firestore/Auth/admin behavior requires a compatible
   Firebase REST/OAuth or separately verified integration.
6. `process.env` must be replaced with the Pages `context.env` binding model in
   migrated Functions. Public `VITE_*` values must be configured for the build
   environment and a new production build/deploy is needed for browser code.
7. Upload route currently uses R2 although the browser upload helper uses
   Firebase Storage. This mismatch needs a deliberate Firebase Storage
   compatible implementation, without moving/deleting existing objects.

## Migration plan

1. Establish Fetch API adapters for `jikan` and `tenrai`, retaining their
   existing validation, provider services, response shapes, diagnostics,
   timeouts and cache semantics; make the Firebase-backed regional branch
   explicit rather than importing Firebase Admin into a Worker.
2. Migrate analytics-event with its full consent, validation, bot, abuse, rate
   limiting, retention and ranking protections. Use a Cloudflare-compatible
   Firebase REST/OAuth implementation or explicitly report blockers; do not
   weaken authorization or silently skip Firestore writes.
3. Migrate remaining APIs and Vercel aliases, including HTML asset access and
   SEO routes, then replace scheduled jobs with Cloudflare scheduling while
   retaining existing authentication.
4. Adapt image upload/deletion to Firebase Storage while preserving
   authorization, file-signature validation, image-reference checks and
   metadata behavior. Do not modify Firebase data or migrate stored objects.
5. Configure Pages build-time public Firebase values and server bindings using
   Cloudflare environment configuration; keep service credentials server-only
   and emulator settings local.
6. Add focused Fetch API tests and run project test/build/lint plus local Pages
   Functions tests. Test Firebase behavior against emulators or configured
   Firebase access before classifying it as tested.

## Testing requirements

- Verify the listed unified Jikan resources (global popular week, regional
  trending, anime search), Tenrai anime search, validation failures, provider
  fallback, timeout, and cache/diagnostic headers.
- Verify analytics POST consent grant/revoke, page views, engagement,
  interactions, invalid payloads, bots, replay handling, quota/rate limiting,
  ranking updates and retention fields.
- Test client Firebase initialization, Auth, Firestore reads/writes, public
  Storage image access, admin token and `admins/{uid}` authorization, without
  changing production data.
- Test all static and dynamic public URLs, SEO metadata/canonicals, sitemap,
  admin login/panel, image upload/delete protection, and scheduled-job
  authorization.
- Run `npm run build`, `npm test`, `npm run lint`, and a local Cloudflare Pages
  Functions runtime test. A Vite build does not verify Pages routes.

## Audit conclusion

The currently reported `/api/jikan` and `/api/tenrai` 404s and
`/api/analytics-event` 405 are consistent with the absence of root-level Pages
Functions. The Firebase warning is consistent with missing build-time Vite
variables; it cannot be fixed by adding only runtime Worker secrets. Most
Firestore-backed routes are not safely migratable by copying files because
their Firebase Admin, Vercel request/response, filesystem, Node, and route
rewrite dependencies must each be addressed.
