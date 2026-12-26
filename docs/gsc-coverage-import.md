# Google Search Console coverage import

URL-level diagnosis is intentionally pending until the corresponding Search Console exports are available. Aggregate issue counts do not identify which URLs should remain excluded, be redirected, return 404, or receive content changes.

## Template

Fill `GSC-COVERAGE-IMPORT-TEMPLATE.csv` with one URL per row. The template has one starter row for each reported issue category; duplicate rows to add additional URLs. Keep the exact issue label in `issue_category`. Leave unknown fields blank rather than guessing.

Supported issue categories:

- Excluded by noindex
- Page with redirect
- Crawled, currently not indexed
- Duplicate, Google chose different canonical
- Not found (404)
- Alternative page with canonical
- Soft 404
- Discovered, currently not indexed

Useful optional columns include the export date, first detection, last crawl, validation status, Google's selected canonical, the user-declared canonical, redirect destination, and notes.

## Import

From the repository root, import a completed template or an export with an issue column:

```powershell
node scripts/import-gsc-coverage.mjs .\GSC-COVERAGE-IMPORT-TEMPLATE.csv
```

For a Search Console export containing only URLs for a single issue, supply its category:

```powershell
node scripts/import-gsc-coverage.mjs .\gsc-export.csv --issue "Page with redirect" --out .\gsc-classified.csv
```

The importer accepts a URL, Page, Affected URL, or Landing page column. It writes a separate `*.classified.csv` by default and refuses to overwrite an existing output. Rows are tagged with a normalized issue code, URL validity/site-host status, duplicate URL flag, and `pending_url_review` status. Empty template rows are skipped.

The importer does not fetch pages, inspect robots/canonical directives, decide whether a URL is valuable, or recommend redirects/content changes. Every URL-level action remains pending review against the live route and actual page content.
