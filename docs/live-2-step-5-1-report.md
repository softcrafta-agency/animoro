# Animoro Live 2.0 — Step 5.1 Security Architecture and Design

## Objective

Define a controlled official-source and discovered-content approval architecture using the existing Live runtime.

## Architecture

Admin authentication → server source-management API → policy/DNS/safe-fetch verification → private `live_official_sources` → secure discovery fetcher → normalization/deduplication → pending review → admin approval/publication → existing publication pipeline → public projections → Live page.

## Lifecycle

- `pending`: created or reset, cannot discover.
- `verified`: server-verified and eligible only when enabled.
- `disabled`: explicitly excluded from discovery.
- `rejected`: excluded from discovery.

New sources are pending and disabled. Verification is server-side and cannot be assigned by the client. Enablement requires verified lifecycle.

## Security

- Firebase ID token and server admin-role checks.
- Admin-only Firestore source collection.
- No public source projection.
- HTTPS default.
- URL credentials and unsafe hosts rejected.
- Host allowlist exact/subdomain matching.
- DNS resolved-address checks.
- Safe fetch with pinned resolver decisions and manual redirects.
- Response timeout and size/content-type limits.
- Administrative audit entries.

## Remaining limitation

The safe-fetch module pins addresses returned to the HTTP client through a custom lookup. Production-platform support for TLS SNI, custom DNS, redirect behavior and the deployed Node runtime must be verified before enabling mutable-source fetching.
