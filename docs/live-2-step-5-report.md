# Animoro Live 2.0 — Step 5 Official-Source Management & Discovery Integration Report

Date: 2026-12-22

## 1. Scope and result

Step 5 assessed the existing official-source/discovery architecture and added an isolated server-side official-source trust-policy boundary and focused tests.

The mutable `live_official_sources` Firestore integration, discovery-runner connection, and admin source-management UI were not activated. The repository currently lacks the DNS-resolution/IP-pinning and redirect-pinning controls required to safely fetch mutable source configuration; activating it would create an SSRF path. Step 5 therefore stopped the affected integration under the supplied stop conditions rather than weakening security.

No production Firestore write, migration, deployment, push, merge, commit, or branch switch was performed.

## 2. Existing source configuration findings

- Existing discovery sources are hard-coded in `LIVE_DISCOVERY_SOURCES` in `api/_lib/live-discovery.js`.
- The existing runner fetches and parses website, RSS, and API sources, normalizes records, deduplicates them, stores source state/status, and currently has an automatic publication path for verified official records.
- Source validation checks HTTPS and host allowlists for in-code sources, and `fetchWithRetry` provides timeout/retry, response `content-length` limits, and a response-size check.
- `live_official_sources` foundation support exists in the Live 2.0 repository/Firebase adapter and is admin-only in Firestore rules.
- No active runtime loads `live_official_sources` as discovery configuration.
- No server-side official-source management API or active official-source admin UI is connected to that collection.
- Discovery status is exposed only through an authenticated admin status API.

## 3. Trust and verification policy

A new isolated policy module, `api/_lib/live-official-source-policy.js`, requires:

- source ID and name;
- explicit `pending`, `verified`, `disabled`, or `rejected` lifecycle;
- explicit enabled state;
- server-controlled verification fields;
- official website and source URLs;
- allowed hostnames;
- HTTPS by default (HTTP is available only as an explicit policy option);
- credential-free URLs;
- rejection of localhost, local/internal hostnames, and private/link-local/reserved IP literals;
- exact or legitimate subdomain membership in the allowlist, preventing lookalike host names.

The policy also includes DNS resolution checks that reject private resolved addresses. This is a policy/checking boundary only. It is not used by the active discovery runner and must not be interpreted as end-to-end SSRF protection.

The browser Live 2.0 official-source schema now validates lifecycle and enabled fields when present and rejects credential/private URL forms where syntactically identifiable.

## 4. Discovery integration architecture

No mutable-source discovery integration was added because the active fetch implementation relies on native `fetch` URL/hostname and redirect behavior and does not pin DNS answers or final redirect connections to approved public IP addresses. DNS answers could change or an approved hostname could resolve/rebind to a private address. Hostname checks alone are therefore insufficient for SSRF safety.

Existing in-code sources remain unchanged and continue to be the only active discovery configuration. Existing discovery behavior was not modified.

A separate conflict remains: existing discovery tests describe and the runner implements an automatic publication path for verified records, while this Step 5 request requires discovered records to remain pending until a trusted publication/approval process approves them. This is not solely an official-source data-source issue; changing it would alter existing Live publication behavior and tests. It should be resolved as part of a separately approved publication-state design.

## 5. Admin source-management implementation

No admin source-management UI or API was added. This is intentional:

- no secure server-side source-management API boundary is currently present;
- no explicit server-side verification transition is implemented;
- client-supplied verification fields must not become authoritative;
- adding Firestore/direct-client management without a dedicated server authorization and verification boundary could expose or permit unsafe changes.

The existing Live admin and official-source Firestore rule boundary were preserved.

## 6. Security and SSRF protection

Step 5 did not weaken authentication or Firestore rules.

Implemented isolated policy checks cover URL syntax, HTTPS policy, private literals, allowed-host matching, DNS answers, and source lifecycle/eligibility. The stop condition applies to mutable-source fetch integration because:

- native redirect following is not redirect-IP-pinned;
- DNS answers are not pinned to the fetch connection;
- DNS rebinding and TOCTOU cannot be ruled out;
- private or local addresses might be reached through resolver behavior or redirects;
- response size/timeout controls exist in discovery, but they do not establish safe network-address resolution.

No credentials or secrets were added.

## 7. Deduplication and failure handling

Existing discovery deduplication and per-source failure isolation were not changed. The existing runner deduplicates canonical URLs and normalized event details and uses `Promise.allSettled`-style source isolation. Existing source state and status error reporting remain unchanged.

No mutable Firestore source was eligible for discovery in this step.

## 8. Exact files changed

Step 5 changes:

- `api/_lib/live-official-source-policy.js`
  - isolated lifecycle, URL/host, private-address, DNS-resolution, and eligibility policy.
- `api/_lib/live-official-source-policy.test.js`
  - focused policy tests.
- `js/live2/schema.js`
  - lifecycle/enabled/verification/private-URL schema checks.
- `docs/live-2-step-5-report.md`
  - this report.

No discovery, Live page, homepage, News automation, or admin HTML/CSS files were changed in Step 5.

## 9. Tests before and after

Step 4 supplied baseline:

- 513 tests;
- 512 passed;
- 1 unrelated homepage SEO test failed.
- Build passed.

Step 5 official-source policy tests: 9 tests passed.

Focused Live 2.0 official-source/repository/adapter tests: 28 passed.

Live discovery/discovery-handler/status tests: 26 passed.

Full suite after Step 5:

- 522 tests;
- 521 passed;
- 1 failed.

The only failure is the existing unrelated `js/anime-page-seo.test.js:97` homepage SEO/ranking assertion expecting `periodLabels[activePeriod]`. It was not changed.

Firestore emulator rules:

- publication workflow emulator tests passed;
- Live Firestore rules emulator tests passed;
- Firebase Storage rules emulator tests passed;
- emulator scripts exited successfully.

## 10. Build result

`npm run build` passed successfully. Vite completed 176-module transformation and emitted existing chunk-size warnings only.

## 11. Remaining limitations

- Mutable `live_official_sources` records are not discovery configuration.
- No official-source management API/UI is active.
- End-to-end fetch SSRF protection is not established.
- Redirect and DNS pinning must be designed and verified before mutable sources are fetched.
- Existing discovery's automatic publishing conflicts with pending-review requirements and is unchanged pending separate approval.
- Public/private source configuration boundaries are not extended beyond the existing private admin collection boundary.
- No emulator/project-credential operational verification of a Firestore source-to-discovery flow was performed because that flow was not safely implementable.

## 12. Required credentials or manual approvals

- A separately approved SSRF-safe HTTP client/fetch design and implementation.
- Firebase project/emulator credentials for future official-source records and management API tests.
- Explicit admin verification workflow and authority policy.
- Manual approval of the pending-review/publication-state design.
- Vercel `CRON_SECRET` configuration and live Cron verification remain operational requirements, not added in Step 5.

No credentials or secrets were used or exposed.

## 13. Step 6 safety

Step 6 should not begin as a continuation of this source/discovery integration. The source-fetch security and publication-state stops are unresolved.

Step 6 may begin only for unrelated approved work, or after a separate approved decision establishes:

- SSRF-safe DNS/redirect/IP-pinned fetching;
- server-side source management authorization and verification;
- mutable-source lifecycle and public/private boundaries;
- discovered-record pending-review/publication behavior.
