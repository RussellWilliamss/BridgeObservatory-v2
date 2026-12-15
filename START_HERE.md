# SWFT technical review: Bridge Observatory

## Why we are sharing this

We are exploring a diagnostic workspace for the Exodus / SWFT integration.
It checks provider token mappings and quote responses and makes integration
regressions easier to discuss using reproducible evidence.

We would appreciate feedback on whether the selected APIs and validation rules
match the SWFT product and partner contract intended for this integration.
This is a prototype for review, not a production-ready integration or a claim
that the live API contract has been confirmed.

## Ten-minute review

Requirements: Node.js 22 or newer and npm. No API credentials, wallet keys,
funding or provider account are needed for the synthetic review.

1. Extract the ZIP and open a terminal in the project directory.
2. Run `npm ci --ignore-scripts` to install pinned dependencies.
3. Run `npm run review`. Expect tests to pass, a healthy demo to pass and the
   schema-drift demo to be detected as a failure. The overall command succeeds
   when all three expectations are met.
4. Read `review-output/REVIEW_RESULTS.md`.
5. Run `npm run platform` and open http://127.0.0.1:4173. Inspect provider health,
   route topology, quote fields, wallet compatibility and run history. Stop with
   Ctrl+C. On Windows PowerShell, use `npm.cmd` if `npm.ps1` is blocked.
6. Review [the contract matrix](docs/API_CONTRACT_REVIEW.md), then copy and fill
   in [the feedback form](docs/FEEDBACK.md). Return it in the existing integration
   group or as an issue if the project is later hosted in an agreed repository.

Installation requires npm registry access. After installation, demo and review
runs use synthetic fixtures and do not call provider APIs.

## What we most need SWFT to confirm

1. Which API product and host should Exodus use: the cross-chain v1 endpoints,
   the Bridgers DeFi endpoints, or a different partner contract?
2. What is the correct sourceFlag/authentication flow and success envelope?
3. Which fields define token identity, token decimals and route availability?
4. What are the exact units of quote output and fee fields? Which are optional?
5. Which rate limits, retry rules and fixtures should integration tests use?

Please use sanitized examples. Credentials, assigned secrets and private wallet
information should be exchanged through your agreed integration channel.

## Reading map

| File | Review purpose |
| --- | --- |
| docs/API_CONTRACT_REVIEW.md | Endpoints, assumptions, unknowns and code locations |
| docs/FEEDBACK.md | Structured response template |
| docs/REVIEW_CHECKLIST.md | Reproducible reviewer steps and expected results |
| docs/architecture.md | Module behavior, API, storage and limitations |
| THIRD_PARTY.md | Exodus dependency provenance and licenses |
| docs/SHARING_MESSAGE.md | Suggested message to accompany the ZIP |
| MANIFEST.json | SHA-256 hashes of packaged files; present inside the ZIP |

The Bitcoin public-key fixture is taken from the public upstream converter usage
example. It is unrelated to SWFT quote execution and can be evaluated separately.
The SWFT and Bridgers adapters are candidate contracts, not interchangeable APIs.
