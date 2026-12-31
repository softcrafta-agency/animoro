# Animoro GSC SEO Priority Report

## Status

URL-level diagnosis is blocked by a missing affected-URL export. The repository now contains four aggregate GSC exports, but they enumerate issue totals and chart history only.

The aggregate exports do not identify which URLs are affected.

## Google Search Console API status

Repository source contains a Google Search Console integration for Search Analytics query data:

- Environment variables: `GSC_SERVICE_ACCOUNT_JSON`, `GSC_SITE_URL`
- API scope: `webmasters.readonly`
- Capabilities currently implemented: Search Analytics rows filtered by article page

No GSC credentials were detected in the local shell or `.env.local` configuration.

The code does not implement the Google Search Console URL Inspection API or a Coverage API/URL enumeration capability. `GSC_SERVICE_ACCOUNT_JSON` would need to be configured, authorized for the property, and additional read-only code would need to be implemented before URL inspection or Search Analytics retrieval could run.

Do not expose or share account passwords or OAuth/service-account secrets.

## Priority 1 — Obtain URL-level exports

The supplied aggregate files are suitable for issue totals but not URL investigation.

In Google Search Console:

1. Open **Indexing > Pages**.
2. Select each affected reason under **Why pages aren't indexed**.
3. Open the detailed affected-URL table.
4. Use **Export** / **Download CSV**.
5. Preserve the original file name and place it under `gsc-exports/`.
6. Repeat for noindex, redirect, 404, alternative canonical, crawled-not-indexed, duplicate-canonical, soft-404 and discovered-not-indexed.

The CSV must contain a `URL`, `Page`, `Affected URL`, `Address`, or `Landing page` column. A chart, issue summary, or page-count table is not sufficient.

Export affected URLs separately for each reported GSC category:

1. Excluded by noindex
2. Page with redirect
3. Not found (404)
4. Alternative page with canonical
5. Crawled - currently not indexed
6. Duplicate - Google chose different canonical
7. Soft 404
8. Discovered - currently not indexed

Each export should include at least:

- Affected URL/Page
- Last crawled
- Validation status
- Google's selected canonical, where applicable
- Export date
- Existing redirect destination, where applicable

For a single-category export, use:

```powershell
node scripts/import-gsc-coverage.mjs .\gsc-export.csv --issue "Page with redirect" --out .\gsc-classified.csv
```

For a CSV containing an issue category column, use:

```powershell
node scripts/import-gsc-coverage.mjs .\GSC-COVERAGE-IMPORT-TEMPLATE.csv
```

Do not overwrite existing files. The importer refuses output collisions and does not invent URLs or recommendations.

## Priority 2 — Perform URL-level review

After the export is available, each URL must be checked for:

- Final HTTP status
- Redirect chain or loop
- Canonical URL
- Meta robots
- `X-Robots-Tag`
- Sitemap inclusion
- Internal-link presence
- Actual content availability and search value

## Priority 3 — Review likely route families only after URL confirmation

Repository diagnostics suggest that these route families may require review, but this report does not assign them to a GSC category:

- Login, registration, account, My List and search routes
- Admin routes
- Static HTML legacy routes
- `/blog/:slug`
- `/anime/:slug`
- `/upcoming-anime/:slug`
- `/manhwa/:slug`
- `/live/:slug`
- Collection and discovery routes
- Category and pagination URLs
- Apex-host variants

The URL list determines whether a route-family finding is a real affected URL.

## Current high-priority findings

No URL-specific high-priority findings can be confirmed.

## Recommended fixes

No SEO fix should be implemented yet. URL-specific fixes must wait for GSC exports and live verification.
