# Animoro Environment & API Readiness Audit

Date: 2026-12-22
Scope: source/config audit only. No Vercel configuration, `.env.local`, database records, deployments or pushes were changed.

## 1. API integration inventory

| Integration | Environment variable(s) | Files | Required/optional | Secret/public | Project status |
|---|---|---|---|---|---|
| Firebase Web/Auth/Firestore/Storage | `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID` | `js/firebase-config.js`, `js/firebase-init.js`, Firebase modules/pages | Required for Firebase features | Public client configuration (`VITE_*`; Firebase API key/IDs are not server secrets) | Already wired in source; missing config is detected by `isConfigPlaceholder`/UI messages |
| Firebase Admin SDK | `FIREBASE_SERVICE_ACCOUNT_JSON` | `api/_lib/firebase-admin.js`, scripts and server APIs | Required for server/Admin/Firestore APIs | Secret server-only | Already wired; JSON/credential handling exists |
| Firebase storage bucket override | `FIREBASE_STORAGE_BUCKET`, fallback `VITE_FIREBASE_STORAGE_BUCKET` | `api/delete-image.js` | Conditional/optional | Bucket name is not a secret; server override is server config | Already wired |
| Tenrai | None in source | `api/_lib/tenrai.js`, `api/tenrai.js`, `js/anime-api.js`, sitemap/analytics callers | Required for working anime catalogue fallback | No project API-key env var observed | Public unauthenticated integration in source; no new key indicated |
| Jikan | None in source | `api/_lib/jikan.js`, `api/_lib/anime-providers/jikan.js`, `api/jikan.js`, `js/jikan-service.js`, news discovery | Required/optional depending feature; public proxy/fallback | No key observed for these public endpoints | Public unauthenticated integration; no new key indicated |
| AniList | None in source | `api/_lib/anime-providers/anilist.js`, `api/_lib/news-discovery.js`, `js/manhwa-api.js`, manhwa service | Required/optional provider and public read integration | Public GraphQL endpoint; no key env var observed | Already wired; no new key indicated |
| MangaDex | None in source | `js/manhwa-mangadex-api.js`, `js/manhwa-service.js` | Optional for manhwa discovery | Public API; no key env var observed | Already wired; no new key indicated |
| YouTube | No Data API env var; URL/iframe integration only | `js/anime.js`, `js/live.js`, `js/admin-editor.js`, article/live renderers | Optional where embeds/URLs are used | Public embed URLs; no Data API key observed | No YouTube Data API integration found; no key is indicated |
| Groq SEO/news | `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_INPUT_COST_PER_MILLION`, `GROQ_OUTPUT_COST_PER_MILLION`, `SEO_COPILOT_RATE_LIMIT` | `api/_lib/seo-copilot.js`, news automation | Conditional for SEO/news generation | Secret server-only | Already wired; missing key/model produce explicit errors |
| Google Search Console | `GSC_SERVICE_ACCOUNT_JSON`, `GSC_SITE_URL` | `api/_lib/seo-copilot.js` | Optional | Service-account JSON secret; site URL public config | Already wired; status and missing-config messages exist |
| Cloudflare R2 | `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL` or legacy `R2_PUBLIC_URL` | `api/_lib/r2.js` and R2-dependent APIs/scripts | Optional legacy image-management integration | Account/bucket/public URL mostly configuration; access key/secret are server secrets | Already wired and validated when used |
| Analytics/IP rate limit | `ANALYTICS_RATE_LIMIT_SECRET` | `api/analytics-event.js` | Required for analytics ingestion | Server secret | Already wired; rejects secrets shorter than 32 bytes |
| Vercel Cron | `CRON_SECRET` | `api/analytics.js`, `api/_lib/live-discovery-handler.js`, `api/_lib/news-automation-handler.js` | Required for protected cron/scheduled operations | Server secret | Already wired |
| Anime ranking ceiling | `ANIME_RANKING_MAX_READS` | `api/analytics.js`, tests | Optional | Server configuration | Already referenced |
| Server admin authorization | No override variable | `api/_lib/admin-auth.js`, `api/_lib/admin-status.js` | Required for admin APIs | Firebase ID token plus `admins/{uid}` role document | Server APIs require `role: admin`; no UID/email bypass |
| Live official-source synchronization | No dedicated key env var observed | `api/_lib/live-*`, RSS/HTTP official-source modules | Depends on source; often public HTTP/RSS | Source credentials should remain server-only if later introduced | No evidence of a currently required live API key |
| News RSS/Jikan/AniList discovery | No dedicated keys for public Jikan/AniList/RSS observed | `api/_lib/news-discovery.js` | Conditional feature | Public read endpoints; Groq key is separate for draft generation | Groq and public providers; no new provider key indicated |
| Vite/local development | `DISABLE_HMR` | `vite.config.ts` | Optional | Public/build config | Already wired |
| Emulator/local scripts | `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `GCLOUD_PROJECT` | emulator scripts | Local-only optional | Emulator configuration, not production secrets | Already wired |
| Vercel/platform | `NODE_ENV`, `VERCEL_ENV` | server code | Platform-provided | Public/platform metadata | Should not be manually maintained in normal Vercel setup |

The local `.env.local` contains Firebase Web names plus `VERCEL_OIDC_TOKEN`, but no values are reproduced here. `VERCEL_OIDC_TOKEN` is a local/Vercel credential and was not referenced by repository source as an application integration.

## 2. Exact source environment references

The `.env.example` now includes project-defined variables referenced in source:

- Firebase: `VITE_FIREBASE_*`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_STORAGE_BUCKET`
- Server/jobs: `CRON_SECRET`, `ANALYTICS_RATE_LIMIT_SECRET`, `ANIME_RANKING_MAX_READS`
- Admin: Firebase service account and `admins/{uid}` role document; no override variables
- Groq: `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_INPUT_COST_PER_MILLION`, `GROQ_OUTPUT_COST_PER_MILLION`, `SEO_COPILOT_RATE_LIMIT`
- Search Console: `GSC_SERVICE_ACCOUNT_JSON`, `GSC_SITE_URL`
- R2: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL`, `R2_PUBLIC_URL`
- Vite/local: `DISABLE_HMR`, emulator hosts and `GCLOUD_PROJECT`

No Tenrai, Jikan, AniList, MangaDex or YouTube Data API environment variable is referenced in repository source. No key should be added for those integrations unless a provider or code change explicitly introduces authenticated endpoints.

## 3. Missing configuration / validation observations

- Firebase Web: `firebase-config.js` checks key/project/auth/app placeholders but does not require storage or measurement; appropriate for Firebase features that do not use those services. UI and initialization messages exist.
- Firebase Admin: `firebase-admin.js` checks only for presence, JSON parsing may throw uncaught, and malformed credentials do not receive one consistent safe validation message.
- Groq: explicit missing-key/model validation exists in `api/_lib/seo-copilot.js`.
- GSC: missing configuration has a status-oriented message, but malformed JSON may throw rather than use a uniform safe response.
- R2: configuration and HTTPS/public URL validation exists.
- Analytics: insufficient/missing secret returns 503 and logs a safe server message.
- Cron: missing `CRON_SECRET` is generally a denied/configuration condition rather than startup validation.
- Emulator: scripts have operational assertions/messages, but not production configuration.

## 4. Security

- `.env` and local secret files are ignored. `.env.example` is explicitly not ignored and is tracked.
- Firebase Web `VITE_*` values are browser-visible/public; only public Firebase configuration should use them.
- No API credentials or keys were copied from `.env.local` or Vercel.
- No YouTube Data API key or provider key was found embedded in frontend code.
- R2 account/public examples in the previous `.env.example` were replaced with placeholders.

## 5. `.env.example` status

Created/updated at project root. It contains safe placeholders and comments, grouped by service, and separates public Vite Firebase configuration, server secrets, optional integrations, and local-only emulator values.

## 6. Vercel instructions

Add a variable only if source or live logs show it is genuinely required:

1. Preserve existing Firebase Web `VITE_*`, Firebase Admin `FIREBASE_SERVICE_ACCOUNT_JSON`, Cron, analytics, Groq/GSC/R2 variables already working in Vercel.
2. Do not add Tenrai, Jikan, AniList, MangaDex or YouTube Data API keys unless provider documentation/upstream code in use requires authentication.
3. Set server-only secrets in the appropriate Vercel environment(s), never a `VITE_*` name.
4. Use the exact `.env.example` names.
5. Redeploy only after code/config changes are intentionally approved.

No Vercel environment values or names beyond source/repository evidence were inspected; live Vercel Dashboard/CLI access is required to confirm configured-but-not-source-referenced variables.
