# Animoro AI Integration Audit

## Executive Summary

Animoro currently uses **Groq** for server-side AI generation and SEO assistance. The integration uses Groq's OpenAI-compatible Chat Completions API through direct HTTPS requests; it is not an SDK-based Gemini or OpenAI integration.

The repository also contains `@google/genai` in the package manifest and a `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API` metadata value, but there is no source-level usage of `@google/genai`, Gemini generation calls, or Gemini API credentials. These appear to be unused or stale integration metadata, not an active provider.

The existing AI can be reused for a news workflow, because Animoro already has:

- Backend Groq API handling.
- Structured JSON response parsing and normalization.
- Anime-news draft generation prompts.
- News discovery and AniList enrichment.
- Editorial review, rejection, regeneration, and approval-to-publish controls.
- Firestore collections for news drafts, discovered stories, source configuration, logs, and settings.
- Existing SEO metadata generation and rate limiting.

It does not yet provide complete AI-driven classification, source verification, or autonomous publishing.

## Existing AI Provider

| Item | Finding |
|---|---|
| Active provider | Groq |
| API family | OpenAI-compatible `/openai/v1/chat/completions` |
| Base URL | `https://api.groq.com/openai/v1` |
| Model selection | Runtime model ID from `GROQ_MODEL`, validated against the Groq model catalog |
| SDK usage | No provider SDK in active AI source; direct `fetch` calls |
| Gemini | `@google/genai` is declared but no source imports or Gemini API calls were found |
| OpenAI SDK | No OpenAI SDK integration found |
| Claude/Anthropic | No references found |
| Other AI | No additional active AI provider found |

## AI SDK and Package Inventory

- `@google/genai` is declared in `package.json` and `package-lock.json`, but no application source imports it.
- `firebase` and `firebase-admin` are used for data and authentication, not as AI provider SDKs.
- Groq is accessed with the native Node.js `fetch` implementation through the existing Vercel server routes.
- `metadata.json` contains `MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`, but it is not connected to active provider configuration or code.

## Existing Integration Files

### SEO AI

- `api/_lib/seo-copilot.js`
  - Groq model catalog verification.
  - Chat Completions request handling.
  - Structured analysis JSON parsing.
  - Search Intent, content gap, heading, FAQ, internal-link, and content-quality analysis.
  - Optional Google Search Console integration.
  - Six-hour SEO cache.
  - Per-administrator rate limiting.
  - Firestore history and recommendation decisions.
- `api/analytics.js`
  - Dispatches `service=seo-copilot` requests to the SEO handler.
- `js/seo-copilot-client.js`
  - Authenticated browser client.
  - Sends article data and recommendation actions to the backend.
- `js/article-editor-seo-copilot.js`
  - Editor integration for analysis, section generation, and paragraph regeneration.
- `js/admin-seo-copilot.js`
  - Admin dashboard, recommendation decisions, usage, history, and performance.
- `admin.html` and `admin-post-editor.html`
  - Existing SEO Copilot UI.
- `api/_lib/seo-copilot.test.js`
  - Handler, authorization, cache, and structured response tests.
- `SEO-COPILOT-SETUP.md`
  - Configuration and rollback documentation.

### News AI

- `api/_lib/news-automation.js`
  - Runs RSS and Jikan discovery.
  - Enriches stories with AniList.
  - Deduplicates URL/title/fingerprint matches.
  - Applies source verification policy.
  - Generates original news drafts with Groq.
  - Writes pending-review drafts to Firestore.
- `api/_lib/news-discovery.js`
  - RSS XML parsing.
  - Canonical URL handling.
  - URL/title/fingerprint deduplication.
  - Jikan and AniList retrieval.
- `api/_lib/news-automation-handler.js`
  - Authenticated administrator and Vercel Cron endpoint.
  - Source management.
  - Draft editing, regeneration, rejection, approval, and publication.
- `api/_lib/news-approval.js`
  - Pending/draft approval checks.
  - Editing sanitization.
  - Published post construction and slug lookup.
- `api/_lib/news-automation-lock.js`
  - Prevents overlapping automation runs.
- `js/admin-news-automation.js`
  - Administrator queue, preview, edit, regenerate, reject, and publish controls.
- `api/_lib/news-automation*.test.js`
  - Discovery, draft, handler, and lock tests.

## Existing API Endpoints

| Endpoint | Purpose |
|---|---|
| `/api/analytics?service=seo-copilot` | SEO Copilot analysis, dashboard, recommendation decisions, section generation, cache, and performance |
| `/api/analytics?service=news-automation` | News automation status, discovery run, source configuration, draft review, and publishing |
| `/api/news-automation` | News automation alias rewritten to the analytics dispatch handler |
| `/api/seo-copilot` | Vercel rewrite to SEO Copilot analytics service |
| `/api/analytics` | Cron entry, including the `news-automation` Cron dispatch |

SEO Copilot actions include `analyze`, `generate-section`, `regenerate-paragraph`, `decision`, and `link-draft`.

News automation actions include `run`, `source-upsert`, `source-remove`, `edit`, `save-draft`, `reject`, `regenerate`, and `approve-publish`.

## Required AI Environment Variable Names

These are server-only variable names; no values are included in this audit.

### Core Groq integration

- `GROQ_API_KEY`
- `GROQ_MODEL`

### Optional SEO usage reporting

- `GROQ_INPUT_COST_PER_MILLION`
- `GROQ_OUTPUT_COST_PER_MILLION`

### Optional SEO Copilot controls

- `SEO_COPILOT_RATE_LIMIT`

### Optional Google Search Console SEO integration

- `GSC_SERVICE_ACCOUNT_JSON`
- `GSC_SITE_URL`

### Shared automation infrastructure

- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `CRON_SECRET`

The Groq variables must not use `VITE_` prefixes. Search Console credentials must remain server-only.

## Existing SEO AI Functionality

The SEO Copilot is backend-only and admin-authenticated.

It provides:

- Article summary and primary topic.
- Search intent classification.
- Content-gap analysis.
- Heading and FAQ recommendations.
- Internal-link opportunities.
- Grammar, readability, naturalness, repetitive-language, and factual-consistency assessments.
- Keyword recommendations with category, reason, placement, benefit, confidence, and optional draft text.
- Optional Search Console metrics.
- Article view performance.
- Six-hour cache behavior.
- Usage and estimated-cost tracking.
- Human accept/reject decisions.
- Generated section and paragraph drafts that require human insertion.

It explicitly does not publish or rewrite article content automatically.

## AI Execution Architecture

The provider runs on the backend, through Vercel serverless/API handlers.

The frontend:

- Uses Firebase Authentication to obtain an administrator ID token.
- Calls `/api/analytics?service=seo-copilot` or `/api/news-automation`.
- Sends article or draft data.
- Renders returned structured results.
- Initiates human review or editing actions.

The backend:

- Verifies the Firebase administrator identity.
- Uses `FIREBASE_SERVICE_ACCOUNT_JSON`.
- Loads or stores Firestore records.
- Calls Groq only from server-side code.
- Never returns Groq credentials to the browser.

## Structured JSON Support

Structured JSON is already implemented.

Groq requests set:

- `response_format: { type: "json_object" }`
- A low-temperature generation setting.
- A JSON-only system prompt.
- A bounded response-size limit.
- A JSON parse step.
- Application-specific normalization and validation.

Existing normalized schemas include:

- SEO analysis objects.
- SEO recommendation arrays.
- Generated article section objects.
- Generated news draft objects.

The news draft schema requires:

- `title`
- `excerpt`
- `content`
- `seoTitle`
- `metaDescription`
- `focusKeywords`
- `relatedKeywords`
- `imageAltText`
- `newsArticleSchema`

This is suitable for reuse, but a new automated-news schema should be stricter and include explicit machine-readable validation and confidence fields.

## Anime News Processing

The existing integration can process anime news now.

Current capabilities:

- RSS sources from the `news_sources` Firestore collection.
- Jikan news discovery.
- AniList title/media enrichment.
- Anime title, summary, URL, publisher, publication time, and AniList metadata supplied to Groq.
- Prompt rules for original anime-news articles.
- Explicit hallucination safeguards: use only supplied facts, avoid invented dates and quotations, distinguish confirmed information from speculation, and preserve source attribution.
- Generated drafts remain `pending_review`.

Current news source automation has no full AI classification stage. Verification is based on configured source reliability and optional corroboration rather than model-generated classification.

## Reusability Assessment

| Capability | Existing support | Assessment |
|---|---|---|
| Anime news classification | Not implemented as an AI stage | Reuse Groq with a new JSON classification prompt |
| News summarization | Partial; RSS/Jikan summaries and generated excerpts are used | Reuse with a dedicated summary schema |
| Source verification assistance | Partial; policy is deterministic, not AI-based | Reuse Groq for evidence extraction and risk signals, keep final policy deterministic |
| Duplicate detection | Implemented deterministically by canonical URL, normalized title, and hash | Reuse; optionally add semantic similarity after exact matching |
| SEO metadata generation | Implemented for news drafts and editor SEO Copilot | Reuse directly |
| Automatic publishing decisions | Not implemented; approval is mandatory | Do not enable without a separate policy and confidence gate |
| Structured JSON | Implemented and normalized | Reuse |
| Human editorial workflow | Implemented | Reuse |
| AI source attribution | Draft prompts preserve source URLs and verification metadata | Reuse and strengthen with per-claim citation fields |

### Anime news classification

Reusable because the Groq wrapper already supports JSON mode and server-side normalization. A classification response would need fields such as:

- News category.
- Affected anime or franchise.
- Event type.
- Confidence.
- Whether the item is announcement, rumor, correction, release update, or background feature.
- Whether the item is relevant to Animoro.

### News summarization

Reusable now for title, excerpt, and article drafting. Additional summarization should be separated from article generation so source text and claims can be audited independently.

### Source verification assistance

Reusable for analysis only. The model can compare supplied claims across source summaries and identify missing evidence, but it should not become the sole authority. Existing official/trusted/established source classification and corroboration policy should remain deterministic and configurable.

### Duplicate detection

The existing URL, title, date, publisher, and AniList fingerprint logic is suitable as the primary duplicate detector. AI-assisted semantic duplicate matching can supplement it for translated titles or materially different headlines, but exact matches should be resolved first.

### SEO metadata generation

The existing news draft normalizer already generates:

- SEO title.
- Meta description.
- Focus and related keywords.
- Image alt text.
- NewsArticle JSON-LD.

These fields can be reused for each news draft, with the publishing workflow preserving human editing.

### Automatic publishing decisions

The existing integration deliberately creates `pending_review` or `draft` records and requires an administrator for approval. Automatic publishing should remain disabled by default. An implementation would need new policy thresholds, source corroboration, duplicate clearance, content-quality checks, editorial windows, audit history, rollback, and a kill switch.

## Missing Functionality

1. No AI classification stage for relevance, news type, or affected anime.
2. No AI source-corroboration or claim extraction stage.
3. No evidence citations attached to generated claims.
4. No automated source-fetch verification beyond RSS summaries/Jikan metadata.
5. No AI duplicate/similarity stage; duplicate detection is deterministic only.
6. No confidence-based editorial routing.
7. No automatic publishing policy or approval gate policy beyond current human approval.
8. No separate task-level schema for source verification and classification.
9. No provider fallback or health budget for Groq outages.
10. No explicit prompt/version field for AI audit reproducibility.
11. No automatic freshness/recency cutoff in the AI classifier.
12. No separate news cost and quota controls beyond the existing SEO Copilot rate limit.
13. No automatic content quality or factual-risk gate tied to publication.

## Estimated Additional Configuration

No new AI provider or API key is required if the existing Groq integration is reused.

### Likely no configuration change

- `GROQ_API_KEY`
- `GROQ_MODEL`

These variables already support news draft generation.

### Optional existing configuration

- `GROQ_INPUT_COST_PER_MILLION`
- `GROQ_OUTPUT_COST_PER_MILLION`
- `SEO_COPILOT_RATE_LIMIT`
- `GSC_SERVICE_ACCOUNT_JSON`
- `GSC_SITE_URL`

### Configuration that may be added for news operations

No new key is expected, but the implementation may need:

- A news-specific task model or model override.
- A news AI rate limit.
- Classification confidence thresholds.
- Verification confidence thresholds.
- Automatic-publishing threshold and kill switch.
- Source recency settings.
- Semantic duplicate thresholds.
- Prompt/model version metadata.

These should be Firestore settings or server-only configuration rather than browser variables if policy data is security-sensitive.

## Recommended Architecture for Animoro AI News Automation

### 1. Discovery

Keep RSS, Jikan, and AniList discovery as data retrieval sources. Preserve canonical URLs and source metadata.

### 2. Deterministic pre-filter

Before AI usage:

- Canonicalize URLs.
- Remove exact duplicates.
- Normalize titles.
- Remove stale items.
- Filter irrelevant or unsupported source types.

### 3. AI classification

Call Groq once per candidate story with a strict JSON schema for:

- Relevant.
- Event category.
- Affected title(s).
- News category.
- Confidence.
- Summary.
- Likely factual claims.
- Required corroboration.

Treat the result as advisory, not an editorial decision.

### 4. Source verification

Keep source reliability and corroboration rules in server code and Firestore settings.

Use AI to assist with:

- Claim extraction.
- Source/claim matching.
- Missing-confirmation detection.
- Attribution completeness.
- Contradiction or uncertainty detection.

Do not allow AI to fabricate corroboration or assign source trust.

### 5. Duplicate detection

Run deterministic URL/title/fingerprint checks first. Add optional embedding or semantic similarity only after exact checks, if the implementation later requires it.

### 6. Draft generation

Reuse `callGroq` and `normalizeNewsDraft` for:

- Original article HTML.
- Excerpt.
- SEO title and description.
- Focus and related keywords.
- Image alt text.
- NewsArticle JSON-LD.

Require source URLs and preserve verification metadata on every draft.

### 7. Human review

Preserve the existing pending-review workflow:

- Preview.
- Edit.
- Save draft.
- Regenerate.
- Reject.
- Approve and publish.

Publishing should remain in a Firestore transaction and require an authenticated administrator.

### 8. Optional automatic publishing

Enable only after separate policy approval. A future gate should require, at minimum:

- Trusted or corroborated source status.
- Passed duplicate check.
- Relevance and confidence threshold.
- Successful source/claim validation.
- Required SEO fields.
- No unresolved contradictions.
- Complete editorial audit log.
- A global kill switch.

The existing integration should not be changed from human approval to autonomous publication without implementation and policy review.

## Final Recommendation

Reuse the existing Groq server integration and the existing news automation pipeline. It is already backend-only, uses structured JSON, has an editorial review system, and can generate anime-news drafts with SEO metadata.

The next implementation step should add:

1. A strict AI classification schema.
2. Claim and source-corroboration assistance.
3. Semantic duplicate checks as an optional enhancement.
4. Per-task prompts and model configuration.
5. AI audit fields and prompt/model versioning.
6. Confidence-based editorial routing.
7. A publication policy gate.

The existing SEO Copilot should remain separate from the news pipeline's classification and verification prompts. Shared infrastructure can be reused, but task-specific prompts and normalized schemas should remain isolated.
