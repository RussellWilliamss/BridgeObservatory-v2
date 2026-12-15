# API contract review matrix

Status: implementation assumptions awaiting SWFT technical confirmation.
These are descriptions of this prototype, not an authoritative SWFT specification.

## Product and transport

| Topic | Current behavior | Requested confirmation |
| --- | --- | --- |
| API product | Separate SWFT cross-chain v1 and Bridgers DeFi adapters | Which product(s) apply to Exodus? |
| Host | Explicit environment variables; no production host default in the platform | Correct partner host and any sandbox host |
| Encoding | HTTPS POST, application/json; redirects rejected | Headers, signing/authentication and transport requirements |
| Source attribution | Explicit SWFT_SOURCE_FLAG / BRIDGERS_SOURCE_FLAG | Required fields per endpoint and how values are issued |
| Retry | Read-only allowlist; one transient retry; shared request deadline | Allowed POST retries, rate limits and Retry-After rules |
| Circuit | Three network/429/5xx failures trigger a 30-second cooldown | Whether these defaults are suitable |

## SWFT cross-chain candidate

Implementation: `src/lab.js`, `SwftClient`, `validateMappings`, `validateQuote`.

| Endpoint / fields | Current assumption | Questions for SWFT |
| --- | --- | --- |
| POST /api/v1/queryCoinList | Sends supportType=advanced and sourceFlag; data is an array | Correct endpoint, required request fields and pagination? |
| Token identity | Exact coinCode; optional mainNetwork/contact checks | Canonical native-token identity and contract normalization? |
| Catalog availability | Membership is checked; per-route support flags are not interpreted | Correct use of isSupportAdvanced, noSupportCoin and other flags? |
| POST /api/v1/getBaseInfo | Sends depositCoinCode and receiveCoinCode | Are amount, sourceFlag or wallet fields needed for this integration? |
| Response envelope | resCode=800; data contains the result | Correct success and error codes? |
| Quote values | depositMin, depositMax, instantRate, minerFee, receiveCoinFee must be nonnegative decimal strings; rate must be positive | Which fields are optional, number-valued, zero or absent? |
| Fees | Stored as separate fields; no net amount or fee formula computed | Units and fee application order; partner-specific fee rules? |

## Bridgers DeFi candidate

Implementation: `src/bridgers.js`, `BridgersClient`, `runBridgersLab`.
This adapter is based on the user-supplied reference, pending SWFT confirmation.

| Endpoint / fields | Current assumption | Questions for SWFT |
| --- | --- | --- |
| POST /api/exchangeRecord/getToken | Sends chain=""; data is an array or contains tokens | Correct endpoint, filters, sourceFlag and response nesting? |
| Token identity | Exact chain/address/symbol/decimals; duplicate matches rejected | Canonical chain names, native sentinel, address casing and symbol rules? |
| Availability | Boolean available=false or enable=false blocks a token | Are string/numeric flags used? Where are directional route exclusions? |
| POST /api/sswap/quote | Uses explicit from/to token addresses/chains/codes, integer fromTokenAmount, userAddr, equipmentNo, sourceFlag, H5, fixedRateFlag=0 and slippage | Required fields, device identity rules and sourceType values? |
| Slippage | Example value is "0.01" and is forwarded unchanged | Fraction, percentage, basis points, valid range and rounding? |
| Amount | Input decimal converted to integer units using explicit from decimals | Native-token amount semantics and precision constraints? |
| Response envelope | resCode or code is 100, 0 or 200; payload is data, optionally txData | Which success code and nesting are canonical? |
| Output | Allowlisted decimal strings: amountOut, amountOutMin, toTokenAmount, receiveCoinAmt, receiveTokenAmount | Unit and meaning of each field; recommended authoritative field? |
| Transactions | No swap creation, approval or hash upload in this prototype | Which lifecycle checks would be most useful in a later review? |

## Known review limits

- Fixtures prove application behavior against assumed schemas, not API compliance.
- Catalog aliases are not guessed; unexpected schema variants fail validation.
- A passed result confirms configured checks only, not universal tradability.
- Response drift compares allowlisted report fields rather than full raw schemas.
- Wallet public-key format checks are an independent Exodus dependency example.
- Default monitor interval and timeout are prototype settings, not agreed limits.

For each correction, please provide an endpoint, sanitized request/response,
expected units/type and documentation link or specification version where possible.
