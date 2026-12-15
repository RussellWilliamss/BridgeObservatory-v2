# Bridge Observatory architecture

```mermaid
flowchart LR
  C[Workspace config] --> E[Integration engine]
  E --> W[Public key compatibility]
  W --> X[Exodus xpub-converter]
  E --> Q[Bounded provider workers]
  Q --> S[SWFT adapter]
  Q --> B[Bridgers adapter]
  S --> T[Queue / deadlines / backoff / circuit]
  B --> T
  T --> F[Exodus fetch]
  E --> A[Baseline comparison and route graph]
  A --> R[Atomic run store with SHA-256 checksums]
  R --> H[Read-only HTTP API]
  E --> V[SSE event stream]
  H --> D[Browser dashboard]
  V --> D
  H --> M[Prometheus endpoint]
```

## Execution model

The engine limits provider concurrency to the configured worker count, while each
provider transport serializes its requests. A cycle already in progress is shared
by overlapping callers. The monitor schedules the next cycle only after the
previous cycle finishes. SIGINT/SIGTERM stop new cycles and let active work finish.

Live HTTP requests use a provider-specific queue, a minimum start interval and
the adapter's AbortSignal deadline. One retry is allowed for network errors, 429
and server failures. Backoff honors integer Retry-After seconds up to five seconds.
HTTP-date Retry-After values are not interpreted. API business errors are not
retried. Three consecutive transient HTTP/network failures open the circuit for
30 seconds; the next request after cooldown probes recovery. Metrics describe
transport outcomes; report validation captures business and schema failures.

## State and comparisons

Each completed cycle persists a separate UUID-named file via temporary-file
rename. Stored content has a SHA-256 checksum validated on reads. Corrupt records
are counted and excluded from history. These checks detect accidental corruption;
they do not authenticate files against a writer who can replace their checksums.
Use one monitor process per data directory. No cross-process locking is provided.

Provider baselines use the latest run with the same mode and workspace config
fingerprint. Alerts identify failed routes, removed/added allowlisted numeric
fields, availability regressions, slow responses and indicative rate changes.
Only allowlisted report fields are compared; this is not a full upstream schema
diff. Baselines are limited to the newest 100 retained records. Run files remain
on disk until manually archived. Listing scans all records, so this file store
is intended for a local prototype rather than large-scale retention.

The route graph keeps provider namespaces separate and represents only configured
directed checks. It is not a trade router, liquidity graph or best-price engine.
Provider field units and fee semantics are not guessed or ranked against each
other. Quote p95 is computed from the current cycle, not a long-term SLO.

## Wallet compatibility

Only extended public key prefixes are accepted. Exodus xpub-converter performs
format conversion with Base58Check validation, followed by a round trip. Reports
include a short SHA-256 digest of the canonical key, not the extended key itself.
This is a format compatibility check, not full BIP32 derivation or elliptic-curve
point validation. The digest is a local identifier, not a BIP32 fingerprint.

## Local API

The HTTP server binds to 127.0.0.1. It serves only GET requests, validates the
Host header, has no CORS allowlist and uses a same-origin content security policy.
There is no authentication or remote multi-user deployment support.

| Endpoint | Purpose |
| --- | --- |
| GET /api/status | Mode, active cycle and provider identifiers |
| GET /api/runs | Newest 50 validated runs and corruption count |
| GET /api/runs/:id | One validated run |
| GET /api/events | SSE with a 200-event in-memory replay window |
| GET /metrics | Latest cycle route counts, pass state and latency gauges |

The UI constructs DOM nodes with textContent for diagnostic values. Addresses,
equipment identifiers, source flags, raw provider bodies and keys are omitted from
run records and SSE. Workspace configs themselves can contain public wallet
information and should remain local. Reports still include public asset codes.

## Demo scenarios

Healthy: both fixture adapters return catalogs and numeric quote fields.
Outage: selected SWFT requests and all Bridgers quotes fail.
Schema drift: SWFT loses receiveCoinFee and Bridgers loses recognized output
fields. Run healthy first with the same workspace to see baseline change alerts.

Demo scenarios do not exercise live transport metrics, which are labeled
not-used. Transport backoff/circuit behavior is covered by injected HTTP tests.
