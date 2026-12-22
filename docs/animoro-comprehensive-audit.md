# Animoro Comprehensive Audit (Read-Only)

Audit date: 2026-12-22
Repository: `softcrafta-agency/animoro`
Scope: frontend routes/pages/modules, API routes/services, Firestore rules/indexes, sitemap URLs, live production probes, and focused tests/build. No fixes or source changes were applied.

## Executive summary

The production site has no broad 404 pattern in the representative route set or the 99 sitemap URLs tested: representative routes returned 200/expected redirects/404 for an intentionally nonexistent route, and sitemap URLs returned no >=400 result in the concurrent probe. However, core anime services are materially degraded: the unified AniList/Jikan route is returning 503 circuit-open failures and at least one homepage popular request observed a 400 upstream AniList failure. The anime detail client also has a confirmed JavaScript scoping defect that can enter fallback behavior for MAL-ID detail pages. Terms canonical metadata is inconsistent between `/terms` and `/terms.html`, focused tests have one confirmed failure, and the production build reports very large chunks.

## Priority 0 / Critical confirmed

### C1. Anime detail merge function is outside module scope

- **Affected files/functions:** [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js), `youtubeEmbed`, `mergeManualAnimeDetail`, `loadDetail`
- **Evidence:** `mergeManualAnimeDetail` is declared at [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js:114) inside `youtubeEmbed`/its closing-brace structure, and `loadDetail` calls the name at [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js:377).
- **Reproduction:** open an ID-qualified route such as `/anime/attack-on-titan--16498`; loadDetail reaches provider/manual merge code for the `--ID` branch.
- **Observed behavior:** JavaScript lookup cannot find `mergeManualAnimeDetail` in `loadDetail` scope. If execution reaches that call, runtime `ReferenceError` handling enters catch/fallback behavior rather than the cinematic profile.
- **Impact:** “Full profile unavailable”/fallback behavior and missing client sections may occur for detail routes even where provider or manual data is available.
- **Classification:** Confirmed code defect.

## Priority 1 / High confirmed

### C2. Unified AniList/Jikan route is unavailable in production

- **Affected files/functions:** [jikan.js](/C:/Users/shoai/Downloads/animoro/api/jikan.js), unified handler; [anime-providers/anime-service.js](/C:/Users/shoai/Downloads/animoro/api/_lib/anime-providers/anime-service.js); circuit breaker/provider files.
- **Evidence:** Browser live home requests included 503s for unified `resource=anime status=airing` and `resource=now`. Direct probe of `/api/jikan?provider=unified&resource=detail&id=16498` and an anime directory probe returned 503 JSON:
  `AniList and Jikan are temporarily unavailable`, with `anilist:CircuitOpen` and `jikan:CircuitOpen`.
- **Reproduction:** request either unified detail or anime directory URL in the browser/curl.
- **Observed behavior:** 503 service unavailable response.
- **Impact:** provider-first homepage/catalog/detail features degrade or fail; dependent fallbacks may add latency or differ in shape.
- **Classification:** Confirmed live production outage.

### C3. Homepage has observed unified upstream 400

- **Affected files/functions:** homepage callers plus [jikan.js](/C:/Users/shoai/Downloads/animoro/api/jikan.js) unified handler and [anilist.js](/C:/Users/shoai/Downloads/animoro/api/_lib/anime-providers/anilist.js) search.
- **Evidence:** Browser network capture observed 400 for `resource=anime&page=1&limit=20&order_by=popularity&sort=asc`, and console: `Popular anime failed to load. Error: AniList request failed (400).`
- **Reproduction:** reload home and capture `/api/jikan?provider=unified&resource=anime&page=1&limit=20&order_by=popularity&sort=asc`.
- **Observed behavior:** 400, despite some requests being 503 circuit-open at other times.
- **Impact:** Popular anime/home sections can fail with mixed provider states.
- **Classification:** Confirmed live failure; upstream-versus-request mapping needs provider-log confirmation.

### C4. Terms canonical URL disagrees with canonical route

- **Affected files:** [terms.html](/C:/Users/shoai/Downloads/animoro/terms.html), [vercel.json](/C:/Users/shoai/Downloads/animoro/vercel.json), [sitemap.js](/C:/Users/shoai/Downloads/animoro/api/_lib/sitemap.js)
- **Evidence:** `/terms` is rewriten to `/terms.html` and `/terms.html` redirects to `/terms`; [terms.html](/C:/Users/shoai/Downloads/animoro/terms.html:23) declares canonical `https://www.animoro.in/terms.html`, while the sitemap/static canonical family uses `/terms`. [vercel.json](/C:/Users/shoai/Downloads/animoro/vercel.json) rewrites `/terms` to `terms.html` and redirects `terms.html` to `/terms`.
- **Reproduction:** request `/terms` and `/terms.html`; inspect canonical in `/terms` response.
- **Observed behavior:** `/terms.html` 301 to `/terms`; `/terms` returns 200 with a template canonical likely ending `/terms.html`.
- **Impact:** requested/redirect canonical URL disagreement can create duplicate URL signals.
- **Classification:** Confirmed.

### C5. Focused test suite has a failing homepage/ranking test

- **Affected files:** [anime-page-seo.test.js](/C:/Users/shoai/Downloads/animoro/js/anime-page-seo.test.js:92), [home.js](/C:/Users/shoai/Downloads/animoro/js/home.js)
- **Evidence:** focused run: 44 pass, 1 fail. The failing test asserts both `periodLabels[period]` and `periodLabels[activePeriod]`; [home.js](/C:/Users/shoai/Downloads/animoro/js/home.js:60) declares period labels and [home.js](/C:/Users/shoai/Downloads/animoro/js/home.js:63) uses `periodLabels[period]`, with no `activePeriod` found.
- **Reproduction:** `node --test js/anime-page-seo.test.js`.
- **Observed behavior:** homepage ranking test fails.
- **Impact:** repository test gate is not clean; unclear whether test expectation or implementation is stale.
- **Classification:** Confirmed test failure (implementation/runtime impact not established).

## Priority 1 / High suspected

### H1. Provider fallback and cache behavior may be inconsistent

- **Affected files:** [anime-api.js](/C:/Users/shoai/Downloads/animoro/js/anime-api.js), [jikan.js](/C:/Users/shoai/Downloads/animoro/api/jikan.js), [tenrai.js](/C:/Users/shoai/Downloads/animoro/api/tenrai.js).
- **Evidence:** unified route is unstable while direct Tenrai detail/catalogue/characters/staff/recommendations probes are 200.
- **Hypothesis:** provider-first calls may add latency or fall back inconsistently, and stale/expired local cache combinations can show representations that differ from direct Tenrai.
- **Needed evidence:** browser Network timing and cache/localStorage states, Vercel logs, provider diagnostics.
- **Classification:** Hypothesis.

### H2. Firestore/manual merge collisions can change canonical identity or source

- **Affected files:** [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js), [seo-page.js](/C:/Users/shoai/Downloads/animoro/api/_lib/seo-page.js), Firestore `anime` records.
- **Evidence:** manual and provider records are merged; manual values overwrite provider fields in both client/server implementations.
- **Hypothesis:** mismatched manual slugs/MAL IDs or stale source/rating fields can affect canonical URLs and detail source.
- **Needed evidence:** live Firestore records and emulator/current rule test data.
- **Classification:** Hypothesis.

## Priority 2 / Medium confirmed

### C6. Production build emits very large JS chunks

- **Affected files:** Vite build output/config; [firebase-init.js](/C:/Users/shoai/Downloads/animoro/js/firebase-init.js) and imports.
- **Evidence:** `npm run build` succeeds, but reports `firebase-init-B1OKc7s.js`/built equivalent 890.02 kB (219.06 kB gzip) and shell/admin chunks over 50/100 kB; Vite emits chunk-size warning.
- **Reproduction:** `npm run build`.
- **Observed behavior:** build succeeds but large chunk warnings are emitted.
- **Impact:** possible startup/route payload regression, especially if Firebase initialization is pulled into unrelated routes.
- **Classification:** Confirmed build/performance signal; actual runtime LCP/TTI not measured.

### C7. Tenrai catalogue payload/latency is large for a 24-item request

- **Affected route:** `/api/tenrai?resource=anime&page=1&limit=24&order_by=popularity&sort=asc`
- **Evidence:** HTTP 200, 124,509-byte body, measured ~869 ms in one local probe.
- **Impact:** catalogue navigation and mobile parsing can be payload/latency sensitive.
- **Classification:** Confirmed single-probe performance signal, not a sustained percentile.

### C8. Sitemap API measured over one second locally

- **Affected route:** `/api/sitemap`
- **Evidence:** HTTP 200, 10,567-byte body, measured ~1.17 s in one local probe.
- **Impact:** crawler/cold-cache sitemap latency risk.
- **Classification:** Confirmed single-probe performance signal.

## Route and sitemap audit

Representative production probes:

| Route | Result |
|---|---|
| `/`, `/anime-list`, `/anime/attack-on-titan--16498`, `/blogs.html`, `/about.html`, `/terms`, `/login.html`, `/register.html`, `/search.html`, `/discover`, `/genres`, `/genre/action`, `/recommendations`, `/schedule`, `/news`, `/live`, `/upcoming-anime`, `/anime-calendar.html`, `/manhwa/`, `/sitemap.xml`, `/robots.txt` | 200 |
| `/terms.html` | 301 to `/terms` |
| `/blog/nonexistent-page`, `/this-route-does-not-exist` | 404 |

No >=400 result was found in the concurrent probe of all 99 sitemap URLs (99 URLs at the time). This does not prove every dynamic sitemap URL has complete content; it does confirm the tested sitemap locations did not return HTTP >=400 in that probe.

Sitemap implementation: [sitemap.js](/C:/Users/shoai/Downloads/animoro/api/_lib/sitemap.js) static paths, public Firestore posts/anime/upcoming/authors/categories/live events and discovery paths. It has a 50,000 URL limit and deduplication.

## API health

Confirmed healthy:

- `/api/tenrai` detail, anime directory, characters, staff and recommendations probes (200).
- `/api/blogs` (200, ~468 ms / 28.6 KB in one probe).
- `/api/sitemap` (200).

Confirmed degraded:

- unified `/api/jikan?provider=unified...` detail/directory (503 circuit-open).
- homepage popular unified request (400 AniList upstream observed).

## Frontend/meta audit

- [anime.html](/C:/Users/shoai/Downloads/animoro/anime.html), [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js), and server SEO route are covered by separate anime diagnosis.
- Login/register/admin/auth templates are `noindex,nofollow` and therefore canonical absence is less SEO-critical.
- Dynamic article [blog.html](/C:/Users/shoai/Downloads/animoro/blog.html) has SEO placeholders intended for server replacement; the article API should be verified for 200/non-200 canonical consistency.
- [terms.html](/C:/Users/shoai/Downloads/animoro/terms.html) canonical mismatch is confirmed.
- All 99 sitemap URLs tested returned no >=400 HTTP status.

## Firestore rules/indexes

- [firestore.rules](/C:/Users/shoai/Downloads/animoro/firestore.rules) and [firestore.indexes.json](/C:/Users/shoai/Downloads/animoro/firestore.indexes.json) were reviewed.
- Indexes cover posts, anime, analytics and an anime bucket/views index.
- No direct live Firestore credentials/emulator population was used in this audit, so no live document/data completeness statement is made.
- Public anime/manual detail fallback reads require published/slug constraints in both client/server code.
- Live public projections are protected server-maintained collections in rules; public live visibility is gated in rules by `publicationStatus`, `visibility`, and verification status.

Suspected/configuration risks requiring live rule-emulator or Firebase console evidence:

- Live public projection rule assumptions if projection documents omit one of the expected status/visibility/verification fields.
- Whether all frontend queries used against Firestore have matching deployed indexes.
- Whether `anime` and `upcomingAnime` manual collections have enough published records/valid slugs for sitemap fallback behavior.

## Missing data mappings / fallbacks

- Confirmed: Attack on Titan direct Tenrai detail is populated, and the separate anime diagnosis confirmed normalized backdrop reuse/no Tenrai backdrop mapping.
- Suspected: AniList normalized data can lack MAL IDs or canonical slug suffixes, affecting provider-first detail URLs.
- Suspected: stale provider/cache/fallback representations can differ in normalized fields.
- Not confirmed: live manual Firestore record completeness or collisions.

## Frontend/Browser verification limits

The integrated browser was available and home console/network capture was performed. It reported 503 and 400 unified requests. It was not practical to complete all 30+ pages interactively in this pass. HTTP route probes, source review and focused tests/build were used for the rest.

## Hypotheses requiring more evidence

- Unified circuit breaker stays open due provider/auth/upstream configuration or overly aggressive state.
- Popular 400 is a malformed provider request or upstream AniList behavior depending on sort enum/request shape.
- Large Firebase chunk is shipped on unrelated routes and affects startup.
- Some provider-normalized slugs/IDs do not match Firestore/manual records or canonical detail URLs.
- Search/filter/pagination edge cases are not fully browser-verified.
- Missing canonical/meta in some noindex/admin/auth templates may be intentional and should not be treated as SEO defects without route policy review.

## Reproducible commands

- `npm run build`
- `node --test js/anime-page-seo.test.js`
- `Invoke-WebRequest https://www.animoro.in/api/jikan?provider=unified&resource=detail&id=16498`
- `Invoke-WebRequest https://www.animoro.in/api/tenrai?resource=anime&page=1&limit=24&order_by=popularity&sort=asc`
- Probe `/terms`, `/terms.html`, `/sitemap.xml`, representative routes.
