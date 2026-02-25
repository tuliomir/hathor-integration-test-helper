# Hathor Integration Test Helper

HTTP service that generates test wallets and provides race-condition-free
funding for Hathor Wallet Lib integration tests. Each funding request
draws from a dedicated pre-split UTXO, so parallel tests never collide.

## What this service does

1. **Seed generation** — Pre-caches BIP39 wallets (simple and multisig)
   so integration tests can instantly get a ready-to-use wallet.
2. **UTXO pool** — On startup, connects a genesis wallet to a Hathor
   full node and splits one large UTXO into 100 test-sized UTXOs
   (default 1000 HTR each). Each `/fund` request atomically reserves
   one UTXO, builds a transaction, and sends funds to the test wallet.
3. **Auto-refill** — When the pool runs low, the change UTXO from the
   split is automatically re-split into another batch.

## Project structure

```
index.ts                     HTTP server, startup logic
src/
  config.ts                  All env vars and defaults
  routes.ts                  Route handlers (simpleWallet, multisig, fund, status)
  parse-fund-body.ts         /fund request validation and amount parsing
  wallet.service.ts          Seed generation (simple + multisig)
  wallet.cache.ts            Pre-generated wallet cache
  genesis.service.ts         Genesis HathorWallet lifecycle
  utxo-pool.service.ts       In-memory UTXO pool (3 buckets)
  fund.service.ts            Split + funding transaction logic
  parse-fund-body.test.ts    Fund body parsing tests
  utxo-pool.test.ts          UTXO pool unit tests
  fund-endpoint.test.ts      /fund endpoint tests
index.test.ts                Seed generation endpoint tests
```

## Key modules

- **genesis.service** — Initializes `HathorWallet` from `@hathor/wallet-lib`
  with a `Connection` to the full node. Exports `getGenesisWallet()`,
  `getGenesisAddress()`, `isGenesisReady()`.
- **utxo-pool.service** — Three buckets: `testUtxos` (FIFO, ~1000 HTR),
  `largeUtxo` (single large UTXO for splits/large requests),
  `leftoverUtxos` (variable-amount change). Race-condition-free because
  JS is single-threaded: `reserveUtxo()` dequeues synchronously.
- **fund.service** — `splitUtxo()` creates up to 100 test UTXOs from one large
  UTXO. `fundAddress()` reserves a UTXO, builds a tx with
  `TransactionTemplateBuilder`, broadcasts via `SendTransaction`.

## Environment variables

| Variable                   | Default                      | Required    | Purpose                               |
|----------------------------|------------------------------|-------------|---------------------------------------|
| `GENESIS_SEED_WORDS`       | —                            | For funding | 24-word BIP39 seed for genesis wallet |
| `HATHOR_NODE_URL`          | `http://localhost:8083/v1a/` | For funding | Full node URL                         |
| `PORT`                     | `3020`                       | No          | Server port                           |
| `SIMPLE_WALLET_CACHE_SIZE` | `10`                         | No          | Pre-generated wallets                 |
| `UTXO_SPLIT_AMOUNT`        | `1000`                       | No          | HTR per test UTXO                     |
| `UTXO_SPLIT_COUNT`         | `100`                        | No          | Test UTXOs per split                  |
| `REFILL_THRESHOLD`         | `10`                         | No          | Auto-refill trigger                   |
| `FUND_TIMEOUT_MS`          | `30000`                      | No          | Large request queue timeout           |
| `MAX_REQUEST_BODY_BYTES`   | `16384`                      | No          | Max JSON body size for `/fund`        |
| `TEST_PORT_FALLBACK_START` | `13020`                      | No          | First deterministic fallback test port |
| `TEST_PORT_FALLBACK_SPAN`  | `1000`                       | No          | Size of fallback port window          |
| `WALLET_PASSWORD`          | `test-password`              | No          | wallet-lib storage password           |
| `WALLET_PIN_CODE`          | `123456`                     | No          | wallet-lib signing PIN                |

Seed generation endpoints work without `GENESIS_SEED_WORDS`.
Funding endpoints return 503 until the genesis wallet is ready.

## API endpoints (quick reference)

| Method | Path                                             | Purpose                                              |
|--------|--------------------------------------------------|------------------------------------------------------|
| `GET`  | `/simpleWallet`                                  | Generate a new simple wallet (seed + 22 addresses)   |
| `GET`  | `/multisigWallet?participants=N&numSignatures=M` | Generate N-of-M multisig wallets                     |
| `POST` | `/fund`                                          | Fund a test wallet address from the UTXO pool        |
| `GET`  | `/status`                                        | Pool health: UTXO counts, readiness, genesis address |
| `GET`  | `/live`                                          | Liveness probe                                        |
| `GET`  | `/ready`                                         | Readiness probe                                       |
| `GET`  | `/metrics`                                       | JSON metrics snapshot                                 |

Canonical schema: `docs/OPENAPI.yaml`.
Execution contract for agents: `docs/AGENT-CONTRACT.md`.
See `docs/INTEGRATION-GUIDE.md` for the full workflow an external
integration test agent should follow.

## Development conventions

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun test` instead of `jest` or `vitest`
- Use `bun install` instead of `npm install`
- Use `bun run <script>` instead of `npm run <script>`
- Use `bunx <package>` instead of `npx <package>`
- Bun automatically loads `.env`, so don't use dotenv.

### Bun APIs

- `Bun.serve()` for HTTP (not express)
- `Bun.file` over `node:fs` readFile/writeFile
- `Bun.$\`cmd\`` instead of execa

### Git commits

Conventional Commits format:
- Title: max 50 characters, e.g. `feat: add UTXO pool`
- Body: wrap lines at 72 characters
- Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`

### Testing

```ts
import { test, expect } from "bun:test";

test("example", () => {
  expect(1).toBe(1);
});
```

Run with `bun test`.
