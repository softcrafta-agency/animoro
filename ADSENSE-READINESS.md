# Animoro AdSense readiness review

## Scope and evidence

This is a source-code and repository review, not a Google policy decision or a live deployment certification. It does not claim that Google has indexed any URL, that Search Console ownership has been verified, or that any performance score or Core Web Vitals result has been measured. Production behavior, current published article quality, and Google account properties require live verification.

## Requirement status

| Requirement | Status | Evidence / qualification |
|---|---|---|
| About Us | Pass | Existing branded page at `/about.html`; no invented company credentials. |
| Contact Us | Pass | Existing validated Firestore contact flow at `/contact.html`; works only when the site's Firebase project is configured. |
| Privacy Policy | Pass | Existing `/privacy.html` explains consent-based first-party analytics, data categories, retention, and preference controls. Review against actual deployed services and applicable law before launch. |
| Terms and Conditions | Pass | Existing terms page at `/terms` (redirect/rewritten to `/terms.html`). |
| Editorial Policy | Pass | Added `/editorial-policy.html` with sourcing, rumours, attribution, author/date, correction, and tool-use guidance. |
| Copyright Policy | Pass | Added `/copyright.html` with notice/counter-notice information. Obtain legal review for jurisdiction and designated-agent requirements. |
| Author Profiles | Partial | Individual profile rendering and Person structured data exist for configured authors. No author identities, credentials, or profile records were invented; inspect and complete real profiles in the admin system. |
| Original Content | Needs review | Article publishing/admin tools and editorial guidance exist. A human content-by-content review is required; articles were not rewritten or deleted. |
| Mobile Friendly | Partial | Responsive shell and mobile navigation exist. No device/browser QA was performed as part of this source review. |
| Website Speed | Needs measurement | Vite production build is the measurable check; no Lighthouse, PageSpeed, or field Core Web Vitals data is claimed. |
| GA4 | Not configured / not verified | No GA4 measurement ID or GA4 tag was found in the repository. Existing first-party analytics is opt-in and must not be mistaken for GA4. |
| Search Console | Manual verification required | `public/robots.txt` references the sitemap and the app provides `/sitemap.xml`. Ownership, indexing, canonical selection, and coverage require access to the owner's Search Console property. |

## Implemented in this review

- Added editorial and copyright/DMCA policy pages with page-specific title, description, canonical, Open Graph and Twitter metadata.
- Added the policy pages to the shared footer and sitemap source.
- Added truthful news-sourcing and correction guidance and a copyright contact route without inventing a postal address, phone number, designated agent, YouTube channel, author, or credentials.
- Added a non-blocking editorial review reminder to the existing article editor; it does not claim to automatically detect copied or AI-generated content.
- Kept existing article records, public URLs, authentication, admin features, Firebase integrations, and analytics consent behavior intact.

## Before applying

1. Deploy these source changes and confirm the policies, footer links, canonical host, `/robots.txt`, and `/sitemap.xml` on the production domain.
2. Review every live article for originality, thin content, sources, rumour labels, working links, image rights/alt text, author attribution, publication/update dates, and accuracy. Correct records manually in the existing editor after fact-checking.
3. Complete profiles only with real author-approved biographies and images, then check individual `/author/{slug}` pages and article bylines.
4. Confirm the contact form submits successfully against production Firebase and that an authorized editor can see and process inquiries.
5. Have qualified counsel review the privacy, terms, and copyright notices, including whether a DMCA agent designation/registration is applicable.
6. If enabling GA4, use the owner's actual property ID, configure consent in accordance with applicable requirements, and verify that no duplicate tag is introduced. No tracking identifier is supplied in source.
7. Verify the property in Google Search Console, submit `https://www.animoro.in/sitemap.xml`, and review Page Indexing, URL Inspection, canonical selection, and manual actions. Do not expose verification tokens in client code.
8. Test representative articles, author pages, contact submission, sign-in/account flows, admin editing, and navigation at mobile and desktop sizes after deployment.
9. Measure mobile/desktop Lighthouse or PageSpeed and field LCP, INP, and CLS; fix measured issues rather than relying on an unverified score.
10. Add an official YouTube link or video schema only after Animoro has an actual official channel or eligible original video.

## Recommendation

**Not ready to apply based on repository evidence alone.** The site has useful publishing and trust infrastructure, but article-by-article quality, real author completeness, production deployment, contact delivery, mobile/performance measurements, GA4 choice, and Search Console indexing must be verified by the owner. AdSense approval is solely Google's decision and cannot be guaranteed.
