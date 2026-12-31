# Animoro Advertising Consent and Privacy Review

Date: 2026-12-31
Status: REVIEW COMPLETED — EXTERNAL CMP VERIFICATION REQUIRED

## Findings

- Existing AdSense script tags remain present across public and admin templates.
- `ads.txt` contains the existing Google publisher record.
- Analytics consent uses `animoro_analytics_consent_v1`.
- Advertising consent is represented by a separate module/key:
  `animoro_advertising_consent_v1`.
- The existing analytics choice is not interpreted as advertising consent.
- No Google-certified CMP or TCF/ePrivacy implementation is included in repository evidence.
- No AdSense personalization mode or regional consent signal is changed.

## Implemented safe architecture

- `js/advertising-consent.js` provides independent states:
  `accepted`, `denied` and `not_configured`.
- Analytics consent remains unchanged.
- Privacy copy distinguishes visitor analytics consent from advertising consent.
- Existing AdSense loading and `ads.txt` are preserved without activation claims.

## Required external implementation

Before personalized advertising in EEA, UK or Switzerland:

1. Select and contract with a Google-certified CMP.
2. Configure TCF/consent mode integrations required by the CMP and Google.
3. Configure region-specific consent and non-personalized fallback behavior.
4. Verify vendor, purpose and special-feature disclosures.
5. Verify AdSense account, CMP and publisher configuration.
6. Record certification and configuration evidence.

No current configuration constitutes CMP certification or TCF compliance.
