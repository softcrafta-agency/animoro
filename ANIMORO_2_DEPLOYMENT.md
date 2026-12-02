# ANIMORO 2.0 — Deployment

1. Review the `animoro-2.0` branch / patch. Install deps and run `npm test` and `npm run build` locally first (the build has not been run).
2. Deploy to a Vercel **preview**. Smoke-test: `/`, `/discover?genre=fantasy`, `/genre/isekai` (view-source should show the genre H1 and canonical), `/anime/<existing slug>` (JSON-LD present), `/recommendations`, `/schedule`, `/news`, `/my-list` signed in and out, login/register/account, `/sitemap.xml`, `/anime` → `/anime-list` redirect.
3. Confirm `vercel.json` `functions["api/seo-page.js"].includeFiles` still includes `dist/*.html` so `dist/genre.html` is available.
4. Promote to production. Submit the sitemap in Search Console.

## Database
No schema or rule changes. New optional fields on `users/{uid}/myList/{id}`: `watchStatus`, `episodesWatched`, `episodes` (old documents are read as "Plan to Watch", 0 watched). `users/{uid}/favorites` is now used (owner-only rule already exists).

## Rollback
Revert the merge commit; all changes are additive on the server side and old documents remain valid.

## Open items before launch
- Add real social profile URLs to `SOCIAL_LINKS` in `scripts/shell-template.mjs`, then run `node scripts/apply-shell.mjs`.
- Verify Tenrai characters/staff/recommendations responses.
- Run Lighthouse on `/` and `/anime/<slug>`.
