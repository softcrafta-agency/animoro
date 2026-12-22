# Animoro Live 2.0 — Step 3 Core Implementation Report

Date: 2026-12-22

## Scope

Step 3 implemented the confirmed Live foundation fixes that could be completed safely using the existing architecture. Changes stay on `main` and do not include deployment, commits, pushes, production Firestore writes, or unrelated homepage/news changes.

## Files changed

- `vercel.json`
  - Added the independent Live discovery Cron:
    - path: `/api/analytics?service=live-discovery`
    - schedule: `0 */6 * * *`
  - Preserved the existing News automation Cron at `0 1 * * *`.
- `js/live2/adapters/firebase-live-adapters.js`
  - Added `live_official_sources` to the supported Live 2.0 admin collection boundary.
- `js/live2/repository.js`
  - Added `live_official_sources` and `listOfficialSources()`.
- `firestore.rules`
  - Added an admin-only `live_official_sources` rule match.
- `js/live2/adapters/adapters.test.js`
  - Added official-source adapter validation coverage.
- `js/live2/live2.test.js`
  - Added Live 2.0 repository official-source coverage.
- `docs/live-2-step-3-report.md`
  - This report.

No homepage, anime ranking, or News automation implementation files were modified.

## Implemented

### Live discovery Cron

The existing `live-discovery` analytics service route and handler are now scheduled independently every six hours. No new route or duplicate handler was created.

The existing Live discovery handler continues to require:

- `GET`;
- `CRON_SECRET` Bearer authentication;
- available Firebase Admin services.

Vercel is responsible for supplying the configured Cron Authorization header for scheduled requests. Actual configured-secret and Vercel scheduling behavior require Vercel/project credentials and cannot be verified locally.

### Live 2.0 foundation integration

The smallest safe integration for official-source foundation support was applied:

- the Live 2.0 repository and Firebase adapter now recognize `live_official_sources`;
- official-source writes still use the existing Live 2.0 official-source schema;
- public Live projections were not changed;
- official sources have no public projection mapping.

The active public and admin runtimes remain intentionally unchanged. As found in Steps 1 and 2, `js/live.js` and `js/admin-live.js` are working, established runtime flows; replacing or routing them through the newer Live 2.0 adapters would be a larger integration risk and was not performed in Step 3.

### Admin authorization

No authorization behavior was weakened or bypassed.

Existing client protection remains `requireAdminAuth()`, with:

- Firebase authentication;
- super-admin handling;
- `admins/{uid}.role == "admin"` fallback.

The existing server `admin-status` handler continues to verify Firebase ID tokens and server-side admin state.

Firestore rules continue to require super-admin or document-admin authorization for canonical Live collections.

### Public projections and publication

No public projection or publication code was changed.

Public Live data continues to be expected through server-maintained public projection collections/API paths. Canonical Live collections are not public through the public API boundary, and public projection rules require:

- `publicationStatus == "published"`;
- `visibility == "public"`;
- verification status `verified` or `admin_verified`.

Public projections continue to deny client create/update/delete. Canonical public/official-source private data was not written or migrated.

### Official-source management

The Live 2.0 official-source model, interface, and schema already exist. Step 3 safely added:

- Live 2.0 adapter/repository recognition;
- an admin-only Firestore rules boundary.

No official-source admin UI was added. The active discovery implementation uses verified, explicitly configured in-code sources and source-specific host/URL validation; connecting mutable `live_official_sources` records to that runner would require a source configuration/data migration and discovery-runner integration review.

No unverified source or announcement is automatically published by these changes.

## Security considerations

- Live discovery remains protected by `CRON_SECRET`.
- The Live handler fails closed when the secret is missing or the authorization is not a matching Bearer token.
- Official-source records are restricted to super/document admins in Firestore rules.
- Official sources have no public projection mapping and are not made public by the adapter/repository changes.
- Public Live projections remain server/admin-maintained and client-write-disabled.
- No credentials or secrets were added or displayed.
- No production Firestore data was read or written.

## Testing

### Before Step 3

Focused Live/Cron foundation run:

- 23 tests;
- 21 passed;
- 2 failed.

Both failures were the missing Live discovery Cron entries.

Baseline complete suite:

- 509 tests;
- 506 passed;
- 3 failed.

The baseline failures were the two Live Cron tests and the unrelated homepage ranking SEO test.

### After Step 3

Focused Live/Cron foundation run:

- 25 tests;
- 25 passed;
- 0 failed.

Complete suite:

- 511 tests;
- 510 passed;
- 1 failed.

The only remaining failure is the existing unrelated homepage ranking SEO test in `js/anime-page-seo.test.js`. It was not changed, per the instruction not to modify homepage/ranking functionality.

The baseline Live Cron failures are resolved:

- the Live/news independent schedule test passes;
- the Live/news independent route test passes.

Compared with the Step 1 baseline:

- baseline: 509 tests, 506 passed, 3 failed;
- Step 3: 511 tests, 510 passed, 1 failed;
- the two Live Cron failures were fixed;
- two focused Live official-source tests were added;
- the unrelated homepage ranking failure remains.

Every new/relevant failure was investigated. No failing test was hidden or skipped.

## Build

`npm run build` passed successfully.

Vite emitted existing large-chunk warnings, including the Firebase/admin bundle, but no build failure.

## Remaining gaps

- The active `js/live.js` public flow and `js/admin-live.js` admin flow remain separate from the newer `js/live2/` repository/controller/adapters.
- No active official-source admin UI is integrated.
- Mutable `live_official_sources` records are not yet used by Live discovery because discovery currently uses explicitly configured verified sources.
- Public projection population and public API behavior require emulator/project credentials or a deployed environment for operational verification.
- The unrelated homepage ranking SEO test remains failing and is outside Step 3 scope.
- Vercel Cron execution/authentication should be confirmed in a configured Vercel project.

## Tasks requiring credentials or manual approval

- Configure `CRON_SECRET` in the Vercel project/environment and confirm Vercel sends it as the scheduled request Bearer credential.
- Verify Live discovery Cron execution in Vercel logs.
- Obtain or approve emulator/project credentials for operational Firebase projection/publication and rules verification.
- Decide whether official-source Firestore records should become discovery-runner configuration and, if so, manually define source verification/migration policy.
- No deployment or production write was performed.

## Step 3 result

Step 3 is complete. The missing Live discovery Cron is fixed, Live 2.0 official-source foundation support and admin rules are added, security boundaries are preserved, focused tests pass, and the production build passes. Step 4 is not started and should require separate approval.
