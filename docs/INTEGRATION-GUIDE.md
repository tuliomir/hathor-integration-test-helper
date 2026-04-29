# Integration Guide

This guide focuses on orchestration. For payload schemas and status/error
contracts, use:

- [`docs/OPENAPI.yaml`](OPENAPI.yaml)
- [`docs/AGENT-CONTRACT.md`](AGENT-CONTRACT.md)

## Minimal workflow

1. Wait for readiness (`GET /ready` -> HTTP `200`).
2. Request a wallet (`GET /simpleWallet` or `GET /multisigWallet`).
3. Fund the target address (`POST /fund`).
4. Start wallet-lib with the returned seed words.
5. Run integration assertions.

## Compose integration

```yaml
services:
  hathor-test-helper:
    image: hathor/hathor-integration-test-helper:latest
    ports:
      - "3020:3020"
    environment:
      GENESIS_SEED_WORDS: ${GENESIS_SEED_WORDS}
      HATHOR_NODE_URL: http://hathor-fullnode:8083/v1a/
      TX_MINING_URL: http://tx-mining-service:8035/
    healthcheck:
      test: ["CMD", "bun", "-e", "fetch('http://localhost:3020/ready').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
      interval: 5s
      timeout: 3s
      retries: 20
```

## Reference implementation snippet

```ts
const BASE_URL = process.env.TEST_HELPER_URL ?? "http://localhost:3020";

async function waitReady(timeoutMs = 180_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${BASE_URL}/ready`).catch(() => null);
    if (res?.ok) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error("test helper not ready in time");
}

async function setupFundedWallet() {
  const walletRes = await fetch(`${BASE_URL}/simpleWallet`);
  if (!walletRes.ok) {
    throw new Error(`simpleWallet failed (${walletRes.status})`);
  }
  const wallet = await walletRes.json();

  const fundRes = await fetch(`${BASE_URL}/fund`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address: wallet.addresses[0] }),
  });

  if (!fundRes.ok) {
    const err = await fundRes.json();
    throw new Error(`fund failed (${fundRes.status}): ${err.error}`);
  }

  const funded = await fundRes.json();
  return { wallet, funded };
}
```

## Retry semantics

Use the retry table from [`docs/AGENT-CONTRACT.md`](AGENT-CONTRACT.md#4-retry-policy).

