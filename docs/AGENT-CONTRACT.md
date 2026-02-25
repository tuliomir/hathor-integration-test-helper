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

All error responses follow:

```json
{
  "error": "human-readable message",
  "code": "MACHINE_CODE",
  "message": "human-readable message",
  "details": {}
}
```

Agent logic should branch on:

1. HTTP status
2. `code` (machine field)

Do not branch on free-text `message`.

## 4) Retry policy

Recommended defaults:

1. `GET /ready`: every 2s, timeout 180s.
2. `POST /fund` on `503` (`GENESIS_NOT_READY`): retry every 5s.
3. `POST /fund` on `409` (`UTXO_UNAVAILABLE`): retry every 5-10s.
4. `POST /fund` on `400`: do not retry without changing payload.
5. `POST /fund` on `500`: retry with capped exponential backoff; abort after finite attempts.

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

