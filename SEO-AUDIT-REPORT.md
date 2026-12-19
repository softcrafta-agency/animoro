# Animoro Complete SEO, AEO, GEO and Technical SEO Audit

Audit date: 2026-12-09
Website: https://www.animoro.in/
Canonical host: https://www.animoro.in/

## 1. Original problems discovered

- The `/news` route was served by a static HTML template and depended on client-side JavaScript to display article cards. Its initial HTML contained no published news anchors.
- `robots.txt` had a contradictory `Allow: /api/tenrai` entry even though all `/api/` paths were disallowed. Public API routes are not intended for indexing.
- Individual article rendering did not reject every private/draft-like published record; sitemap filtering was stronger than article rendering.
- Article cover metadata omitted `og:image:alt` and `twitter:image:alt`.
- Article metadata omitted `og:site_name`.
- The live crawl showed a valid server-rendered homepage and article archive, with crawlable cards in existing implementations.
- The live sitemap was valid and used absolute HTTPS `www` URLs, but was pre-audit/deployment and its robots entry was pre-change.
- Admin, login, account, search and personal-list templates already had noindex directives.
- Article pages already had server-generated metadata, H1, breadcrumbs, cover data, BlogPosting and BreadcrumbList JSON-LD.
- The site already used crawlable `<a>` elements for article cards and related articles, and published status filtering existed.

## 2. Files inspected

- Project: `package.json`, `vite.config.ts`, `vercel.json`, `firebase.json`, `firestore.rules`
- Public templates: `index.html`, `blogs.html`, `blog.html`, `news.html`, `anime.html`, `author.html`, `category.html`, `genre.html`, `genres.html`
- Private/admin templates: `login.html`, `register.html`, `account.html`, `my-list.html`, `search.html`, `admin.html`, `admin-login.html`, `admin-post-editor.html`
- APIs: `api/blogs.js`, `api/article.js`, `api/seo-page.js`, `api/sitemap.js`
- SEO rendering helpers: `api/_lib/article-html.js`, `api/_lib/article-list-html.js`, `api/_lib/sitemap.js`, `api/_lib/seo-page.js`
- Client modules: `js/blog.js`, `js/blogs.js`, `js/news.js`, `js/article-seo.js`, `js/article-url.js`
- Crawl files: `public/robots.txt`, `public/llms.txt`
- Live and source checks: homepage, news, blogs, robots and sitemap endpoints

## 3. Files modified

- `news.html`
- `vercel.json`
- `public/robots.txt`
- `api/blogs.js`
- `api/article.js`
- `api/_lib/article-html.js`
- `api/_lib/blogs-handler.test.js`
- `api/_lib/anime-routing.test.js`
- `SEO-AUDIT-REPORT.md`

## 4. Exact fixes implemented

### News crawler visibility

- Added `<!-- NEWS_LEAD -->` and `<!-- NEWS_LATEST -->` server-render markers to `news.html`.
- Changed `/news` in `vercel.json` to route through `api/blogs.js?news=1`.
- Added a news branch to the existing blog server handler.
- The handler loads published posts, separates Anime News entries, and server-renders lead cards plus latest news cards into the initial HTML response.
- Existing news client JavaScript remains intact for interactive/category rendering.

### Private article safety

- Added a public published-post guard to `api/article.js`.
- Articles with `draft`, `private`, `deleted`, `archived`, `isPrivate`, `isDeleted`, `deletedAt`, or public false-style fields are not rendered even if a Firestore query returned status `published`.

### Article social metadata

- Added `og:site_name` to article HTML.
- Added `og:image:alt` and `twitter:image:alt` for article covers.
- Existing cover-image fallback behavior remains descriptive and does not invent article authors or dates.

### Robots

- Removed the contradictory `Allow: /api/tenrai` entry.
- Kept `/api/` disallowed; admin, admin login and admin editor routes remain disallowed.
- Preserved the sitemap declaration at `https://www.animoro.in/sitemap.xml`.

### Tests

- Added a news SSR unit test to verify published article anchors and text appear in initial HTML.
- Updated the robots routing test to require `/api/tenrai` not to be explicitly allowed.

## 5. Issues that remain unresolved

- The live production site has not been redeployed from this worktree, so live `robots.txt`, `/news`, and the new metadata are pending deployment.
- Real route status codes, canonical redirect behavior and live structured data need a post-deployment crawl.
- Lighthouse, PageSpeed and field CrUX values were not available locally; no Core Web Vitals improvement is claimed.
- Server-side HTTP status and Firestore behavior for the live content must be verified after deployment.
- Broken external images and oversized external article images can only be fully audited from the live published dataset.
- Image hosting is not converted to a new image service; no URL or storage architecture was replaced.
- No FAQ schema was fabricated. Any FAQ must be supported by visible crawlable content.

## 6. Build and test results

### Build

- `npm run build`: **PASS**
- Vite built 153 modules successfully.
- Build warning: an existing 890.72 kB `auth` bundle exceeds Vite's 500 kB advisory chunk size. No auth code or functionality was changed.

### Tests

- Focused news/archive tests: **PASS**, 6 tests.
- Full `npm test`: **PASS**, 318 tests passed, 1 suite with 318 pass/no failures after rerun.
- `git diff --check`: **PASS**

## 7. Sitemap and robots verification

### Existing sitemap implementation

- `/sitemap.xml` resolves to `api/sitemap.js`.
- It emits a valid XML `urlset`.
- It uses `https://www.animoro.in` absolute URLs.
- Published status, public/visibility markers, valid slugs and deleted/private flags are checked.
- Article, category, anime, upcoming-anime and author entries are generated by existing server-side logic.
- `lastmod` is derived only from `updatedAt`, `publishedAt`, or `createdAt`.

### Local robots verification

- Generated `dist/robots.txt` is:

```text
User-agent: *
Allow: /
Disallow: /admin.html
Disallow: /admin-login.html
Disallow: /admin-post-editor.html
Disallow: /api/
Sitemap: https://www.animoro.in/sitemap.xml
```

The pre-deployment live robots response still showed the old `Allow: /api/tenrai` entry and therefore could not verify the source change until deployment.

## 8. Structured data validation

Verified from source and tests:

- Article: `BlogPosting`, publisher Organization reference, optional Person author, dates, article section and canonical WebPage data.
- Article: `BreadcrumbList` JSON-LD.
- Author: `Person` and breadcrumb JSON-LD.
- Category: BreadcrumbList JSON-LD.
- Homepage: Organization, WebSite and SearchAction.
- News: static CollectionPage and BreadcrumbList JSON-LD.

JSON-LD is serialized safely and `<`, `>`, and `&` are escaped. No ratings, authors, dates or reviews are invented.

## 9. Mobile and performance findings

- Existing mobile viewport, responsive CSS and navigation were preserved.
- Article cover images use eager loading plus `fetchpriority="high"` and explicit dimensions.
- Article cards, related articles and author images use dimensions and lazy loading where appropriate.
- Inline article images are normalized to explicit dimensions and lazy loading.
- Private/admin/search pages remain noindex.
- No field or lab Core Web Vitals measurements were available. LCP, INP, CLS, FCP and TTFB remain post-deployment validation requirements.
- The production build reports a large existing authenticated bundle; further splitting would require JavaScript risk review and was not done in this SEO-focused change.

## 10. Recommendations for Google Search Console

1. Deploy and verify both `https://animoro.in` and `https://www.animoro.in` resolve to one canonical host.
2. Submit `https://www.animoro.in/sitemap.xml` in Google Search Console.
3. Inspect `/news`, `/blogs.html`, a recent `/blog/:slug`, `/anime-list`, and `/author/:slug` as Googlebot.
4. Request indexing for important recent articles after confirming HTTP 200 and canonical consistency.
5. Verify robots after deployment; API paths and admin paths should remain blocked or not indexed.
6. Check the Page Indexing and Crawl Stats reports for 404, redirect, soft-404 and JS-rendering patterns.
7. Review Core Web Vitals after at least one field-collection period; do not rely on the predeployment build as a CWV measurement.
8. Monitor structured data enhancement reports for BlogPosting, BreadcrumbList and Person.

## 11. Scores

Scores are estimated architectural/source-audit scores, not Lighthouse or field Search quality scores.

- Technical SEO: **8.5/10** — strong SSR and routing; post-deployment crawl and live status checks remain.
- On-page SEO: **8/10** — unique dynamic metadata and headings are established; content quality and internal linking remain editorial.
- Article SEO: **9/10** — SSR body, canonical, dates, author, breadcrumbs and JSON-LD are implemented.
- AEO: **8/10** — crawlable summaries, headings, authors and structured context; FAQ only should be added where visible.
- GEO: **8.5/10** — consistent brand, Organization, Person and article entity references.
- Image SEO: **8/10** — alt/dimension/lazy/eager behavior exists; live external dataset audit remains.
- Performance: **7/10** — verified build but no field or lab CWV measurements.
- Indexing readiness: **9/10** — published filtering, SSR article/archive/news and sitemap foundations are strong.

## 12. Internal Links and Article Schema implementation

### Internal Links

- Added `Internal Links` and `Article Schema` collapsible sections to the article editor.
- Added published-article search across title, anime name, category, author and keywords.
- Added related-article suggestions ranked by anime, category, title terms and tags.
- Added manual article selection, removal and custom anchor text.
- Added cursor-position insertion using existing rich-text selection.
- Added duplicate internal-link prevention and publish-time broken `/blog/:slug` validation.
- Added an internal link count to the editor.
- Stored selected links in the optional `posts.internalLinks` array.
- Server article rendering merges manually selected links into the existing Related Articles section and only includes published slugs.

### Article Schema

- Added dedicated schema fields for type, headline, description, image, author, publisher, logo, dates, section, keywords, main entity and canonical URL.
- Supported `NewsArticle`, `Article`, and `BlogPosting`.
- Schema fields auto-populate from title, excerpt, cover, author, categories and tags.
- The initial article HTML now reads optional `posts.articleSchema` fields and emits one Article JSON-LD script plus a separate BreadcrumbList script.
- `dateModified` is refreshed as an ISO string on article saves and updates.
- Existing `publishedAt` remains the publication source when no manual date is supplied.
- Canonical schema data is forced to the article route canonical URL.
- Published articles are blocked for invalid or mismatched schema fields; drafts receive warnings.
- Author schema is kept consistent with the visible article author.

### Database changes

No collection or document structure was replaced. Optional fields are now used:

- `posts/{id}.internalLinks`: array of `{slug,title,anchorText,path}` objects.
- `posts/{id}.articleSchema`: normalized Article/NewsArticle/BlogPosting fields.

Existing `posts` fields such as `title`, `slug`, `excerpt`, `content`, `coverImage`, `authorName`, `publishedAt`, `updatedAt`, `categories`, `tags`, `keywords`, and `status` remain the source of defaults.

### Testing additions

- Added internal-link normalization, search and suggestion ranking tests.
- Added Article schema normalization and validation tests.
- Added SSR test coverage for `NewsArticle` JSON-LD and duplicate Article script prevention.
- Full suite: **325 passed, 0 failed**.
- Production build: **passed**.

### Deployment steps

1. Deploy the Vercel build.
2. Open `admin-post-editor.html` and create or edit a test article.
3. Publish a test article only after checking schema warnings and internal-link validation.
4. Inspect the live article HTML and confirm one canonical link and one Article JSON-LD script.
5. Validate the JSON-LD in Google's Rich Results Test or Schema Markup Validator.
6. Verify updates change `dateModified` without changing `publishedAt`.
