# SWFT review evidence

Evidence ID: 1edb4774-e708-422a-99ed-37a10bfe3456
Generated: 2026-12-13T12:47:00.500Z
Node: v24.16.0 (win32)
Mode: synthetic-only; no provider requests.

| Check | Expected | Observed |
| --- | --- | --- |
| Automated tests | Pass | Pass |
| Healthy scenario | Pass | Pass |
| Schema-drift scenario | Fail validation | Fail validation |
| Removed-field alert | Detected | Detected |

The review workflow passed because both normal and intentionally failing behavior matched expectations.

This result does not verify live SWFT or Bridgers compatibility. Review docs/API_CONTRACT_REVIEW.md and return docs/FEEDBACK.md.

Dependency lock SHA-256: b3ce7e0c8205ed5adc0b986d141861300c04366c05c120ac65c2ab51af737a3a
