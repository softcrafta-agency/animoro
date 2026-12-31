# Animoro Rights and Compliance Register

Status values: `UNVERIFIED`, `APPROVED`, `PROHIBITED`, or `NOT_APPLICABLE`.

| Provider | Data or asset type | Existing usage | Commercial-use permission status | Attribution requirements | Source of permission | Verification date | Restrictions | Required next action |
|---|---|---|---|---|---|---|---|---|
| MangaDex | Manga/manhwa catalogue metadata and cover assets | Manhwa discovery, search, detail routes, recommendations | UNVERIFIED | Site attribution is present in the Manhwa UI; record-specific evidence is not established | None verified in repository | 2026-12-31 | Commercial use and advertising coexistence require provider approval evidence; no approval is inferred from API access | Obtain documented commercial-use permission and scope it by feature before approval |
| AniList | Anime/manga catalogue metadata | Anime catalogue, detail and Manhwa metadata | UNVERIFIED | Existing UI links provider; separate licence terms are not recorded | No recorded permission evidence | 2026-12-31 | API terms, data reuse and artwork reuse must be reviewed separately | Record provider terms, attribution requirements and permitted commercial use |
| MyAnimeList / Jikan | Anime catalogue metadata | Jikan provider fallback and identity enrichment | UNVERIFIED | Existing UI should retain source attribution | No recorded permission evidence | 2026-12-31 | API terms and artwork access are separate from catalogue data rights | Record permission evidence and clarify database/API vs artwork rights |
| Tenrai | Anime catalogue and detail metadata | Primary anime catalogue/detail provider | UNVERIFIED | Existing anime UI lists Tenrai source and links documentation | No rights evidence beyond API access | 2026-12-31 | Commercial use and redistribution scope require provider terms or written approval | Obtain/provider-document commercial rights and redistribution limits |
| Third-party anime metadata | Text descriptions, ratings, categories and identifiers | Normalized anime records | UNVERIFIED | Source provider should remain explicit | Varies by provider and manual record | 2026-12-31 | Manual values must not be assumed to be licensed | Reconcile source metadata per record |
| Anime artwork/CDN images | Posters, covers and external CDN assets | Anime detail/list pages and manual records | UNVERIFIED | Attribution varies by copyright holder and source | No record-wide evidence is available | 2026-12-31 | Existing assets must remain intact but are flagged for review | Add source URL, holder, licence, evidence and commercial status to image records |
| Cloudflare R2 / Animoro uploads | Article covers, embedded article images and promotional assets | Admin article/editor uploads | UNVERIFIED | Attribution text is only stored if documented | No automatic evidence | 2026-12-31 | All future uploads default to flagged-for-review | Require rights metadata in the admin workflow before commercial publication |

## MangaDex compliance gate

Commercial permission is not verified. Existing MangaDex-powered Manhwa discovery, search, detail, cover and recommendation features remain active, but must not be represented as commercially approved. Advertisement inventory may coexist with MangaDex UI surfaces today only as an existing technical configuration; this register does not grant commercial permission.

## Advertising and consent

- The analytics consent mechanism is separate from advertising consent.
- Existing AdSense scripts and `ads.txt` remain unchanged.
- The repository does not include a Google-certified CMP or proof of TCF/ePrivacy implementation.
- EEA, UK and Switzerland deployments require a Google-certified CMP and configured regional consent requirements before relying on personalized advertising.
- No activation or certification claim should be made until applicable CMP evidence and regional configuration are verified.

## Asset-rights tracking

New `imageAssets` records include:

- `sourceUrl`
- `rightsHolder`
- `licenseType`
- `permissionEvidence`
- `commercialUseStatus`
- `attributionText`
- `rightsReviewStatus`

New uploads default to `UNVERIFIED` and `FLAGGED_FOR_REVIEW`. Existing assets are not replaced or deleted and should be reviewed record by record.

## Exact evidence inventory

The repository contains:

- Existing provider UI attribution links in the Manhwa and Anime pages.
- Existing provider API implementation and proxy code.
- Existing AdSense script tags and `ads.txt`.
- Existing `imageAssets` schema fields and upload defaults.
- Provider permission request drafts under `docs/provider-permission/`.

The repository does not contain:

- Signed provider approvals or commercial licences.
- A provider terms snapshot establishing commercial permission.
- A live export of `imageAssets` with per-record `commercialUseStatus`.
- Google-certified CMP certification evidence.
- EEA/UK/Switzerland consent configuration evidence.

## Outstanding external requirements

1. Obtain written or published provider evidence for MangaDex, AniList, Jikan/MAL and Tenrai.
2. Obtain image-source and licence evidence for existing external CDN/poster/cover assets.
3. Configure a real contact-record retention period before automated deletion.
4. Use a Google-certified CMP with applicable regional consent settings before claiming personalized-ad compliance.
