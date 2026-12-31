# Animoro GSC Issue Summary

## Report date

31 December 2026

## Data availability

The repository contains four aggregate GSC CSV exports:

- `Chart.csv`
- `Critical issues.csv`
- `Metadata.csv`
- `Non-critical issues.csv`

These files provide indexing history and issue totals. They do not contain affected URL/Page rows.

`Metadata.csv` reports the sitemap as "All known pages".

No separate URL-list export was found. The blank templates and the four aggregate CSVs cannot support individual URL classification.

## Verified aggregate issue counts

| GSC issue category | Reported pages |
|---|---:|
| Excluded by noindex | 1,524 |
| Page with redirect | 25 |
| Not found (404) | 42 |
| Alternative canonical | 21 |
| Crawled - currently not indexed | 5 |
| Google-selected different canonical | 1 |
| Soft 404 | 1 |
| Discovered - currently not indexed | 15 |
| **Total reported rows** | **1,634** |

The aggregate total is a report-level count across issue categories, not the number of unique affected URLs.

## Validation status

| GSC issue category | Validation |
|---|---|
| Excluded by noindex | Failed |
| Page with redirect | Failed |
| Not found (404) | Not Started |
| Alternative page with canonical | Not Started |
| Crawled - currently not indexed | Not Started |
| Duplicate - Google chose different canonical | Not Started |
| Soft 404 | Started |
| Discovered - currently not indexed | Started |
| Duplicate without user-selected canonical | Passed, 0 pages |

## Indexing history

The `Chart.csv` aggregate timeline shows:

- 15 December 2026: 1,925 not indexed and 222 indexed.
- 19 December 2026: 1,514 not indexed and 2,309 indexed.
- 26 December 2026: 1,634 not indexed and 2,474 indexed.
- The chart ends on 28 December 2026.

These values describe the overall series at chart dates and must not be interpreted as individual affected URLs.

## URL-level classification status

| Metric | Result |
|---|---:|
| URLs imported | 0 |
| URLs classified | 0 |
| Missing URL-level information | 100% |
| Unverified URLs | 1,634 aggregate issue rows; 0 URL rows available |
| High-priority URL findings | 0 because affected URLs are unknown |

No affected URL has been classified as KEEP NOINDEX, REMOVE NOINDEX, FIX 404, KEEP 404, FIX REDIRECT, KEEP REDIRECT, FIX CANONICAL, KEEP CANONICAL, IMPROVE CONTENT, or INVESTIGATE. No URL or action was fabricated.
