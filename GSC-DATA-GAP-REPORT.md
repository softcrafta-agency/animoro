# GSC Data Gap Report

## Confirmed data

Confirmed from the repository and live crawl:

- Live sitemap URL: `https://www.animoro.in/sitemap.xml`
- Live sitemap status: 200
- Sitemap URLs audited: 130
- HTTP 200: 129
- HTTP 404: 1
- Potential noindex URLs: 5
- Potential canonical mismatches: 0
- Potential redirects: 0

Confirmed from aggregate GSC exports:

| Issue | Reported pages | Validation |
|---|---:|---|
| Excluded by noindex | 1,524 | Failed |
| Page with redirect | 25 | Failed |
| Not found (404) | 42 | Not Started |
| Alternative canonical | 21 | Not Started |
| Crawled - currently not indexed | 5 | Not Started |
| Google-selected different canonical | 1 | Not Started |
| Soft 404 | 1 | Started |
| Discovered - currently not indexed | 15 | Started |

## Unavailable data

The following actual GSC URL lists are unavailable:

- Noindex affected URLs
- Redirect affected URLs
- 404 affected URLs
- Alternative-canonical affected URLs
- Crawled-not-indexed affected URLs
- Google-selected-different-canonical affected URLs
- Soft-404 affected URLs
- Discovered-not-indexed affected URLs

The individual URLs responsible for the 1,634 aggregate issue rows remain unknown.

## Search Analytics

The repository has a Search Analytics integration that requires:

- `GSC_SERVICE_ACCOUNT_JSON`
- `GSC_SITE_URL`
- A service account authorized for the `www.animoro.in` property

No GSC credentials were detected. Search Analytics could provide top queries/pages but would not be an authoritative affected-URL coverage list.

## Required GSC exports

In Google Search Console:

1. Open **Indexing > Pages**.
2. Select each coverage reason.
3. Open the affected URL table.
4. Export a CSV containing the `URL` or `Page` column.
5. Place exports in [gsc-exports/](/C:/Users/shoai/Downloads/animoro/gsc-exports).

CSV files containing chart counts or issue totals are not sufficient for URL-level classification.

## Completion state

Phase 2 remains incomplete because actual affected URL records have not been imported.

The technical crawl has discovered real repository/live evidence, but the sitemap findings above must remain labeled as potential technical issues rather than confirmed GSC coverage findings.
