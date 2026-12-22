# ANIMORO Anime Page — Step 1 Diagnosis

Date: 2026-12-22
Scope: read-only diagnosis only. No source, data, configuration, CSS, or deployment changes were made.

## 1. Executive summary

The production Tenrai route and Attack on Titan (`mal_id=16498`) Tenrai detail/catalogue data are currently healthy. The production `/anime/attack-on-titan--16498` response is HTTP 200 and contains server-rendered Attack on Titan title, poster, synopsis, facts, and structured data.

The main confirmed frontend defect is in [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js): `mergeManualAnimeDetail` is declared inside `youtubeEmbed`, making it unavailable to `loadDetail`. Detail slugs containing a MAL ID call that outer name, so a ReferenceError is likely to enter the detail error/fallback path even when provider data is successfully fetched. This can produce the “Full profile unavailable” state and prevent the cinematic client profile, characters, staff, trailer, and similar-anime sections from being initialized.

The `/api/jikan?provider=unified` production route is also currently unhealthy: both detail and directory probes returned HTTP 503 with `AniList and Jikan are temporarily unavailable` and `anilist:CircuitOpen`, `jikan:CircuitOpen`. The frontend/API code is designed to fall back to Tenrai for many operations, and direct Tenrai routes are currently healthy, so this unified-route failure is not by itself sufficient evidence that the whole anime page is broken. It is a confirmed availability problem in one provider path and may contribute to inconsistent/slow fallback behavior.

## 2. Attack on Titan expected-versus-actual

Direct Tenrai detail response for Attack on Titan (`16498`) contains:

- title: `Shingeki no Kyojin`
- English title: `Attack on Titan`
- Japanese title: `進撃の巨人`
- poster: Tenrai/MyAnimeList CDN webp
- score: `8.58`
- scored-by: `3,138,066`
- genres: Action, Award Winning, Drama, Suspense
- status: Finished Airing
- synopsis: present (1,157 characters)
- trailer: YouTube URL present
- 25 episodes, TV, year 2013

The server-rendered production page is HTTP 200 and includes the title, poster, synopsis, facts, and Anime JSON-LD. It does not currently prove all client-only sections (characters, staff, similar anime, related articles) render successfully in a browser; browser console/network inspection was not available from the Computer Use service in this environment.

## 3. Required issue table

| Issue | Affected File | Root Cause | Evidence | Severity |
|---|---|---|---|---|
| ID detail pages can enter the full-profile fallback despite provider data | [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js), `youtubeEmbed` / `loadDetail` (lines 104-143 and 368-392) | `mergeManualAnimeDetail` is declared inside `youtubeEmbed`, so it is scoped to `youtubeEmbed` and is not available to `loadDetail`; `loadDetail` calls it for `--ID` slugs. | `mergeManualAnimeDetail` is nested at [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js:114), while the outer call is at [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js:377). JavaScript syntax is valid, but runtime lookup in `loadDetail` resolves no outer function. | Critical |
| Unified provider route unavailable/circuit open | [jikan.js](/C:/Users/shoai/Downloads/animoro/api/jikan.js), unified handler; anime provider circuit breaker/service files | Live unified AniList/Jikan providers are unavailable and reported circuit-open. | Production `/api/jikan?provider=unified&resource=detail&id=16498` and directory probe returned 503: `AniList and Jikan are temporarily unavailable`, with `anilist:CircuitOpen` and `jikan:CircuitOpen`. | High |
| Detail backdrop is effectively a poster reuse rather than a verified backdrop | [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js), `renderDetail`; [anime-api.js](/C:/Users/shoai/Downloads/animoro/js/anime-api.js), `normalizeAnime` | Normalized Tenrai anime sets `bannerImage: ''` and renderDetail sets the backdrop image to `anime.coverImage`/poster. | `normalizeAnime` does not derive a Tenrai backdrop and sets `bannerImage: ''`; renderDetail uses `cover` for both poster and `.detail-backdrop`. The Tenrai Attack on Titan payload inspected has poster images but no normalized backdrop. | Medium |
| Client detail profile and optional sections depend on successful provider merge/render path | [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js), `loadDetail` / `renderDetail` / `loadPeople` / `loadSimilar` / `loadRelatedArticles` | The outer detail catch replaces/overlays the server profile and retry state rather than guaranteeing the full client profile. Optional sections are hidden and only populated after successful detail render. | `loadDetail` catch renders “Full profile unavailable” and retry; nested merge defect can enter this catch. Character/staff/similar/article loaders are invoked only after `renderDetail`. | High |
| Unified provider outage may make provider-first requests fail before Tenrai fallback | [anime-api.js](/C:/Users/shoai/Downloads/animoro/js/anime-api.js), `getAnimeDirectory` / `getAnimeDetails`; [jikan.js](/C:/Users/shoai/Downloads/animoro/api/jikan.js) | Frontend directory/detail functions try unified first, and only directory/detail code then falls back to Tenrai on a thrown unified request. Unified 503 should trigger fallback for non-400 catalog/detail errors, subject to response handling. | Unified route is 503 live; Tenrai routes are 200. The fallback is implemented, but provider outage/circuit state can add latency and create inconsistency between direct Tenrai and unified provider representations. | High |
| Live fallback health cannot be confirmed as browser-complete | Not a confirmed code defect | Browser console/network observations could not be performed through the available Computer Use integration (`platform unavailable`). | Direct HTTP API probes succeeded, but rendered in-browser module execution, console errors, failed CDN requests, and responsive layout could not be observed. | Medium |

## 4. API and database health

### Confirmed healthy

- `/anime-list`: HTTP 200.
- `/anime/attack-on-titan--16498`: HTTP 200.
- `/api/tenrai?resource=detail&id=16498`: HTTP 200.
- `/api/tenrai?resource=anime&page=1&limit=24...`: HTTP 200, with 30,985 total items and pagination.
- `/api/tenrai?resource=characters&id=16498`: HTTP 200.
- `/api/tenrai?resource=staff&id=16498`: HTTP 200.
- `/api/tenrai?resource=recommendations&id=16498`: HTTP 200.

### Confirmed unhealthy

- Unified detail route: HTTP 503, AniList/Jikan circuit-open.
- Unified anime directory route: HTTP 503, AniList/Jikan circuit-open.

### Firestore

No authenticated/local credentialed Firestore browser session or emulator data audit was performed. Source review confirms manual detail fallback queries `anime` by published visibility and slug in [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js), and server-side [seo-page.js](/C:/Users/shoai/Downloads/animoro/api/_lib/seo-page.js) does the equivalent. Missing manual records are therefore expected unless provider/manual fallback succeeds. Firebase/runtime health could not be confirmed live without a browser or emulator credentials.

## 5. Confirmed frontend rendering analysis

- Catalogue rendering is based on [browse.js](/C:/Users/shoai/Downloads/animoro/js/browse.js) and [anime-api.js](/C:/Users/shoai/Downloads/animoro/js/anime-api.js). It can show loading/error/empty states and create cards through [components.js](/C:/Users/shoai/Downloads/animoro/js/components.js).
- The live Tenrai catalogue endpoint is large/valid enough for cards, but browser card rendering could not be conclusively observed.
- [anime.js](/C:/Users/shoai/Downloads/animoro/js/anime.js) intentionally hides optional characters/staff sections until data exists, and [loadPeople](/C:/Users/shoai/Downloads/animoro/js/anime.js:311) uses `Promise.allSettled`, so either collection failing should not block the other.
- The similar section degrades to shared genre similarity if recommendations fail or return fewer than six, then poster rendering may show an empty state.
- Related articles are hidden if no matching posts or load fails.
- Missing synopsis falls back to a no-synopsis string in the client. Server SEO also omits/uses generic copy if absent.
- `renderDetail` is tolerant of many missing fields, but it depends on `anime.title`, `coverImage`, and valid normalized values. Invalid optional structures may still fail where code assumes arrays/objects (for example relation entries, stream entries, and title arrays).

## 6. Suspected problems

1. Unified provider circuit breaker may remain open or be treated too aggressively, causing persistent 503s despite Tenrai availability.
2. Stale or expired local cache combinations may produce catalogue/detail representations inconsistent with direct Tenrai responses.
3. CDN image failures or hotlink/format variations may leave cards/posters falling back to `/favicon.svg` or broken image states.
4. Some AniList normalized records lack MAL IDs and/or slugs and may produce canonical URL/ID mismatches in provider-first responses.
5. Manual Firestore records can override provider fields or sources in merge logic; source/ID/slug/rating behavior should be verified against real records.
6. Browser modules/CSS assets could have production 404 or MIME issues not detectable from HTML/API curl probes.

## 7. Issues needing more investigation

- Browser console and Network tab (module 404/500, CORS, CSP, JS exceptions).
- Production Vercel function logs and deployment/function region for unified and Tenrai routes.
- Firestore live records: `anime.visibility`, `slug`, `malId`, and provider/manual merge collisions.
- Browser verification of catalogue card, top-rated rail, search/filter/sort/pagination behavior.
- CDN and image URL status for Attack on Titan and catalogue cards.
- Local versus production environment variables/provider keys.
- Responsive CSS/layout at mobile/tablet/desktop breakpoints.
- Whether server HTML remains visible while client code throws or whether the page visibly shows “Full profile unavailable.”

## 8. IDs, slugs, and canonical URLs

- [anime-url.js](/C:/Users/shoai/Downloads/animoro/js/anime-url.js) generates paths with MAL ID suffixes and [vercel.json](/C:/Users/shoai/Downloads/animoro/vercel.json) routes `/anime/:slug*` to SEO.
- Attack on Titan canonical/route form is `/anime/attack-on-titan--16498`, which server and code recognize.
- Detail slug validation accepts plain slugs or `title--positiveId`.
- Risk: provider-normalized objects can have an ID/slug mismatch if AniList records are selected and MAL ID is absent or appended/overwritten incorrectly.
- Attack on Titan direct Tenrai uses a valid MAL ID and stable suffix; no mismatch was confirmed.

## 9. Recommended solutions (diagnostic, not applied)

1. Move `mergeManualAnimeDetail` out to module scope beside `youtubeEmbed`, or remove duplication and use one shared implementation.
2. Investigate unified AniList/Jikan circuit state, upstream credentials/timeouts, and whether fallbacks are hidden by 503/circuit-open behavior. Preserve Tenrai fallback with explicit diagnostics.
3. Add or correctly normalize a real Tenrai backdrop field only if source data provides one; otherwise either retain an intentional poster backdrop or remove the backdrop claim rather than presenting a duplicate poster.
4. Keep the server-rendered facts visible but make client enhancement independently failure-tolerant; do not replace working server content with a generic unavailable state solely because optional client merge/render work failed.
5. Obtain browser/Vercel/Firestore evidence before changing provider/API/data behavior.
6. Audit real Firestore manual records and provider/manual merge precedence.
7. Verify card rendering and rails directly in browser because HTTP/API health alone does not prove DOM/CSS correctness.

## 10. Final diagnosis status

**Confirmed:** unified providers 503/circuit-open; client `mergeManualAnimeDetail` scoping defect; Tenrai detail/catalogue/characters/staff/recommendations healthy; Attack on Titan server page healthy; normalized backdrop is poster reuse/no Tenrai backdrop.

**Suspected:** persistent circuit state, caching inconsistency, CDN/image failures, provider slug/ID mismatch, Firestore merge collisions, browser asset/runtime issues.

**Needs more investigation:** browser console/network, Vercel logs, live Firestore records, responsive layout, and complete in-browser catalogue/top-rated/search/filter/pagination behavior.
