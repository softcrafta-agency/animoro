# Animoro Live 2.0 — Step 4 Safe Runtime Integration Report

Date: 2026-12-22

## 1. Step 4 scope and result

Step 4 assessed and began a controlled runtime integration of `js/live2/` with the active Live application.

The smallest safe boundary was selected: reuse Live 2.0 collection validation from the active `js/admin-live.js` create-write path, using a small shared browser-side validation module. The active public runtime, public API, admin HTML/CSS, Firebase publication flow, and established admin CRUD flow were preserved.

Step 4 did not replace `js/live.js`, replace `js/admin-live.js`, redesign Live UI, or introduce a second runtime data source.

No production Firestore operation, deployment, push, commit, merge, branch switch, or destructive Git operation was performed.

## 2. Dependency and integration map

### Active public runtime

- `live.html` renders Live page structure.
- `js/live.js` loads public data.
- Public request:
  - `/api/analytics?operation=live-public`
- Optional detail request adds `slug`.
- `api/analytics.js` routes to `createLivePublicApiHandler()`.
- `api/_lib/live-public-api.js` reads server-maintained public projections.
- `js/live.js` also merges the verified `public/live-historical-events.json` seed.
- No Live 2.0 repository/controller is imported by the active public runtime.

### Active admin runtime

- `js/admin.js` protects and initializes the admin dashboard.
- `requireAdminAuth()` is the client admin guard.
- `js/admin-live.js` is initialized after authorization.
- `js/admin-live.js` directly reads/writes canonical Live collections through Firebase client Firestore.
- It calls `js/live-publication-client.js` for server-managed publication operations.
- `js/live-publication-client.js` uses Firebase ID tokens and `/api/analytics?operation=live-publication`.
- `api/_lib/live-publication-handler.js` verifies the token, server admin role, and publication operation.
- `js/admin-live.js` already imported `js/live2/time.js`.

### Live 2.0 foundation

- `js/live2/schema.js`: record validation.
- `js/live2/models.js`: normalized models.
- `js/live2/time.js`: timezone conversion.
- `js/live2/repository.js`: collection/repository abstraction.
- `js/live2/admin-repository.js`: admin repository contract.
- `js/live2/public/public-live-controller.js`: public load controller.
- `js/live2/admin/admin-live-controller.js`: admin controller.
- `js/live2/adapters/firebase-live-adapters.js`: Firebase public/admin adapter.
- `js/live2/adapters/browser-live-adapters.js`: browser adapter shell.
- Official-source model/interface and tests.

### Duplicated/incompatible responsibilities

- Public Live 2.0 browser adapters and the active public API/server projection flow are separate implementations.
- Active admin Live 2.0 repositories/controllers/adapters are not wired into `js/admin-live.js`.
- Active admin CRUD directly uses Firestore; publication operations use the server publication API.
- Live 2.0 adapter contracts and active runtime contracts differ in Firebase dependency shape and write/list behavior.
- Replacing active runtimes would require a substantial rewrite and could introduce duplicate requests/listeners or break the public API contract.

## 3. Integration boundary selected

Selected boundary:

1. Keep public runtime/API/projection behavior unchanged.
2. Keep active admin CRUD and publication behavior unchanged.
3. Add a small `js/live-admin-validation.js` wrapper around `validateLiveCollectionRecord()`.
4. Call that wrapper for supported Live admin creates before `addDoc()`.
5. Extend Live 2.0 stream validation to require HTTP(S) URLs.
6. Add focused tests for compatible and invalid active admin writes.

This boundary provides real validation reuse without routing the whole application through incompatible adapters or creating competing repositories.

## 4. Exact files changed in Step 4

- `js/admin-live.js`
  - imports the Live 2.0-backed admin validation wrapper;
  - validates records immediately before canonical Live creates.
- `js/live-admin-validation.js`
  - new small shared wrapper;
  - fails closed with Live 2.0 collection validation errors.
- `js/live-admin-validation.test.js`
  - focused tests for valid and invalid active admin writes.
- `js/live2/schema.js`
  - stream validation now requires a valid HTTP(S) URL.

Step 3 files and prior reports remain present and were not removed:

- `vercel.json`
- `firestore.rules`
- `js/live2/adapters/firebase-live-adapters.js`
- `js/live2/repository.js`
- Live 2.0 tests added in Step 3

No Live HTML/CSS or homepage/news/ranking files were changed in Step 4.

## 5. Implementation details

The shared `submit()` helper in `js/admin-live.js` now converts form values to a record, validates that record using `validateLiveCollectionRecord(collectionName, record)`, and only then calls `addDoc()`.

Supported collections use their existing Live 2.0 schemas:

- `live_events`
- `live_event_days`
- `live_event_stages`
- `live_event_programmes`
- `live_announcements`
- `live_event_streams`

Invalid records now fail before a Firestore create call and are reported through the existing Live admin status UI.

The active runtime still:

- creates the same record shape;
- adds `createdAt`/`updatedAt` timestamps in the same location;
- performs the same publication request when configured;
- reloads the same lists;
- preserves existing admin form behavior.

## 6. Public runtime compatibility findings

- `js/live.js` was not changed.
- Public `/live` route and `/api/analytics?operation=live-public` contract were preserved.
- Public API response shape and slug-detail behavior were not changed.
- Public Live projection/published-filter behavior remains server-controlled.
- Historical seed merging remains unchanged.
- No HTML/CSS/layout or responsive behavior was changed.

Local Vite route checks returned HTTP 200 for `/live` and `/admin.html`.

## 7. Admin runtime compatibility findings

- `js/admin.js` and `requireAdminAuth()` behavior were not changed.
- `js/admin-live.js` CRUD and publication calls remain in place.
- Only create-write pre-validation was inserted.
- Event, day, stage, programme, announcement, and stream create flows continue to use the same Firestore collections and record shapes.
- Existing Live 2.0 time conversion remains used.

Full admin UI and Firebase-authenticated CRUD behavior require a configured local/project environment and could not be production-verified.

## 8. Authentication and authorization review

- Client admin initialization remains protected by `requireAdminAuth()`.
- Server publication authorization remains token-based and server-side.
- Firestore rules remain the additional canonical Live collection boundary.
- No authorization bypass or fallback was added.
- The new validation is not an authorization mechanism and does not replace:
  - Firebase authentication;
  - `admin-status`/publication server checks;
  - Firestore rules.

## 9. Firestore/public projection security review

- No canonical or public projection Firestore data was changed.
- Public Live public API/projection code was not changed.
- Public projections remain server/admin-maintained and client-write-disabled.
- Canonical Live collections remain governed by existing admin Firestore rules.
- Public Live records still require published/public/verified or admin-verified publication properties.
- Official sources have no public projection mapping.

Emulator rules tests passed for publication, Firestore Live rules, and Storage. Emulator logs may contain expected denied-test messages; the scripts exited successfully.

## 10. Tests before and after

### Step 4 baseline supplied

- Full suite: 511 tests;
- 510 passed;
- 1 unrelated homepage SEO test failed.

### Step 4 focused tests

Focused Live integration/API/admin/Cron run:

- 36 tests;
- 36 passed;
- 0 failed.

This included:

- active admin validation;
- Live 2.0 schemas/repositories/adapters;
- Live public API;
- publication handler;
- discovery handler;
- Vercel Cron tests.

### Full suite after Step 4

- 513 tests;
- 512 passed;
- 1 failed.

The only failure remains `js/anime-page-seo.test.js:92`, the same unrelated homepage ranking SEO test identified in Steps 1 and 3.

The increase by two tests reflects:

- `js/live-admin-validation.test.js` containing 2 tests.

No relevant or new Live failure appeared.

## 11. Build result

`npm run build` passed.

Vite transformed 176 modules and completed successfully. Existing large-chunk warnings remain.

## 12. Remaining integration gaps

- Active public runtime and Live 2.0 public repository/controller/adapters remain separate.
- Active admin runtime and Live 2.0 admin repository/controller/adapters remain separate.
- Full runtime integration would require contract mapping and likely a larger rewrite.
- Official-source mutable Firestore records are not connected to discovery runner configuration.
- Public/API and authenticated admin behavior require Firebase project or emulator/project credentials for complete operational verification.
- Desktop/mobile layouts were not modified and should remain unchanged, but visual browser verification/actual screenshots require browser tooling and local/shared page access.

## 13. Work requiring credentials or manual approval

- Configured Firebase project or emulator/project credentials for complete public/admin runtime verification.
- Vercel `CRON_SECRET` configuration and live Cron log verification.
- Authenticated admin account/project access for Live CRUD/publication UI verification.
- Decision and approval for official-source Firestore-to-discovery configuration integration.
- Browser/screenshot tooling and an accessible local deployment for desktop/mobile visual verification.

No production credentials were used or exposed.

## 14. Continue in Step 5?

Step 4 integration is small, testable, and does not alter public/runtime contracts or weaken authorization.

It is safe to continue with further Live 2.0 work under a separate Step 5 approval, but the active runtimes should not be wholesale replaced. Further integration should use explicit, compatible boundaries and preserve the established public API and publication flow.

Any Step 5 work requiring official-source mutable configuration, full runtime adapter replacement, or production Firebase verification should stop until credentials/manual approval are available.

## Step 4 result

Step 4 is complete. The active admin create path now reuses Live 2.0 validation with focused tests, while public/admin runtime flows and security boundaries remain unchanged. No stop condition was triggered.
