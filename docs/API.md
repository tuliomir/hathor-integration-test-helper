# API Reference

Canonical API schema: [`docs/OPENAPI.yaml`](OPENAPI.yaml).

Use this file as the single source of truth for:

- endpoint paths and methods
- query/body schemas
- success/error response schemas
- machine-readable status/error semantics

## Quick endpoint map

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/simpleWallet` | Generate simple wallet seed + addresses |
| `GET` | `/multisigWallet` | Generate N-of-M multisig wallets |
| `POST` | `/fund` | Send funds to a test address |
| `GET` | `/status` | Detailed runtime + pool diagnostics |
| `GET` | `/live` | Liveness probe |
| `GET` | `/ready` | Readiness probe |
| `GET` | `/metrics` | JSON metrics snapshot |

## For agents

Execution contract and retry guidance:
[`docs/AGENT-CONTRACT.md`](AGENT-CONTRACT.md).

