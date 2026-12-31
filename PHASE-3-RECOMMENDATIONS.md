# Phase 3 Recommendations

## High priority

1. `/hidden-gems/`
   - Do not permanently redirect this URL.
   - Keep a genuine 404 until qualifying hidden-gem articles exist.
   - Remove it from sitemap and stale navigation if the route remains empty.
   - If editorially verified qualifying articles become available, retain indexable 200 behavior and normal sitemap inclusion.

2. `/anime/year/2027`
   - Decide whether the year catalogue is intentionally indexable.
   - Align meta robots and `X-Robots-Tag`.
   - Add natural links from the 2027 upcoming page and relevant catalogue navigation.

3. `/anime/year/2025`
   - Decide whether the year catalogue is intentionally indexable.
   - Align meta robots and `X-Robots-Tag`.
   - Add natural links from catalogue/year navigation.

## Medium priority

4. `/hindi-dubbed-anime/`
   - Keep noindex while eligible verified titles remain fewer than 12.
   - A review should occur after enough verified records exist.

5. `/anime-status/multiple-seasons/`
   - Keep noindex while eligible titles remain fewer than 12.
   - Do not infer season counts to expand the collection.

6. `/anime-by-theme/overpowered-mc/`
   - Keep noindex while eligible titles remain fewer than 12.
   - Do not infer themes without explicit editorial verification.

## Internal-link recommendations

No links should be inserted without implementation approval.

Recommended natural link targets:

- `/manhwa/the-greatest-estate-developer`: Manhwa landing featured-card area or related-comic cards.
- `/manhwa/myeolmang-ihu-ui-segye-md-14b81959-13ed-46eb-a277-da66f672acb5`: related-comic cards or one relevant Manhwa landing context.
- `/genre/suspense`: `/genres`, Psychological, Mystery.
- `/genre/mecha`: `/genres`, Action, Sci-Fi.
- `/genre/school`: `/genres`, Slice-of-Life, Romance.
- `/genre/historical`: `/genres`, Action, Drama.
- `/anime/genre/comedy`: `/anime-list`, Comedy recommendation context.
- `/anime/genre/adventure`: `/anime-list`, Adventure recommendation context.
- `/anime/genre/psychological`: `/anime-list`, Dark/Psychological recommendation context.
- `/anime/genre/slice-of-life`: `/anime-list`, Relaxing/Slice-of-Life context.
- `/anime/year/2027`: upcoming-anime catalogue and 2027 articles.
- `/anime/year/2025`: anime catalogue and 2025 editorial context.

## Confidence

- High confidence: hidden-gems route behavior, collection threshold policy, and year-route robots conflict.
- Medium confidence: collection noindex status should remain intentional until 12 eligible titles exist.
- Low to medium confidence: static orphan candidates may already receive dynamic in-app links not captured by this crawl.
