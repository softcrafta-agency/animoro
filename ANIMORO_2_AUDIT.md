# ANIMORO 2.0 — Audit

Branch: `animoro-2.0` (created from the production state; nothing was committed to the default branch).

## Stack found
- Vanilla HTML + ES modules, multi-page, built with Vite, deployed on Vercel (`vercel.json`); `firebase.json` is kept in sync as a hosting fallback.
- Serverless functions in `api/` (Vercel Hobby plan: 12-function cap, so **no new `api/*.js` files were added**).
- Data: Tenrai (Jikan-compatible MyAnimeList proxy) via `api/tenrai.js` and `js/anime-api.js`; Firebase Auth; Firestore (`posts`, `anime`, `upcomingAnime`, `users/{uid}/myList`, `users/{uid}/favorites`); Cloudflare R2 for images; admin pages; analytics; SEO renderer `api/_lib/seo-page.js`; sitemap; robots; `llms.txt`.

## Preserved untouched
Firebase auth flows (`js/auth.js`), Firestore rules, R2 upload/delete, admin pages (still on `css/style.css` / `css/admin.css`), article pipeline and renderers, `upcomingAnime`, calendar logic, analytics (`js/visitor-analytics.js`), SEO renderer (extended, not replaced), sitemap (extended), robots, festival-theme Vite plugin, all production URLs.

## Findings that shaped the work
| Area | Finding | Decision |
|---|---|---|
| `/anime` | 308-redirects to `/anime-list` | Kept. `/anime-list` stays the canonical catalogue; nav "Anime" links to it. |
| `/articles`, `/anime-airing-today` | Redirect to `/blogs.html`, `/anime-calendar.html` | Kept; footer/nav link to the destinations directly. |
| Navigation | Different link sets per page, duplicated search icon | One generated shell (`scripts/shell-template.mjs`) applied to every public page. |
| Styling | `style.css` + `responsive.css` (≈ 3.5k lines, crimson theme) | Replaced on public pages by `css/animoro.css`; legacy class names re-styled so server-rendered markup still looks right. |
| My List | Save/remove only | Added status, episode progress, favourites (no rule changes needed — owner-only rules already cover both collections). |
| Genres | Only a filter dropdown | 18 genre pages with original copy; 14 required genres featured. |
| Tests | 209 passing; 13 suites fail only because `firebase-admin`, `@aws-sdk/client-s3`, `sanitize-html` are not installable here | Same 13 still fail for that reason only. |

## Constraints discovered
- No network for package installs in this environment, so **Vite build was not run**.
- No push access to the remote; delivered as a git patch/bundle.
- No real social profile URLs exist in the repo, so none were invented (`SOCIAL_LINKS = []`).
