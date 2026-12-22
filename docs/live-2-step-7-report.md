# Animoro Live 2.0 — Step 7 Discovery, Review and Publication

## Objective

Integrate verified mutable sources and prevent newly discovered mutable-source records from becoming public without approval.

## Implementation

- Discovery loads eligible verified/enabled records from private `live_official_sources`.
- In-code trusted sources remain active.
- Mutable-source fetches use `live-safe-fetch`.
- Mutable records are normalized through the existing discovery logic and stored in private `live_discovery_pending`.
- Pending records remain non-public and support approve/reject/publish operations.
- Publish uses the existing `executeLivePublicationOperation` pipeline after canonical approval.
- Existing Live publication, public projections and public API contracts are reused.
- Discovery review UI is integrated in the existing Live admin tab.

## Security

Only lifecycle verified, enabled, and server verification fields are considered. New mutable records cannot become public through discovery. Public and pending collections have separate boundaries.

## Remaining limitations

- Deployed safe-fetch/platform verification is required.
- Source ownership cannot be proven by DNS and URL checks alone; server verification/approved authority remains an operational requirement.
- Existing in-code sources retain their established behavior and are not migrated wholesale to the pending mechanism.
- Pending/edit support is implemented as review/publish boundaries; granular normalized-field editing can be extended.
