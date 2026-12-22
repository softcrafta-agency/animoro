# Animoro Live 2.0 — Step 2 Foundation Verification Report

Date: 2026-12-21

## Scope

This step was read-only. It verified:

- the `main` branch and working tree;
- modules under `js/live2/`;
- public and admin Live data flow;
- admin authentication and Firebase access;
- Firestore rules relevant to Live;
- Vercel Cron configuration and route handling;
- focused foundation and Cron tests.

No code changes or branch changes were made.

## Repository state

- Branch: `main`
- Working tree: only the previously created `docs/` report directory remained untracked.
- The repository was not modified during Step 2.

## Live 2.0 module verification

The following areas under `js/live2/` are present:

- models;
- validation schemas;
- JST/IST and timezone conversion;
- repository and controller abstractions;
- admin repository authorization wrapper;
- public/admin controllers;
- Firebase and browser adapters;
- official-source interface;
- module exports;
- unit tests.

### Test result

Focused Live foundation tests passed except for the two relevant Vercel Cron tests:

- Passed: 21
- Failed: 2

The Live 2.0 model, schema, timezone, repository, controller, and adapter tests exercised successfully. The adapter test's permission/network read warning is an intentional failure-path check.

## Data-flow findings

### Public page

The active public runtime is primarily `js/live.js`, not `js/live2/public/public-live-controller.js`.

The public page requests:

- `/api/analytics?operation=live-public`
- optional `slug` for event detail

`api/analytics.js` routes this operation to `createLivePublicApiHandler()`. The server handler uses Firebase Admin to read:

- `live_public_events`;
- `live_public_announcements`;
- detail collections for days, stages, programmes, and streams.

The public handler filters records using the published, public, and verified/admin-verified publication predicate. The browser additionally merges the verified historical JSON seed on the public dashboard.

### Public API/server boundary

The server API and browser adapter implement similar publication concepts, but they are separate implementations rather than one shared Live 2.0 repository in the active public runtime.

The public API is appropriate for avoiding direct client exposure of internal collections, and the public projections are the intended browser-facing server-maintained data boundary.

### Live 2.0 browser adapters

`createBrowserLiveAdapters()` is implemented and calls the server `admin-status` operation for admin authorization. The Firebase public/admin adapter implementations are tested.

However, repository searches found no active runtime import of `createBrowserLiveAdapters()` or `createFirebaseLiveAdapters()`. The public page and active admin Live runtime use separate direct/API paths.

This means the Live 2.0 repository/controller/adapters are foundation code rather than the complete active application data-flow implementation.

### Admin runtime

The active Live admin runtime is `js/admin-live.js`, imported and initialized by `js/admin.js`.

It directly uses Firebase client Firestore collections for Live events, days, stages, programmes, announcements, and streams. It also calls Live publication API operations and Live discovery-status APIs.

The Live 2.0 `createAdminLiveController()` and `createAdminLiveRepository()` are not used by this active admin runtime.

The admin runtime has Firebase and user checks, but it does not consistently flow through the Live 2.0 adapter/repository authorization boundary.

## Admin authentication

### Client/admin page

`requireAdminAuth()` protects `admin.html`:

- Firebase must be configured and available.
- authentication state is checked.
- a super-admin identity is accepted;
- otherwise an `admins/{uid}` document with `role == "admin"` is required.

The Live tab is initialized only inside the authorized `onAuthorized` callback.

### Browser Live 2.0 adapter

The browser Live adapter requests `/api/analytics?operation=admin-status` using a Firebase ID token and requires `authorized === true` and `role === "admin"`.

This duplicate client/server authorization layer is reasonable, but the adapter is not currently connected to the active Live admin runtime.

### Server admin status

The server `admin-status` handler:

- requires Bearer authentication;
- verifies the Firebase ID token;
- accepts configured super-admin identities;
- otherwise checks `admins/{uid}.role == "admin"`.

It fails closed when Firebase Admin/server configuration or document lookup fails.

### Firestore rules

Canonical Live collections use `isSuperOrDocAdmin()` for read/write access where configured.

Public Live projections:

- are readable only through the public-projection predicate;
- deny client create/update/delete.

Publication audit and discovery-state collections deny direct client read/write.

The rules provide an additional boundary for direct client access, but some Live 2.0 concepts are not represented by the active runtime or rules:

- no `live_official_sources` rule match was found;
- no active official-source management UI or runtime flow was found;
- legacy Live collections include deny/write exceptions and legacy CamelCase paths not consistently used by the active public API.

## Firebase access findings

- Firebase is initialized for the browser only when its client environment configuration is valid.
- Firestore rules restrict canonical Live writes to authorized admins.
- Public projections are server/admin-maintained and not directly writable.
- The public page is expected to use the server public API rather than direct canonical or public projection reads.
- The active admin runtime directly accesses canonical collections under rules after the admin page guard.
- The Live 2.0 adapters' public query uses publication and verification fields, and fail safely on permission/network errors.

Potential data-flow gap:

- Direct client admin writes depend on canonical collection rules and field/server behavior, while the Live publication API is a separate write/projection pathway. This is not necessarily incorrect, but it is not unified by the Live 2.0 repository/controller foundation.

## Cron and scheduled automation

`vercel.json` currently contains only:

- `/api/analytics?service=news-automation`
- schedule `0 1 * * *`

The Live route expected by the foundation tests is missing:

- `/api/analytics?service=live-discovery`
- schedule `0 */6 * * *`

`api/analytics.js` does support the `live-discovery` service and routes it to `createLiveDiscoveryHandler()`.

The Live discovery handler:

- requires GET;
- requires `CRON_SECRET` Bearer authentication;
- initializes Firebase Admin;
- runs Live discovery.

A combined `scheduled-automation` service/handler also exists, but no corresponding Live or combined Cron route is configured in `vercel.json`.

## Focused test findings

Running the Live foundation and Cron test set produced:

- 21 passed;
- 2 failed.

Both failures are:

- Live and news Vercel Cron jobs run on independent schedules;
- Live and news scheduled automation use independent Vercel Cron routes.

Both fail because `vercel.json` lacks the Live discovery Cron entry.

## Gaps and risks

1. **Missing Live Cron route/configuration**
   - The Live discovery handler exists, but scheduled execution is not configured in `vercel.json`.

2. **Foundation/runtime integration gap**
   - Live 2.0 repositories, controllers, and browser adapters are substantially tested but are not the active public/admin runtime.

3. **Split admin data paths**
   - Active admin Live code writes directly to canonical Firestore collections.
   - Publication/discovery functions use separate API handlers.

4. **Official-source gap**
   - Official-source schema/interface/model exist, but no `live_official_sources` Firestore rule match or active admin/runtime integration was found.

5. **Legacy/canonical collection inconsistency**
   - Rules and adapters cover multiple canonical and legacy names, while the public API is projection-based. Runtime consumers should not depend on legacy collections unless intentionally supported.

6. **Admin authorization duplication**
   - Client page guard, server admin-status, browser adapter, and Firestore rules each implement authorization. This provides defense in depth, but drift is possible without shared policy/configuration.

7. **Public projections and API need operational verification**
   - The boundary is designed correctly, but Firebase configuration/emulator/project data must be verified separately for projection population and public API behavior.

## Step 2 result

Step 2 foundation verification is complete.

The Live 2.0 foundation modules, schemas, timezone logic, repositories, and adapters are substantially implemented and tested. The active application still has separate public/API and direct-Firestore admin flows, so those foundations are not fully integrated into runtime.

The clearest confirmed foundation blocker is the missing Live discovery Cron entry in `vercel.json`. Official-source management, runtime integration, and split admin/public data-flow consistency remain verified gaps.

No code changes should be made until the implementation phase is authorized or the eight-step plan directs continuation.
