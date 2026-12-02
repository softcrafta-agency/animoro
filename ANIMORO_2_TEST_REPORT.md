# ANIMORO 2.0 — Test report (what was actually run)

## Automated — `node --test`
- Baseline before changes: 222 tests, 209 pass, 13 suites fail (missing `firebase-admin`, `@aws-sdk/client-s3`, `sanitize-html`).
- Now: **232 tests, 219 pass, 13 fail — the same 13 suites, only for the missing packages.**
- With temporary local stubs for `firebase-admin`, `api/_lib/seo-page.test.js` ran **12/12 pass**, including the new genre-rendering test (stubs removed afterwards).
- Rewritten for the new design: `api/_lib/anime-routing.test.js`, `api/_lib/sitemap.test.js`, `js/nav-search.test.js`, `js/anime-page-seo.test.js`.
- New: `js/animoro-2.test.js` (browse-state round-trip and validation, 14 required genres + unique copy, SEO data, profile coverage, adult filter, structured data with no rating, watch-status normalisers).

## Browser run (Playwright/Chromium, desktop 1366 and mobile 390)
Static server with Vercel-style rewrites, Firebase shimmed, `/api/tenrai` served from fixtures. Pages loaded and inspected: `/`, `/discover` (with filters), `/genre/isekai`, `/recommendations?profile=dark`, `/schedule`, `/anime/<slug>`, `/anime-list`, `/my-list` (signed-out/unconfigured state), `/account.html`. No horizontal overflow on any page. This run found and I fixed: a malformed import in `js/my-list.js`, the unstyled analytics banner stealing focus and scrolling the page, hero grid overflow on mobile, schedule card layout.

## Not tested
- `vite build` / production bundle.
- Signed-in My List and Account flows against real Firebase (status change, progress, favourites, reminders, delete account).
- Real Tenrai responses for characters/staff/recommendations.
- Keyboard-only and screen-reader passes (focus management, skip link and ARIA attributes are implemented but not audited with tooling).
- Lighthouse / Core Web Vitals.
- Vercel rewrite behaviour on a real deployment (`/genre/:slug` → `seo-page`).
