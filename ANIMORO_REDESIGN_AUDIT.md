# ANIMORO Redesign Audit

Date: 2026-11-29

## Architecture

Animoro is a Vite-built, primarily static HTML and JavaScript website served by Vercel APIs. It uses Firebase Authentication and Firestore, a cached Tenrai/Jikan-compatible anime proxy, Cloudflare R2/Firebase storage, server-rendered article/anime SEO routes, and a role-controlled admin dashboard.

## Existing features

- Public article, blog, category, author, anime, upcoming, airing, manhwa and search routes.
- Firebase user accounts and owner-scoped `myList`, `favorites` and `recentlyViewed` records.
- Jikan/Tenrai anime catalogue with caching, stale fallback and request throttling.
- Upcoming and episode calendars backed by Firestore.
- Article editor, authors, SEO tools, analytics, sitemap and robots infrastructure.
- Admin authorization through UID/email and `admins/{uid}` role records.

## Public routes

The main public routes include `/`, `/search.html`, `/anime-list`, `/anime/:slug`, `/upcoming-anime`, `/upcoming-anime/:slug`, `/anime-calendar.html`, `/my-list.html`, `/blogs.html`, `/blog/:slug`, `/category.html`, `/author/:slug`, `/manhwa`, `/about.html`, `/contact.html`, and `/privacy`.

## Database structure

Primary collections are `posts`, `authors`, `anime`, `animeLists`, `upcomingAnime`, `imageAssets`, `categories`, `contacts`, `admins`, `siteSettings`, and private `users/{uid}` subcollections. Analytics collections are server-only. The redesign adds no new production collections.

## Reference comparison

The reference website exposes a strong vibe-search entry point, natural-language example searches, mood-first genre browsing, concise recommendations, and a no-account discovery flow. Animoro now exposes equivalent original discovery patterns: homepage title/vibe search, actionable mood links, genre browsing, popular/seasonal/upcoming catalogue cards, and metadata-filtered search links.

## Missing features addressed

- Homepage anime discovery was added alongside editorial content.
- Homepage sections now call live popular, seasonal and upcoming catalogue services.
- Metadata-based recommendation categories and explanations are available in a reusable module.
- Shared navigation includes Discover and Genres entry points.
- Mobile and desktop discovery panels have responsive styles.

## Performance and reliability

The existing anime API uses in-memory request sequencing, localStorage caching, stale responses and a 10-second timeout. Homepage calls remain guarded by empty/error states and existing Firestore fallbacks. Further work must verify production bundles and Core Web Vitals.

## SEO

Canonical, Open Graph, sitemap, robots and server-rendered article/detail systems already exist. Public filter combinations remain non-indexed through existing search behavior. Internal discovery links preserve stable catalogue and article routes.

## Security concerns

Firestore ownership rules protect private user lists and profiles. Public posts, anime and upcoming records remain read-only to visitors. Admin operations require server or Firestore admin authorization. The redesign does not expose credentials or add client-side write access.

## Recommendations

Keep clean existing article and anime URL routes, avoid indexing filter combinations, retain the cache-first API, and verify security rules and production rendering after deployment.
