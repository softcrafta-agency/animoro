# Animoro Live 2.0 — Step 5.2 SSRF-Safe Official-Source Fetching

## Objective

Provide a dedicated server-side fetch boundary for approved official sources.

## Implementation

- New `api/_lib/live-safe-fetch.js` using maintained `undici`.
- HTTPS-only URLs.
- Exact or subdomain allowlist validation.
- DNS resolution and public-address checks.
- Custom pinned lookup for connection destination selection.
- Manual redirect handling with independent URL/host checks.
- Redirect limit.
- Headers/body timeout.
- Streaming response-size limit.
- Content-type allowlist.
- Safe generic errors.

## Tests

New tests cover public HTTPS, malformed/non-HTTPS URLs, localhost/private literals, private IPv4/IPv6 DNS answers, DNS failure, unapproved redirects, redirect limits, oversized responses, and invalid content types.

## Limitation

Mutable source fetching remains disabled until deployed-runtime validation confirms custom lookup/pinned connection behavior, TLS SNI/hostname verification, platform DNS behavior, and redirects. No claim of production readiness is made.
