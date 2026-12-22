# Animoro Live 2.0 — Final Audit and Preview Preparation

## 1. Executive summary

Repository branch: `main`.

Overall status: **BLOCKED** for controlled Preview deployment and **NOT VERIFIED** for production-readiness.

The Live implementation builds and the Live/security focused suites pass locally, but the environment has no verified Vercel project/session/Preview workflow, production Firebase/Cron credentials are unavailable, and deployed-runtime Undici/DNS/redirect pinning is not verified. The complete suite also has three failures: the documented unrelated homepage SEO assertion and two unrelated manhwa routing assertions.

## 2. Repository and Git state

The branch is `main`. The working tree contains prior Step 5.1–8 Live changes plus test/report additions. No reset, stash, clean, commit, push, merge or branch switch was performed.

### Changed files from this audit

- `api/_lib/live-review-handler.test.js`: added pending-review authorization tests.
- `docs/live-2-final-audit-report.md`: this report.

### Existing Step 5.1–8 Live scope

- `admin.html`
- `api/analytics.js`
- `api/_lib/live-discovery.js`
- `api/_lib/live-official-source-policy.js`
- `api/_lib/live-official-source-policy.test.js`
- `api/_lib/live-review-handler.js`
- `api/_lib/live-review-handler.test.js`
- `api/_lib/live-safe-fetch.js`
- `api/_lib/live-safe-fetch.test.js`
- `api/_lib/live-source-management-handler.js`
- `api/_lib/live-source-management-handler.test.js`
- `firestore.rules`
- `js/admin-live.js`
- `js/live2/schema.js`
- `package.json`
- `package-lock.json`
- `vercel.json`
- Live report and prior Live 2.0 files.

Prior Step 4 Live validation files remain present: `js/live-admin-validation.js`, `js/live-admin-validation.test.js`, Live 2.0 adapter/repository/test changes.

## 3. Official-source security audit

Status: **NOT VERIFIED**.

PASS locally:

- New source records are pending and disabled in the source-management create path.
- Verified and enabled checks are applied to mutable discovery candidates.
- Source-management API is server-authenticated and server-role-authorized.
- Private source collection is admin-only.
- URL syntax/HTTPS/credentials/basic host policy checks.
- Private/literal DNS checks.
- Redirect allowlist checks and redirect count.
- Timeout, streaming size and content-type controls.
- Public HTTPS fetch against `example.com` succeeded locally.

BLOCKED/NOT VERIFIED:

- Actual deployed Node/Vercel/Undici DNS and connection pinning.
- TLS SNI/hostname behavior under custom lookup.
- Redirect connection behavior under deployed runtime.
- Ownership/authority verification.

The custom lookup/pinned Agent approach is not sufficient evidence of SSRF protection. Unit tests and a local public-host fetch do not establish deployment behavior.

## 4. Source management and admin audit

Status: **PARTIAL / NOT VERIFIED**.

- Server source-management API has auth/non-admin/malformed-create tests.
- Review handler auth/non-admin/list tests pass.
- Existing Live admin tab contains Official Sources and Discovery Review.
- Lifecycle and private collection boundaries are present.
- Authenticated production UI and source operations require Firebase/test credentials and were not claimed passed.

## 5. Discovery and pending review audit

Status: **PARTIAL**.

- In-code trusted sources remain active.
- Mutable sources are loaded only with lifecycle verified, enabled true, verified true and verification status verified.
- Mutable records enter `live_discovery_pending`; discovery does not publish those records.
- Existing deduplication/source-isolation tests pass.
- Repeated pending deduplication behavior was not independently verified.
- No review API tests for approve/reject/publish state transitions were added; authorization/list tests exist only.

## 6. Publication and public API audit

Status: **NOT VERIFIED** for an end-to-end mutable review flow.

Existing publication and public API implementation remains separate and uses the existing publication pipeline for review publish. Public source/private pending records are not intended public projections, but this flow needs emulator/project credentials and focused pending/publication tests.

## 7. Cron and environment audit

PASS:

- Live Cron: `/api/analytics?service=live-discovery`, `0 */6 * * *`.
- News Cron remains independent.
- Handler/route tests pass.

NOT VERIFIED:

- `CRON_SECRET` Vercel configuration.
- Actual scheduled execution.
- Firebase Admin deployed configuration.
- Production environment variables.

Required names only: `CRON_SECRET`, Firebase Admin configuration variables used by `firebase-admin.js`, existing application environment variables.

## 8. Automated tests

Focused Live/security run: 49 tests passed (before adding review tests).

Review API: 3 tests passed.

Full suite: **536 tests, 533 passed, 3 failed**.

Failures:

1. `js/anime-page-seo.test.js:92`: existing unrelated homepage ranking SEO assertion.
2. `js/manhwa-routing.test.js:8`: Firebase comics/manhwa routing assertion.
3. `js/manhwa-routing.test.js:18`: Vercel comics/manhwa routing assertion.

These routing failures were not changed under Live scope.

Emulator rules:

- Live publication workflow: passed.
- Firestore Live rules: passed.
- Firebase Storage rules: passed.
- Script exited successfully.

Build:

- `npm run build`: passed.
- Existing chunk-size warnings remain.

## 9. Local runtime QA

Local Vite responses:

- `/live`: HTTP 200.
- `/admin.html`: HTTP 200.
- `/api/analytics?operation=live-public`: Vite returned the source module with HTTP 200, not a functioning serverless API response. Vite does not emulate this API route as a server function.

Authenticated operations: NOT VERIFIED.

## 10. Responsive and visual QA

NOT VERIFIED — no shared browser/screenshot session was available and no screenshots were invented.

## 11. Preview deployment

Status: **BLOCKED**.

The Vercel CLI is present but project-list invocation did not complete interactively/authentication context was unavailable. No `.vercel` project link exists. A Preview deployment was not created. The repository must not be pushed or committed solely to enable deployment.

### Manual instructions

1. Authenticate with the existing Vercel account.
2. Link the repository to the intended project without changing production environment variables.
3. Confirm Preview environment variables and Firebase Admin configuration.
4. Create a Preview deployment using the existing project workflow that does not require a commit/push if available.
5. If Preview creation requires push or commit, stop and prepare deployment instructions instead.

## 12. Bugs fixed

No Live-scoped production bug fix was made during this audit; it was read-only except for adding review authorization tests.

## 13. Remaining limitations

- Deployed SSRF and pinning verification unavailable.
- Mutable-source discovery should remain disabled in production.
- Production Firebase and admin test account unavailable.
- Cron secret and Vercel project unavailable.
- Review approve/reject/publish emulator/project tests incomplete.
- Full suite has three unrelated failures versus the supplied prior 536/535/1 baseline.
- Browser visual QA unavailable.

## Status values

- Repository/Git audit: PASS (audit only)
- Build: PASS
- Focused Live tests: PASS
- Emulator rules: PASS
- Public API server runtime: NOT VERIFIED
- Source SSRF protection: NOT VERIFIED
- Production-readiness: BLOCKED
- Preview deployment: BLOCKED
