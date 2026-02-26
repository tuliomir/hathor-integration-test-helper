# Hathor Integration Test Helper

HTTP service that provides race-condition-free wallet generation and
funding for [Hathor wallet-lib](https://github.com/HathorNetwork/hathor-wallet-lib)
integration tests.

## What it does

- **Wallet generation** -- Pre-caches BIP39 wallets (simple and multisig)
  so tests get a ready-to-use seed and addresses instantly.
- **UTXO pool** -- Splits one large genesis UTXO into ~100 test-sized
  UTXOs (default 1000 HTR each). Each `/fund` request atomically
  reserves one UTXO, so parallel tests never collide.
- **Auto-refill** -- When the pool runs low, the change UTXO is
  automatically re-split into another batch.

## Quick start

### Local

```bash
bun install
cp .env.example .env
bun run index.ts
```

The server starts on port 3020. Wallet generation endpoints work
immediately; funding endpoints return 503 until the genesis wallet
syncs and the UTXO pool is populated.

### Docker

```bash
make build
make run   # reads .env for GENESIS_SEED_WORDS, HATHOR_NODE_URL, etc.
```

Or use `docker-compose.yml` directly:

```bash
docker compose up
```

## API

| Method | Path                                             | Description                            |
|--------|--------------------------------------------------|----------------------------------------|
| `GET`  | `/simpleWallet`                                  | Generate a simple wallet (seed + addresses) |
| `GET`  | `/multisigWallet?participants=N&numSignatures=M` | Generate N-of-M multisig wallets       |
| `POST` | `/fund`                                          | Fund a test address from the UTXO pool |
| `GET`  | `/status`                                        | Pool health and readiness check        |
| `GET`  | `/live`                                          | Liveness probe                         |
| `GET`  | `/ready`                                         | Readiness probe                        |
| `GET`  | `/metrics`                                       | JSON metrics snapshot                  |

Canonical schema: [docs/OPENAPI.yaml](docs/OPENAPI.yaml).  
Agent integration contract: [docs/AGENT-CONTRACT.md](docs/AGENT-CONTRACT.md).  
Human-friendly summary: [docs/API.md](docs/API.md).

## Configuration

| Variable             | Default                      | Description                           |
|----------------------|------------------------------|---------------------------------------|
| `GENESIS_SEED_WORDS` | --                           | 24-word BIP39 seed (required for `/fund`) |
| `HATHOR_NODE_URL`    | `http://localhost:8083/v1a/` | Full node URL                         |
| `PORT`               | `3020`                       | Server port                           |
| `UTXO_SPLIT_AMOUNT`  | `1000`                       | HTR per test UTXO                     |
| `UTXO_SPLIT_COUNT`   | `100`                        | UTXOs created per split batch         |
| `REFILL_THRESHOLD`   | `10`                         | Auto-refill trigger threshold         |
| `FUND_TIMEOUT_MS`    | `30000`                      | Timeout for queued large funding      |
| `MAX_REQUEST_BODY_BYTES` | `16384`                  | Maximum accepted JSON body size       |

Full variable list in [CLAUDE.md](CLAUDE.md#environment-variables).

## Development

```bash
bun install
bun run dev          # hot-reload server
bun run check        # typecheck + unit tests
```

### Integration tests

The integration test suite runs against a local Docker stack
(fullnode + tx-mining-service + test helper):

```bash
cd integration && docker compose up -d
bun test ./integration/integration.test.ts
```

## Docker

```bash
make build           # build image
make push            # tag and push to registry
make run             # run container (reads .env)
make clean           # remove local images
```

The included `docker-compose.yml` configures the service with a
healthcheck on `/ready` that passes once the UTXO pool is ready.
See [docs/INTEGRATION-GUIDE.md](docs/INTEGRATION-GUIDE.md) for how to
add the test helper to your own `docker-compose.yml`.

## How it works

On startup, the service connects a genesis wallet to a Hathor full node
and splits one large UTXO into a pool of test-sized UTXOs. Each `/fund`
request synchronously dequeues one UTXO before building a transaction --
since JavaScript is single-threaded, no locks are needed and parallel
requests never compete for the same UTXO. When the pool runs low, the
remaining large UTXO is automatically re-split.

See the [RFC](docs/rfc-integration-test-helper.md) for the full
architecture and design rationale.
