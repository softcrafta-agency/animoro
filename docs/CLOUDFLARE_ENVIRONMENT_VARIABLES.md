# Cloudflare Pages Environment Variables

This inventory is derived from repository source and configuration. It does
not assert that any variable is currently configured in Cloudflare; no Cloudflare
dashboard bindings were inspected. Never include binding values in logs,
source control, build output, or support reports.

## Required public build variables

These values are consumed by Vite as `import.meta.env` and become part of the
browser build. Configure them as **build environment variables** in both the
Cloudflare Pages Preview and Production environments, then trigger a fresh
build after changing them.

| Variable | Purpose |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | Firebase browser SDK API key (public client configuration, not a service-account credential). |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase Authentication domain. |
| `VITE_FIREBASE_PROJECT_ID` | Firebase project ID; application expects `animoro-b9268`. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Firebase Storage bucket used by browser SDK. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Firebase browser configuration. |
| `VITE_FIREBASE_APP_ID` | Firebase browser configuration. |

## Optional public build variable

| Variable | Purpose |
| --- | --- |
| `VITE_FIREBASE_MEASUREMENT_ID` | Firebase Analytics measurement configuration; initialization does not require it. |

The current browser warning is consistent with these variables being absent,
empty, placeholder values, or not supplied to the build that produced the
deployed assets. Cloudflare Runtime Functions bindings cannot retroactively
modify those assets. Do not put a private key or service-account JSON in any
`VITE_*` variable.

## Required server-side secrets and bindings

| Variable | Classification | Cloudflare configuration |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Secret binding; currently required by Firebase Admin-backed Vercel APIs. | Keep server-only. The Firebase Admin SDK is not supported as-is inside Cloudflare Workers. A compatible OAuth/Firestore REST implementation and tests must be completed before this value is relied on by Pages Functions. Do not expose it to a build or browser. |
| `ANALYTICS_RATE_LIMIT_SECRET` | Secret binding; analytics event signing, HMAC IDs and consent proof require a valid secret of at least 32 bytes. | Configure only server-side before enabling the migrated analytics ingestion function. |
| `CRON_SECRET` | Secret binding for scheduled automation authorization. | Configure server-side if Cloudflare Cron Triggers or an authorized scheduled request is enabled. Do not reuse a public value. |
| `GROQ_API_KEY` | Secret binding for Groq-backed SEO/news generation. | Required only when that feature is enabled. Never expose to browser/build output. |
| `GSC_SERVICE_ACCOUNT_JSON` | Secret binding for Google Search Console API access. | Optional; required only for Search Console integration. Keep server-only. |

The Cloudflare `/blog/:slug` article renderer does not use
`FIREBASE_SERVICE_ACCOUNT_JSON` or require a new runtime secret. It queries
Firestore REST with a `status == published` filter, relying on the existing
Firestore security rules that allow public reads of published posts. Other
privileged Firebase-backed routes still require their own compatible server
implementation and authorization.

The Manhwa detail and MangaDex proxy Pages Functions do not require Firebase
Admin credentials or provider API keys. They use public AniList and MangaDex
metadata endpoints. Provider-side request failures are not fixed by adding
Cloudflare secrets; verify the provider response from the deployed Pages
Function after deployment.

Do not invent credentials or copy secret values into project files. Existing
production secret values must be securely transferred by an authorized project
operator to the appropriate Cloudflare environment bindings, if and when the
corresponding function has been migrated and tested.

## Optional server-side configuration

| Variable | Purpose / notes |
| --- | --- |
| `FIREBASE_STORAGE_BUCKET` | Optional server-side bucket-name override used by the current Firebase Storage image-deletion handler. Not a credential. If unset, source falls back to `VITE_FIREBASE_STORAGE_BUCKET`; do not assume this fallback is available to a Pages Function without explicitly binding it. |
| `ANIME_RANKING_MAX_READS` | Optional ranking query ceiling. Source defaults to its internal ceiling when missing or invalid. |
| `GROQ_MODEL` | Optional model selection; used with Groq-backed functions. |
| `GROQ_INPUT_COST_PER_MILLION` | Optional cost-accounting setting. |
| `GROQ_OUTPUT_COST_PER_MILLION` | Optional cost-accounting setting. |
| `SEO_COPILOT_RATE_LIMIT` | Optional request limit; source has a default. |
| `GSC_SITE_URL` | Optional Search Console property URL; used with `GSC_SERVICE_ACCOUNT_JSON`. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL` | Existing R2 upload/delete configuration. `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` are credentials. The current upload route uses R2, but the requested target is Firebase Storage; treat these as legacy and do not configure new R2 credentials for a Firebase Storage migration. |
| `R2_PUBLIC_URL` | Deprecated legacy fallback for `R2_PUBLIC_BASE_URL` in the existing R2 helper. |

R2 is not the target image provider. Existing objects are not to be migrated or
deleted. Do not disable an existing R2 binding until the upload/delete
replacement has passed authorization, image validation, and reference-safety
tests and the operator has confirmed there are no remaining dependencies.

## Development-only variables

Do not configure these for Cloudflare Production:

| Variable | Purpose |
| --- | --- |
| `DISABLE_HMR` | Local Vite hot-module/file-watcher setting. |
| `FIRESTORE_EMULATOR_HOST` | Local Firestore emulator host used by scripts. |
| `FIREBASE_AUTH_EMULATOR_HOST` | Local Auth emulator host used by scripts. |
| `GCLOUD_PROJECT` | Emulator project ID used by local scripts; do not use it to point production at a demo project. |

## Deprecated / platform-specific variables

| Variable | Status |
| --- | --- |
| `VERCEL_ENV` | Vercel-only preview condition used by `/api/analytics` for its production ranking fallback. Not a Cloudflare binding. Replace with an explicitly designed and tested environment behavior; do not emulate it with a user-controlled variable. |
| `VERCEL_OIDC_TOKEN` | Vercel credential seen in local environment variable names only. No application source use was found. Do not configure in Pages or copy its value. |
| `NODE_ENV` | Platform/runtime metadata referenced by existing Vercel handlers. It is not a secret. Pages Functions should use their request context and explicit deployment bindings rather than relying on Node `process.env`. |
| `R2_PUBLIC_URL` | Legacy R2 public URL fallback; retained only for compatibility until R2 image-management code is removed through a tested migration. |

## Cloudflare Pages setup checklist

1. In **Settings → Environment variables**, add the six required `VITE_FIREBASE_*`
   values and optional measurement ID to the **build** configuration for both
   Preview and Production. Values must belong to the existing project
   `animoro-b9268`.
2. Add required server bindings as encrypted secrets, not as `VITE_*` variables.
   Only configure Firebase service credentials after a Cloudflare-compatible
   backend implementation is available; the existing Firebase Admin package
   cannot simply be enabled through a binding.
3. Add optional Groq/GSC/ranking/bucket settings only when the matching
   migrated feature is enabled. Add Cron Triggers separately from environment
   variables and retain the existing authorization checks.
4. Keep emulator endpoints and local-only settings out of Production and
   Preview.
5. Rebuild after changing any `VITE_*` value. Verify the generated bundle
   initializes the intended Firebase project without printing the key or other
   binding contents to logs.
6. Browser-visible Firebase configuration is not a replacement for Firestore
   rules, Firebase Authentication, admin token validation, or server secrets.
