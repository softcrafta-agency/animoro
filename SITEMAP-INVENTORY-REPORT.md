# Sitemap Inventory Report

## Summary

- Live sitemap: `https://www.animoro.in/sitemap.xml`
- Live sitemap HTTP status: **200**
- Unique sitemap URLs extracted: **130**
- Inventory file: [gsc-exports/sitemap-inventory.csv](/C:/Users/shoai/Downloads/animoro/gsc-exports/sitemap-inventory.csv)

## Inventory coverage

The inventory includes the URL, repository-derived page type, `lastmod` value where present, canonical expectation and sitemap source.

The sitemap generator [api/_lib/sitemap.js](/C:/Users/shoai/Downloads/animoro/api/_lib/sitemap.js) includes static paths, published articles, published/manual anime records, published upcoming records, authors, eligible discovery paths, live events and eligible collection cache entries.

## Page-type distribution

The inventory must be interpreted as a sitemap snapshot; repository and live data can change after generation.

## Confirmed findings

- The live sitemap returns XML and contains 130 unique locations.
- The inventory CSV contains no invented URLs.
- Each URL has a canonical expectation based on the HTTPS `www.animoro.in` origin and the URL path/query.

## Remaining gap

This is a sitemap inventory, not proof that every URL is included in Google's sitemap index or selected as a canonical. Google Search Console's sitemap report and URL-level coverage export remain required.
