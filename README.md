# Bridge Observatory

A Node.js platform for SWFT and Bridgers integration diagnostics, persistent run
history, response regression alerts and a local monitoring dashboard.
All source code, comments, CLI messages and documentation are in English.

## SWFT technical review

This prototype is prepared for feedback from the SWFT technical team on an Exodus
integration. Start with [START_HERE.md](START_HERE.md) for a ten-minute review,
[the API contract matrix](docs/API_CONTRACT_REVIEW.md) for implementation
assumptions, and [the feedback form](docs/FEEDBACK.md) to return findings.

```sh
npm ci --ignore-scripts
npm run review
npm run platform
```

The review command runs tests and isolated healthy/schema-drift demos, then
generates `review-output/REVIEW_RESULTS.md` and `review-output/review-summary.json`.
It does not contact SWFT. Shared evidence is synthetic, not a live API result.

Run `npm run package:review` (`npm.cmd` on Windows if needed) to validate and build a
shareable ZIP under `dist/` with an allowlisted source tree, dependency lockfile,
review documents, synthetic evidence and a SHA-256 file manifest. Local configs,
credentials, installed dependencies, raw run history and existing reports are
excluded. Send the ZIP using your existing integration group after reviewing it.

## Platform quick start

```powershell
npm.cmd ci --ignore-scripts
npm.cmd run platform
```

Open http://127.0.0.1:4173. The default workspace runs two synthetic providers,
six directed quote checks and one public-key compatibility fixture every cycle.
No real provider requests are made in demo mode. Stop with Ctrl+C.

```powershell
# Persist one healthy baseline.
node platform.js --once

# Simulate a provider outage. A failed diagnostic exits with code 1 by design.
node platform.js --once --scenario outage

# Simulate removed quote fields and inspect baseline alerts.
node platform.js --once --scenario schema-drift

# Start the dashboard using a different port or data directory.
node platform.js --port 4174 --data data/review
```

Inspect older runs in the dashboard's Run history panel. Refresh returns to the
latest run. Persistent records are in `data/runs/`; the original CLI still writes
its independent JSON/Markdown reports under `reports/`.

Actual Exodus modules are installed and used: `@exodus/fetch` handles live HTTP,
and `xpub-converter` checks Bitcoin extended public key format compatibility.
The engine adds bounded workers, per-provider queues, deadlines, transient-error
retries, circuit breakers, SHA-256 integrity checks, baseline comparisons, a
provider-scoped route graph, SSE events and Prometheus metrics.

See [architecture](docs/architecture.md) for precise behavior and limitations,
and [third-party provenance](THIRD_PARTY.md) for repositories and licenses.

## Live platform configuration

Create `workspace.local.json` using the structure of `workspace.demo.json`.
Replace its provider `config` objects with your validated SWFT and Bridgers
configs. Supply actual catalog identities and your public wallet/device values;
the demo addresses and network labels are synthetic. Remove the sample wallet
or replace it with a public compatibility fixture you intend to test.

```powershell
$env:SWFT_BASE_URL = 'https://your-confirmed-swft-api-host'
$env:SWFT_SOURCE_FLAG = 'your-assigned-swft-source-flag'
$env:BRIDGERS_API_BASE = 'https://your-confirmed-bridgers-api-host'
$env:BRIDGERS_SOURCE_FLAG = 'your-assigned-bridgers-source-flag'
node platform.js --live --config workspace.local.json --data data/live
```

Increase provider `delayMs` to the limits agreed with your integration team.
Live monitoring uses cumulative transport counters and current-cycle quote
latencies. Live provider connectivity has not been verified by this project.

The dashboard is a local read-only viewer; cycles are configured and started from
the CLI. It has no trading controls, wallet signing or order submission.

## Requirements

Node.js 22 or newer. Install pinned dependencies with `npm.cmd ci --ignore-scripts`.

## Quick start

```powershell
npm.cmd run demo
npm.cmd test
```

The demo uses synthetic data and makes no network requests. JSON and Markdown
reports are written to `reports/`. Each run has a timestamped filename.

## Live diagnostics

Confirm the API host and endpoint contract with your SWFT integration team first.
The adapter targets the cross-chain API contract:

- `POST /api/v1/queryCoinList` with `supportType: advanced` and your `sourceFlag`.
- `POST /api/v1/getBaseInfo` with `depositCoinCode` and `receiveCoinCode`.
- Success envelope: `resCode` equals `800`; content is in `data`.

SWFT has multiple API products. Do not substitute a Trade API or NFT API host.
If your partner API requires authentication or a different schema, adapt
`SwftClient` to the contract supplied by SWFT before running live checks.

```powershell
$env:SWFT_BASE_URL = 'https://your-confirmed-swft-api-host'
$env:SWFT_SOURCE_FLAG = 'Exodus'
npm start
node bridgers.js --config config.json --out reports
```

The placeholder host above must be replaced. Environment variables are read
directly; `.env` files are not automatically loaded.

## Configuration and interpretation

Edit `config.json` to define wallet asset IDs, networks, exact provider coin
codes and directed pairs. Example mappings are illustrative, not an authoritative
Exodus asset registry. Copy provider codes exactly from its catalog.
Optional token fields `mainNetwork` and `contractAddress` enable comparison
against the provider's `mainNetwork` and `contact` fields. Address comparison
is exact and preserves case for chains with case-sensitive addresses.

The tool checks catalog membership, duplicate wallet mappings and reused provider
codes. It does not infer a chain from a symbol. Network identity, token contracts,
deposit availability, withdrawal availability and token decimals still need to be
verified against the provider catalog by your integration team.

Quote checks validate decimal string fields, positive rates and deposit limit
ordering. Financial values remain strings and comparisons use BigInt. The tool
does not calculate a final receive amount or assume a fee formula.

Requests run sequentially, with `delayMs` between calls and a `timeoutMs` deadline
per request. There are no automatic retries. Agree on limits with the provider.

Reports contain allowlisted numeric quote fields and local token codes. Raw API
bodies, upstream error messages, credentials and wallet addresses are not logged.
Only configure public asset identifiers; review reports before sharing them.

Exit code `0` indicates all configured checks passed. Exit code `1` indicates a
failed check, skipped pair or execution error. An empty pair list performs only
catalog validation.

The tool does not create orders, sign transactions, move funds, or track orders.
Live compatibility has to be confirmed against your team's endpoint; automated
tests use local mocks.

## API references

- https://docs.en.omnibridge.pro/cross-chain-swap-api
- https://docs.en.omnibridge.pro/cross-chain-swap-api/check-token-types-list-port
- https://docs.en.omnibridge.pro/cross-chain-swap-api/obtain-exchange-rate-basic-information-port

## Bridgers adapter

This separate adapter follows the reference implementation supplied by the user,
not the SWFT v1 envelope. It uses `getToken` and `/api/sswap/quote`, with success
codes `100`, `0` or `200`. Confirm this contract with your integration team.

```powershell
$env:BRIDGERS_API_BASE = 'https://api.bridgers.xyz'
$env:BRIDGERS_SOURCE_FLAG = 'Exodus'
node bridgers.js --config config.bridgers.json
```

Replace every `REPLACE_WITH_...` field in `config.bridgers.json` using your wallet
and the provider catalog. The host above comes from the supplied reference and
has not been live-tested. No partner source flag is assumed.

Bridgers validates exact chain/address identity, symbol, decimals and boolean
availability flags before quoting. It rejects ambiguous catalog matches. Unknown
catalog schemas fail explicitly rather than guessing aliases. Amounts convert
to integer base units with BigInt, including tokens with zero decimals. Output
amount fields retain provider names and string values; their units are not
inferred from ambiguous aliases. Wallet addresses and device IDs are sent only
to the configured provider and excluded from reports. Keep private config files
outside version control.

Order creation, approvals and transaction submission from the supplied reference
are outside this diagnostic tool. The reference's CommonJS modules and internal
Changelly/utilities dependencies are not needed by this standalone ESM project.
