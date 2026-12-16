# Animoro Google Indexing Audit

**Audit status:** local code changes and regression checks completed; production verification is pending deployment. This report distinguishes pre-change production observations from changes verified only in the repository.

## Executive summary

The audit found actionable category-page rendering/routing defects, a manhwa detail URL that was not server-rendered, and a canonical conflict for the alternate title “The World After the Fall.” These have code-level fixes and regression coverage in this worktree.

This is not evidence that the production indexing problems are all resolved. The changes have not been deployed, the 78 affected Search Console URLs were not supplied, and Search Console/Vercel logs were unavailable. The manhwa provider must also be verified from the deployed serverless environment. No Firestore data was written or modified.

## Issues and findings

| Area | Finding | Evidence/status |
|---|---|---|
| Category pages | Before the changes, a category URL returned a generic static document with generic title/canonical/H1; its SEO API returned 503. The precise production 503 cause could not be established without platform logs. The client also constructed an invalid Firestore composite-filter shape. | Fixed in code and covered by tests; production verification pending. |
| Category static routing | On Vercel, the emitted `category.html` static file took precedence over the intended dynamic rewrite, preventing the SEO renderer from serving category responses. Changing only the Vite input name did not change the emitted file name. | Build hook now renames the emitted template to `category-template.html`; build output was checked. Firebase Hosting fallback was updated too. |
| Manhwa detail rendering | Before changes, the requested detail URL returned a generic `/manhwa` page/canonical and relied on client-side provider search, which returned 403 in the sampled browser session. The trailing-slash variant returned 404. | Added server-rendered detail handling, structured data and canonical metadata; local alias resolution and 404/503 cases are tested. Provider access on Vercel remains unverified. |
| Manhwa canonical conflict | “The World After the Fall” is an alternate title for a MangaDex entry with canonical slug `myeolmang-ihu-ui-segye-md-14b81959-13ed-46eb-a277-da66f672acb5`. | Legacy paths with and without trailing slash now have permanent redirect rules to that canonical detail route; sitemap inventory includes the canonical route. Check live after deployment. |
| Robots/crawler access | `robots.txt` disallowed `/admin/`, which can prevent crawlers from fetching admin pages to see their existing noindex directives. Login, registration and search samples were already `noindex`; sampled responses had no `X-Robots-Tag`. | Removed the admin disallow; added policy regression tests. Confirm deployed HTML headers and directives after release. |
| Sitemap coverage | The sitemap was 200 and contained 92 URLs in the pre-change production sample. The manhwa inventory is curated/static, not a complete feed of the external AniList/MangaDex catalog. | Added the verified canonical manhwa URL. Full coverage of all eligible detail pages and live sitemap URL status is not established. |
| Redirects | Pre-change checks showed the legacy Black Clover URL redirected, `/index.html` and `/manhwa.html` redirected, and HTTPS apex redirected to `www`. HTTP apex took two redirects (HTTP to HTTPS apex, then to `www`). | `/index.html` now targets the preferred absolute root URL; new manhwa alias redirects are permanent. HTTP chain and all other redirect rules need post-deploy verification. |
| Article pipeline and metadata | A sampled published article returned 200 with server-rendered metadata. No Firestore write/read credentials or complete published/draft inventory were available for this audit. | Existing publishing system and Firestore schema were not replaced. This audit does not establish end-to-end publish/update persistence or complete article sitemap eligibility against live data. |
| GSC affected URLs | The stated list of 78 affected URLs and Search Console access were unavailable. | Individual URL classification and before/after indexing status cannot be reported. |

### Pre-deployment production samples

These are observations made before the local changes and must not be interpreted as current production results:

- Homepage: 200 and indexable.
- Sample published article: 200 with server-rendered metadata.
- Login, registration and search: 200 with `noindex`.
- Category query: 200 but generic initial metadata; category SEO API returned 503.
- Manhwa target: generic 200 page with `/manhwa` canonical; trailing-slash variant returned 404.
- Sitemap: 200, 92 URLs in the sample.
- No sampled response included an `X-Robots-Tag`.
- Legacy Black Clover URL returned 301; `/index.html` and `/manhwa.html` redirected; HTTPS apex redirected to `www`.
- `http://animoro.in/` took two redirects, including the platform HTTP-to-HTTPS redirect.

## Changes made

### Routing, rendering, metadata

- `api/_lib/seo-page.js`
  - Category SSR now obtains published posts with a single status-filtered query, then filters, sorts and paginates locally rather than issuing compound filtered/ordered queries that could require Firestore composite indexes.
  - Populated category responses explicitly set `index, follow`; the static category template defaults to `noindex` so an unrendered/empty template does not accidentally become indexable.
  - Added server-rendered manhwa detail responses, detail canonicals and structured data, legacy title alias handling, and explicit not-found/provider-error responses.
  - Replaced the full target element when injecting SSR content, including nested template content.
- `category.html`, `vite.config.ts`, `firebase.json`
  - Set the category template default to `noindex`.
  - Rename the emitted static Vercel template to `category-template.html` so the dynamic SEO route can handle category URLs.
  - Updated Firebase Hosting fallback to use the renamed template.
- `vercel.json`
  - Route manhwa detail URLs through the SEO renderer.
  - Permanently redirect the verified legacy manhwa alias (with and without trailing slash) to the canonical slug.
  - Redirect `/index.html` to `https://www.animoro.in/`.
- `js/category.js`
  - Corrected Firestore composite-filter composition.
- `js/manhwa-service.js`, `js/manhwa-detail-html.js`, `js/manhwa-renderer.js`, `js/manhwa-search.js`
  - Resolve the verified alternate title to the canonical manhwa entry.
  - Share safe detail markup between server rendering and client hydration; preserve the existing My List action.

### Sitemap and crawler policy

- `api/_lib/sitemap.js`: added the verified canonical manhwa detail URL.
- `public/robots.txt`: removed the admin disallow so crawlers can fetch pages and observe their noindex directives. Private/admin pages should remain noindex in their page metadata.
- No new general inventory source was introduced. The existing curated manhwa sitemap inventory is not proof that every public anime/manhwa detail URL is included.

### Tests added/updated

- `api/_lib/seo-page.test.js`: category SSR, canonical/robots uniqueness, manhwa SSR/schema, alias redirect, 404/503 and nested content replacement.
- `api/_lib/seo-policy.test.js`: private/admin noindex and robots accessibility policy.
- `api/_lib/sitemap.test.js`: canonical manhwa sitemap entry.
- `api/_lib/anime-routing.test.js`: category route/build and query regressions.
- `js/manhwa-detail-html.test.js`, `js/manhwa-service.test.js`, `js/manhwa-routing.test.js`: shared rendering, alias resolution and routing behavior.

## Before and after

| Concern | Before (production sample) | After (local code/build) |
|---|---|---|
| Category response | Generic static metadata; SEO API 503 | SSR queries published content and renders category metadata; emitted template no longer shadows Vercel rewrite |
| Category indexing | Static template could be served instead of the category SEO response | Template defaults to `noindex`; populated SSR category responses explicitly become `index, follow` |
| Manhwa detail | Generic collection response/canonical and failed client-side provider search | Server-rendered detail route, canonical/schema output, tested 404/503 behavior |
| Legacy manhwa title | Conflicting/incorrect detail identity | Known alias redirected to the verified canonical slug |
| `/index.html` | Redirected, final target not confirmed in this report | Rule targets the absolute preferred root |
| Search Console status | 78 affected URLs not individually assessed | No live status can be claimed until deployed and checked in GSC |

## Validation performed

- Focused SEO, routing, sitemap, manhwa and policy suite: **61 passed, 0 failed**.
- `npm run build`: **passed**. Confirmed `dist/category-template.html` exists and `dist/category.html` does not. Existing large-chunk warning remains.
- `npm run lint`: **passed**.
- `npm test`: **355 passed, 2 failed**. The two failures are in unchanged `js/nav-search.test.js` tests concerning missing search/navigation controls in `schedule.html`; they are unrelated to the files changed for this audit.
- `git diff --check`: **passed**; Git reported line-ending conversion warnings for some existing-style text files.
- No Firestore records were written. No deployment was performed.

These checks do not substitute for HTTP checks against deployed endpoints or an end-to-end Firestore article publish/update test.

## Deployment and manual verification still required

1. Deploy these changes, then request the category URL and its SEO API directly. Confirm HTTP 200, rendered H1/content, absolute self-canonical, one robots directive, and no conflicting `X-Robots-Tag`. Test an empty/thin category as well as a populated category.
2. Verify the canonical manhwa route returns 200 with rendered title/content; verify both legacy alias variants return one 301 to it; confirm the trailing-slash canonical policy; test that genuinely missing titles return 404 and provider failures return an explicit 503.
3. Check MangaDex/provider access from the deployed serverless function. Local resolution does not prove Vercel egress or API availability.
4. Fetch the deployed sitemap; validate XML, count and de-duplicate canonical URLs, and request representative URLs to ensure they return 200. Compare it with the complete published article inventory and the intended public anime/manhwa inventory.
5. Check redirects for `www`/apex, HTTP/HTTPS, `/index.html`, legacy article routes and old `.html` paths. Resolve the HTTP apex redirect chain in hosting/domain configuration if possible.
6. With the Search Console export, classify all 78 URLs as indexable canonical, intentional noindex, duplicate/redirected, soft 404, or genuine 404/410. Do not submit every excluded URL for indexing.
7. In Google Search Console, inspect representative rendered pages and URL Inspection after deployment. Validate title, description, canonical, robots, main content, internal links and structured data on homepage, article, anime, manhwa, populated category, login and registration pages.
8. Run the article editor workflows separately against the real test environment (draft save, publish, update, long body, SEO/cover image, and retry after network failure) and confirm persistence/status/timestamps with the deployed Firestore integration.

## Related article-save initialization fix

The earlier editor initialization error was traced to the minified identifier `ge` representing `focusKeyword`: `getArticleSeo()` was called with that value before its declaration initialized. The premature unused arguments were removed in `js/admin-editor.js`. The fix avoids hiding the error with a catch or replacing the publishing system. The save/publish workflows were not exercised end-to-end against Firestore as part of this indexing audit, so that operational behavior still requires the separate verification listed above.
