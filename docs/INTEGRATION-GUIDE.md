# Integration Guide

How to use the Hathor Integration Test Helper from an external
integration test suite. This guide is written for both human developers
and AI agents that need to programmatically interact with this service.

## Prerequisites

The test helper service must be running and reachable. It needs:

- A Hathor full node (local or remote)
- The genesis wallet seed words (env var `GENESIS_SEED_WORDS`)
- The genesis wallet must have a funded UTXO

The service runs on port 3020 by default. All examples below use
`http://localhost:3020` — adjust to your deployment.

## Running with Docker Compose (recommended for external repos)

Add the test helper as a service in your project's `docker-compose.yml`:

```yaml
services:
  hathor-test-helper:
    image: hathor/hathor-integration-test-helper:latest
    ports:
      - "3020:3020"
    environment:
      GENESIS_SEED_WORDS: ${GENESIS_SEED_WORDS}
      HATHOR_NODE_URL: http://hathor-fullnode:8083/v1a/
    healthcheck:
      test: ["CMD", "bun", "-e", "fetch('http://localhost:3020/status').then(r=>r.json()).then(s=>{if(!s.ready)process.exit(1)}).catch(()=>process.exit(1))"]
      interval: 5s
      timeout: 3s
      start_period: 60s
      retries: 20
    depends_on:
      hathor-fullnode:
        condition: service_healthy
```

Set `GENESIS_SEED_WORDS` in your `.env` file or CI secrets. The
`HATHOR_NODE_URL` should point to your full node service name within
the Docker network.

Your integration test service can then `depends_on` the test helper
with `condition: service_healthy` to wait until the UTXO pool is ready:

```yaml
  integration-tests:
    build: .
    environment:
      TEST_HELPER_URL: http://hathor-test-helper:3020
    depends_on:
      hathor-test-helper:
        condition: service_healthy
```

The healthcheck only passes when `GET /status` returns `ready: true`,
meaning the genesis wallet is synced and the UTXO pool is populated.

## Workflow overview

```
1. Wait for service readiness    GET /status → ready: true
2. Generate a test wallet        GET /simpleWallet → { words, addresses }
3. Fund the test wallet          POST /fund → { txId }
4. Initialize wallet-lib with the seed words
5. Run your integration test
6. (Optional) Repeat steps 2-5 for each parallel test
```

## Step 1: Wait for service readiness

On startup, the service syncs the genesis wallet with the full node and
splits a large UTXO into ~254 test-sized UTXOs. This takes time.

**Poll `/status` until `ready` is `true`:**

```ts
async function waitForService(
  baseUrl: string,
  timeoutMs = 120_000,
  intervalMs = 2_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/status`);
      const status = await res.json();
      if (status.ready && status.testUtxos > 0) return;
    } catch {
      // Service not up yet
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }

  throw new Error("Test helper service did not become ready in time");
}
```

**What `ready: true` means:**
- Genesis wallet is connected to the full node and synced
- UTXO pool has been populated (initial split completed if needed)
- `/fund` endpoint will accept requests

**What to check beyond `ready`:**
- `testUtxos > 0` — at least one funding slot is available
- If `testUtxos` is low and you need many parallel tests, you may want
  to wait for a refill cycle

## Step 2: Generate a test wallet

```ts
async function generateWallet(baseUrl: string) {
  const res = await fetch(`${baseUrl}/simpleWallet`);
  return await res.json();
  // { words: "...", addresses: ["W...", ...], genTime: 12.3 }
}
```

This endpoint is always available (no genesis wallet needed). Wallets
are pre-cached so responses are fast (~1ms from cache).

**Important fields:**
- `words` — The 24-word BIP39 seed. Use this to initialize a
  `HathorWallet` instance in your integration test.
- `addresses[0]` — The first derived address. Use this as the
  destination for funding.

## Step 3: Fund the test wallet

```ts
async function fundWallet(baseUrl: string, address: string, amount = 1000) {
  const res = await fetch(`${baseUrl}/fund`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, amount }),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(`Funding failed (${res.status}): ${err.error}`);
  }

  return await res.json();
  // { txId: "00000abc...", amount: 1000, utxoSource: "test" }
}
```

**The returned `txId`** is the hash of the transaction on the Hathor
network. After this call succeeds, the funds are in the mempool and
can be spent immediately by the test wallet.

## Step 4: Initialize wallet-lib in your test

Use the `words` from step 2 to start a `HathorWallet` in your test:

```ts
import HathorWallet from "@hathor/wallet-lib/lib/new/wallet";
import Connection from "@hathor/wallet-lib/lib/new/connection";

const connection = new Connection({
  network: "testnet",
  servers: ["http://localhost:8083/v1a/"],
});

const wallet = new HathorWallet({
  seed: words,       // from GET /simpleWallet
  connection,
  password: "test",
  pinCode: "123456",
});

await wallet.start();
// Poll wallet.isReady() until true
// Now the wallet has the funded balance available
```

## Step 5: Run your integration test

At this point the test wallet has funds. Run whatever operation your
test needs (send transaction, create token, etc.).

## Complete example: parallel test setup

```ts
const BASE_URL = "http://localhost:3020";

// Wait for the service once at suite startup
await waitForService(BASE_URL);

// Each test gets its own wallet and funding — no conflicts
async function setupTest(amount = 1000) {
  const wallet = await generateWallet(BASE_URL);
  const funding = await fundWallet(BASE_URL, wallet.addresses[0], amount);

  return {
    seed: wallet.words,
    addresses: wallet.addresses,
    fundingTxId: funding.txId,
    fundedAmount: funding.amount,
  };
}

// These can run in parallel — each draws from a different UTXO
const [test1, test2, test3] = await Promise.all([
  setupTest(),
  setupTest(),
  setupTest(500),
]);
```

## Error handling

### 503 — Service not ready

The genesis wallet is still syncing. Retry after a delay.

```ts
if (res.status === 503) {
  await new Promise((r) => setTimeout(r, 5000));
  // retry
}
```

### 409 — No UTXOs available

All pre-split UTXOs have been consumed and the auto-refill hasn't
completed yet. This happens under very high concurrency.

**Recovery strategy:**
1. Wait 5-10 seconds for the auto-refill to split more UTXOs
2. Check `GET /status` — when `testUtxos > 0`, retry
3. If the service has no `largeUtxo` left, it cannot refill — the
   genesis wallet's funds are exhausted

```ts
if (res.status === 409) {
  // Wait for pool refill
  await new Promise((r) => setTimeout(r, 10_000));
  // Check status, then retry
}
```

### 500 — Transaction failure

A wallet-lib or full node error. Check the `error` field for details.
Common causes:
- Full node is unreachable
- UTXO was already spent (edge case after restart)

## Concurrency model

**Why this service exists:** Without it, multiple integration tests
calling `sendTransaction` on the same genesis wallet simultaneously
would compete for the same UTXO, causing race conditions.

**How it prevents races:** On startup, the genesis wallet's balance is
split into ~254 separate UTXOs. Each `/fund` call atomically removes
one UTXO from the in-memory pool before building a transaction. Since
JavaScript is single-threaded, the dequeue operation completes before
any other request handler runs — no locks needed.

**Capacity:** Each split batch creates up to 254 test UTXOs. When the
pool drops below the refill threshold (default 10), the large change
UTXO is automatically re-split into another batch. This continues
until the genesis wallet's total balance is exhausted.

**Requesting large amounts (> 1000 HTR):** These use the single large
UTXO. If multiple large requests arrive simultaneously, they are
queued and served one at a time (with a configurable timeout).

## Monitoring

Poll `GET /status` to monitor pool health:

```ts
const status = await (await fetch(`${BASE_URL}/status`)).json();

console.log(`Ready: ${status.ready}`);
console.log(`Test UTXOs available: ${status.testUtxos}`);
console.log(`Leftover UTXOs: ${status.leftoverUtxos}`);
console.log(`Large UTXO balance: ${status.largeUtxoAmount ?? "none"}`);
console.log(`Genesis address: ${status.genesisAddress}`);
```

## Configuration reference

Set these environment variables on the test helper service:

| Variable | Default | What it controls |
|----------|---------|------------------|
| `GENESIS_SEED_WORDS` | — | The funded wallet seed (required for `/fund`) |
| `HATHOR_NODE_URL` | `http://localhost:8083/v1a/` | Which full node to connect to |
| `PORT` | `3020` | Service port |
| `UTXO_SPLIT_AMOUNT` | `1000` | HTR per test UTXO |
| `UTXO_SPLIT_COUNT` | `254` | UTXOs per split batch |
| `REFILL_THRESHOLD` | `10` | When to trigger auto-refill |
| `FUND_TIMEOUT_MS` | `30000` | Queue timeout for large requests |

## Multisig wallet generation

For multisig integration tests, use `GET /multisigWallet`:

```ts
async function generateMultisig(
  baseUrl: string,
  participants: number,
  numSignatures: number
) {
  const res = await fetch(
    `${baseUrl}/multisigWallet?participants=${participants}&numSignatures=${numSignatures}`
  );
  return await res.json();
  // { wallets: [...], genTime: 45.6 }
}

// 2-of-3 multisig
const { wallets } = await generateMultisig(BASE_URL, 3, 2);
// wallets[0].words → participant 1's seed
// wallets[0].addresses → shared P2SH addresses (start with "w")
// wallets[0].multisigDebugData → all seeds, pubkeys, config
```

Each participant gets their own seed, but all share the same derived
addresses. The `multisigDebugData` contains everything needed to
reconstruct the multisig configuration in wallet-lib.
