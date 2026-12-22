# Animoro Live 2.0 — Step 6 Official-Source Management

## Objective

Add server-side official-source management to the existing Live admin.

## Files

- `api/_lib/live-source-management-handler.js`
- `api/_lib/live-source-management-handler.test.js`
- `api/analytics.js`
- `admin.html`
- `js/admin-live.js`

## Implementation

- Authenticated server API supports list/get/create/update/enable/disable/verify/reject/archive.
- Existing Firebase ID-token and server admin-role checks are reused.
- New sources are pending and disabled.
- Client cannot assign verified status.
- Lifecycle transitions are constrained.
- Source records remain in admin-only `live_official_sources`.
- Existing Live admin tab contains an Official Sources section using existing admin components/styles.

## Security

- Unauthorized/non-admin requests fail.
- Private source records are not added to public API responses.
- Verification requires server policy/DNS/safe-fetch checks.
- Source verification cannot be attributed solely to client input.

## Tests

Source-management handler tests passed for unauthenticated, non-admin, authorized list, and malformed create cases.

## Remaining issues

- Deployed-runtime safe-fetch and ownership verification require credentials/platform validation.
- Update and lifecycle emulator coverage should be expanded.
