# Anime collections

Animoro serves the ten collection routes and `/collections/` through the existing Vercel `/api/seo-page` function and anime HTML shell. Collection definitions, eligibility, ranking, filters, sorting, and pagination are shared in `js/anime-collections.js`. No collection introduces a second anime-detail route or a new runtime dependency.

## Metadata providers and evidence

- AniList GraphQL supplies anime titles, images, descriptions, genres, scores, score-distribution counts, popularity, release data, format, status, episodes, and source material.
- Jikan supplies MyAnimeList catalogue metadata including score, scored vote count, member count, popularity rank, format, and source material.
- Neither provider exposes actual audio-track language availability in the fields used by Animoro. A streaming link or subtitle field is not audio evidence.
- AniList source material is used only for its reported value. Manhwa classification requires Jikan's source-material value to be exactly `Manhwa`; a web novel or an unspecified source is not inferred to be manhwa.

Provider documentation: [AniList API](https://docs.anilist.co/) and [Jikan API](https://docs.api.jikan.moe/).

## Hindi audio availability

Hindi availability is server-only and defaults to `UNKNOWN`. Only a record with `hindiDubStatus: "VERIFIED"`, an explicit Hindi entry in `audioLanguages`, a non-empty `verificationSource`, and a UTC `lastVerifiedAt` timestamp can enter `/best-anime-in-hindi/`. Subtitle-only evidence, missing records, malformed records, and records marked `NOT_AVAILABLE` are not displayed as Hindi dubbed.

The Firestore document shape is:

```json
{
  "animeId": "mal:16498",
  "hindiDubStatus": "VERIFIED",
  "audioLanguages": ["Japanese", "Hindi"],
  "verificationSource": "name of the licensed or authoritative source",
  "lastVerifiedAt": "2026-12-01T00:00:00.000Z"
}
```

Store records in `anime_audio_availability`, using stable document IDs such as `mal-16498` or `anilist-12345`. This implementation does not populate or modify production Firestore records. Until an authorized source is selected and independently verified records are provided, the Hindi collection intentionally has no verified entries and remains `noindex`.

## Cache and ranking

`anime_collection_cache/{collection-id}` stores the last successful provider result, source, fetch timestamp, eligible count, and sitemap eligibility. Provider lists are refreshed after six hours. A failed refresh serves the prior non-empty successful result and does not replace it with an empty/error response. A successful empty Hindi verification lookup clears its prior verified list so withdrawn evidence is not resurfaced.

Current ranking rules:

- **Best Anime of All Time:** score, plus 1,000 supplied votes or 10,000 members/provider-popularity entries; score, votes, reach, older release year, then title.
- **Most Popular Anime:** provider popularity, member count, score, then title.
- **Manga/Manhwa adaptations:** exact provider source-material match; titles, scores, votes, and community reach are ranked from available metadata.
- **Highest Rated Anime:** supplied score and at least 1,000 supplied votes.
- **Action, Fantasy, and Movies:** provider genre/format match, then supplied score, votes, and reach.
- **Most Watched Anime:** members and provider popularity are a discovery proxy only; no actual view counts are claimed.
- **Hindi dubbed:** verified audio records only, then provider popularity.

The server renders the first page and SEO metadata. The collection shell uses the shared poster-card styles and detail URLs. Query-filtered/sorted/paginated variants are canonicalized to their collection base and marked `noindex`; a base collection is indexable and enters the sitemap only after at least 12 eligible items are cached.

## Operations

The audio provider is an adapter in `api/_lib/anime-collection-service.js`; replace or extend it only when a legitimate provider exposes explicit audio tracks and supports the required verification/source timestamps. Firestore access is Admin/server-side. Do not make audio records client-readable or treat missing evidence as a negative availability claim.
