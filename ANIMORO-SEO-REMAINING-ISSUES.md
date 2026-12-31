# Animoro SEO Remaining Issues

## Deployment

Changes are local and have not been deployed or pushed. Production verification requires a normal reviewed deployment.

## Hidden Gems

`/hidden-gems/` remains a 404 unless published articles satisfy the existing quality and editorial-verification threshold.

The route must not be forced to 200. A future 200 response is appropriate only if ranked qualifying content exists.

## Collection pages

The three collection routes remain noindex until 12 qualifying entries exist.

Their content thresholds and sitemap cache synchronization should be reviewed after the next deployment and data refresh.

## GSC

Remaining GSC limitations:

- No URL-level affected-URL export was available.
- 1,524 noindex pages cannot be individually classified.
- 25 redirect pages cannot be independently verified.
- 42 404 pages cannot be individually mapped.
- 21 alternative canonical pages remain unverified.
- Crawled-not-indexed, Google-canonical, soft-404 and discovered-not-indexed URLs remain unverified.

## Performance

No dedicated Lighthouse or Playwright performance run was performed.

The production build succeeded. Browser Core Web Vitals require a post-deployment measurement in a real browser.
