# Technical URL Audit Report

## Summary

- Sitemap URLs audited: **130**
- HTTP 200: **129**
- HTTP 404: **1**
- Redirected URLs observed during direct sitemap audit: **0**
- Potential noindex findings: **5**
- Potential 404 findings: **1**
- Potential canonical mismatch findings: **0**
- URLs without a detected technical exception: **124**
- Internally linked: **118**
- Not found in the crawled site's internal links: **12**

The audit is technical evidence only. It does not confirm Google Search Console coverage classifications.

## Potential noindex

| URL | Evidence | Potential issue |
|---|---|---|
| `https://www.animoro.in/hindi-dubbed-anime/` | HTTP 200; meta robots `noindex, follow`; sitemap included | Potential noindex |
| `https://www.animoro.in/anime-status/multiple-seasons/` | HTTP 200; meta robots `noindex, follow`; sitemap included | Potential noindex |
| `https://www.animoro.in/anime-by-theme/overpowered-mc/` | HTTP 200; meta robots `noindex, follow`; sitemap included | Potential noindex |
| `https://www.animoro.in/anime/year/2027` | Meta robots `index, follow`; `X-Robots-Tag: noindex, follow`; sitemap included | Potential noindex |
| `https://www.animoro.in/anime/year/2025` | Meta robots `index, follow`; `X-Robots-Tag: noindex, follow`; sitemap included | Potential noindex |

The `/anime/year/2027` and `/anime/year/2025` pages have conflicting meta and header directives and require reconciliation. The three collection routes are explicitly noindexed by the live HTML and are present in the sitemap.

## Potential 404

| URL | Evidence |
|---|---|
| `https://www.animoro.in/hidden-gems/` | HTTP 404; noindex meta and `X-Robots-Tag`; sitemap included |

This is a sitemap/non-indexable consistency issue requiring investigation of the article discovery route and its live ranked-data state.

## Potential canonical mismatch

No live sitemap URL showed a canonical that differed from its repository-derived canonical expectation.

## Internal linking

The crawl found 118 sitemap URLs linked from at least one other crawled sitemap page. Twelve sitemap URLs were not found in the crawled links. The internal-link result is limited to href values found in fetched sitemap pages and does not prove that all GSC-crawled discovery or navigation sources are covered.

## Audit files

- [gsc-exports/technical-url-audit.csv](/C:/Users/shoai/Downloads/animoro/gsc-exports/technical-url-audit.csv)
- [gsc-exports/sitemap-inventory.csv](/C:/Users/shoai/Downloads/animoro/gsc-exports/sitemap-inventory.csv)
