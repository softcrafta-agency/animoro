# Phase 3 Findings

## Scope

This diagnosis investigated:

- `/hidden-gems/`
- Five sitemap URLs with noindex or conflicting robots directives
- Twelve URLs not found in the static crawl's internal-link pass

No SEO, routing, canonical, sitemap or Firestore changes were made.

## 1. `/hidden-gems/`

**Live evidence**

- HTTP 404
- Meta robots `noindex, nofollow`
- `X-Robots-Tag: noindex, nofollow`
- No canonical
- Included in the live sitemap through `STATIC_PATHS`
- Linked from article-discovery navigation in many templates

**Why it is failing**

- Vercel rewrites `/hidden-gems/` to `/api/blogs?discovery=hidden-gems`.
- The API evaluates published article records using the `hidden-gems` ranking model.
- The route returns 404 when no ranked article meets its quality, completeness and editorial-verification requirements.
- The ranking is not merely low article exposure: it currently requires `editorialVerified === true` and quality/completeness scores of at least 60.

**Should it be 200/301/404/410?**

- A 200 is appropriate only after sufficient genuinely qualifying articles are available.
- A 301 is not recommended because no evidence identifies a permanently equivalent replacement route.
- 404 is currently technically consistent with no qualifying content.
- 410 would be appropriate only if the route is intentionally retired; the repository does not currently treat it that way.

**Recommendation**

Keep the current 404 behavior unless qualifying content becomes available. Before that happens, remove `/hidden-gems/` from sitemap and stale internal discovery navigation, or clearly redesign the route to use available eligible content. This is a content/sitemap consistency issue, not evidence of a GSC finding.

## 2. Noindex and conflicting-directive URLs

### Hindi Dubbed Anime

- HTTP 200
- Meta noindex, follow
- Canonical matches URL
- Sitemap included
- Internal navigation exists
- Collection is designed for verified Hindi-audio evidence

**Classification:** Intentionally noindex until the collection has at least 12 eligible titles.

### Multiple Seasons Anime

- HTTP 200
- Meta noindex, follow
- Canonical matches URL
- Sitemap included
- Internal navigation exists
- Collection uses explicit season-count metadata

**Classification:** Intentionally noindex until at least 12 eligible titles satisfy the criterion.

### Overpowered-MC Anime

- HTTP 200
- Meta noindex, follow
- Canonical matches URL
- Sitemap included
- Internal navigation exists
- Collection uses editorially verified theme tags

**Classification:** Intentionally noindex until at least 12 eligible titles satisfy the criterion.

### Anime Year 2027

- HTTP 200
- Meta robots: `index, follow`
- HTTP `X-Robots-Tag: noindex, follow`
- Canonical matches URL
- 24 server-rendered cards
- Sitemap included
- No exact static sitemap-page link found

**Classification:** Conflicting directives. The HTTP header must be reconciled with meta robots after deciding whether the page has adequate unique value.

### Anime Year 2025

- HTTP 200
- Meta robots: `index, follow`
- HTTP `X-Robots-Tag: noindex, follow`
- Canonical matches URL
- 24 server-rendered cards
- Sitemap included
- No exact static sitemap-page link found

**Classification:** Conflicting directives. The HTTP header must be reconciled with meta robots after deciding whether the page has adequate unique value.

## 3. Internally unlinked URLs

The static crawl found twelve URLs without exact hrefs from other crawled sitemap pages.

### Genuine orphan risk

- The two Manhwa detail URLs are valuable but may also receive dynamic recommendation links.
- The Suspense, Mecha, School and Historical genre pages are likely reachable from dynamically rendered genre directories.
- The Comedy, Adventure, Psychological and Slice-of-Life discovery pages are likely reachable through recommendation/profile or dynamic catalogue links.
- The 2025 and 2027 year pages should receive context from upcoming/year navigation when indexed.

The static crawl cannot prove that these pages are absent from JavaScript-rendered navigation, so these remain orphan candidates rather than confirmed orphan pages.
