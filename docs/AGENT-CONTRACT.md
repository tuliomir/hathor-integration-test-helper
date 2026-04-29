# Agent Contract

This file defines the deterministic behavior AI agents should rely on
when integrating with this service.

Normative schema source: [`docs/OPENAPI.yaml`](OPENAPI.yaml).

## 1) Startup and readiness

1. Poll `GET /ready` until HTTP `200`.
2. If `503`, inspect `readyReason` and retry.
3. Use `GET /status` only for diagnostics, not as a binary ready probe.

### `readyReason` values

- `ready`: funding + wallet generation are available.
- `genesis_wallet_not_ready`: retry with backoff.
- `utxo_pool_empty`: retry with backoff; pool refill or split pending.
- `funding_disabled_no_genesis_seed`: wallet generation endpoints work; funding is intentionally disabled.

## 2) Funding request rules

Endpoint: `POST /fund`.

Request constraints:

- `address` must be a valid Hathor address for the configured network.
- `amount` is optional.
- `amount` accepted forms:
  - integer JSON number (`1..Number.MAX_SAFE_INTEGER`)
  - digit-only string (for large values)

Rejected:

- decimals (`100.5`)
- scientific notation (`1e3`)
- negative / zero values
- non-JSON body
- wrong content type

## 3) Response handling rules

All error responses follow the RFC error schema:

```json
{
  "error": "POOL_EXHAUSTED",
  "message": "No UTXOs available for the requested amount",
  "retryable": true
}
```

Agent logic should branch on:

1. HTTP status
2. `error` (machine field — see codes table below)
3. `retryable` (boolean — whether automatic retry is appropriate)

Do not branch on free-text `message`.

### Error codes

| Code                | HTTP | Retryable | Meaning                                            |
|---------------------|------|-----------|----------------------------------------------------|
| `POOL_EXHAUSTED`    | 409  | true      | No test or leftover UTXOs available                |
| `SPLIT_IN_PROGRESS` | 409  | true      | UTXO split is running; pool will refill shortly    |
| `UTXO_STALE`        | 409  | true      | Reserved UTXO was already spent; rescan triggered  |
| `FUND_TIMEOUT`      | 409  | true      | Large UTXO request timed out waiting for a refill  |
| `INVALID_REQUEST`   | 400  | false     | Missing or invalid parameters                      |
| `SERVICE_NOT_READY` | 503  | true      | Genesis wallet not yet initialized                 |
| `INTERNAL_ERROR`    | 500  | false     | Unexpected internal failure                        |

## 4) Retry policy

Recommended defaults — branch on the `retryable` flag rather than HTTP status:

1. `GET /ready`: every 2s, timeout 180s.
2. `POST /fund` with `retryable: true`: retry with capped backoff (5–10s).
3. `POST /fund` with `retryable: false`: do not retry without changing payload.
4. `POST /fund` on `500`: retry with capped exponential backoff; abort after finite attempts.

## 4a) Request correlation: `X-Test-Name`

All endpoints accept an optional `X-Test-Name` HTTP header. When present,
the service includes the test name in every log line produced while
handling that request — including background operations the request
triggers (UTXO rescans, pool refills). When omitted, logs show
`testName: "unknown"`.

This header is the recommended way to correlate test runs with service
logs in parallel test suites.

## 5) Idempotency model

- `POST /fund` is **not** idempotent.
- Repeat requests can create additional transactions.
- If client retries after unknown outcome, reconcile using returned `txId`
  when available.

## 6) Observability endpoints

- `GET /live`: process liveness.
- `GET /ready`: readiness for test workflow.
- `GET /status`: detailed runtime state (`startup`, `funding`, pool sizes).
- `GET /metrics`: JSON counters/gauges for monitoring.

## 7) JSON number handling

Some fields may be emitted via `JSONBigInt` semantics.
Clients should parse numeric fields in a bigint-safe way if large values
are expected.

