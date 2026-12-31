# Animoro SEO Test Results

## Initial state

- Baseline build: passed.
- Baseline full Node suite: 675 passed, 0 failed.

## Final state

### Production build

`npm run build`

- Passed.
- Vite completed successfully.
- Existing large Firebase chunk warning remains.

### Full Node suite

`node --test`

- 676 passed.
- 0 failed.
- 0 cancelled.

### Targeted SEO suite

`node --test api/_lib/anime-discovery.test.js api/_lib/anime-routing.test.js api/_lib/sitemap.test.js api/_lib/sitemap-handler.test.js`

- 38 passed.
- 0 failed.

### GSC importer suite

`node --test scripts/import-gsc-coverage.test.js`

- 9 passed.
- 0 failed.

## Live technical crawl

Fresh crawl results:

- Sitemap URLs: 129
- HTTP 200: 128
- HTTP 404: 1
- Potential noindex: 3 collection URLs
- Potential canonical mismatch: 0
- Potential redirect: 0

The live result is a separate snapshot and does not prove production deployment of local source changes.
