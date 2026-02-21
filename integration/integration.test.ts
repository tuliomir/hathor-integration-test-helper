import { test, expect, beforeAll, describe } from "bun:test";

const HELPER_URL = process.env.HELPER_URL || "http://localhost:3020";
const FULLNODE_URL = process.env.FULLNODE_URL || "http://localhost:8083/v1a";

const MAX_WAIT_MS = 180_000; // 3 min max wait for service readiness

async function waitForService(url: string, label: string): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < MAX_WAIT_MS) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 2_000));
  }
  throw new Error(`${label} not ready after ${MAX_WAIT_MS / 1000}s`);
}

async function waitForHelperReady(): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < MAX_WAIT_MS) {
    try {
      const res = await fetch(`${HELPER_URL}/status`);
      if (res.ok) {
        const body = await res.json() as { ready: boolean; testUtxos: number };
        if (body.ready && body.testUtxos > 0) return;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error(`Helper not ready (with test UTXOs) after ${MAX_WAIT_MS / 1000}s`);
}

describe("integration: hathor-test-helper", () => {
  beforeAll(async () => {
    console.log("Waiting for fullnode...");
    await waitForService(`${FULLNODE_URL}/status`, "fullnode");
    console.log("Fullnode ready. Waiting for test helper (with UTXOs)...");
    await waitForHelperReady();
    console.log("Test helper ready.");
  }, MAX_WAIT_MS + 10_000);

  test("GET /status returns ready with test UTXOs", async () => {
    const res = await fetch(`${HELPER_URL}/status`);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.ready).toBe(true);
    expect(body.testUtxos).toBeGreaterThan(0);
    expect(body.genesisAddress).toBeTruthy();
  });

  test("GET /simpleWallet returns a wallet with addresses", async () => {
    const res = await fetch(`${HELPER_URL}/simpleWallet`);
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.words).toBeTruthy();
    expect(body.addresses).toBeInstanceOf(Array);
    expect(body.addresses.length).toBe(22);
  });

  test("POST /fund sends funds to a test wallet address", async () => {
    // 1. Get a fresh test wallet
    const walletRes = await fetch(`${HELPER_URL}/simpleWallet`);
    const wallet = await walletRes.json() as { addresses: string[] };
    const targetAddress = wallet.addresses[2]; // address at index 2
    console.log(`Funding address[2]: ${targetAddress}`);

    // 2. Fund it
    const fundRes = await fetch(`${HELPER_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: targetAddress }),
    });
    console.log(`Fund response status: ${fundRes.status}`);
    const fundBody = await fundRes.text();
    console.log(`Fund response body: ${fundBody}`);
    expect(fundRes.status).toBe(200);

    const fund = JSON.parse(fundBody) as { txId: string; amount: number };
    expect(fund.txId).toBeTruthy();
    expect(typeof fund.txId).toBe("string");
    console.log(`Funded: txId=${fund.txId}, amount=${fund.amount}`);

    // 3. Verify transaction exists on the fullnode
    // Wait a moment for the tx to propagate
    await new Promise((r) => setTimeout(r, 2_000));

    const txRes = await fetch(
      `${FULLNODE_URL}/transaction?id=${fund.txId}`
    );
    expect(txRes.status).toBe(200);
    const txData = await txRes.json() as any;
    expect(txData.success).toBe(true);
    expect(txData.tx.hash).toBe(fund.txId);

    // Verify one of the outputs goes to our target address
    const matchingOutput = txData.tx.outputs.find(
      (out: any) => out.decoded?.address === targetAddress
    );
    expect(matchingOutput).toBeTruthy();
    console.log(
      `Verified: output to ${targetAddress} with value ${matchingOutput.value}`
    );
  }, 60_000);

  test("POST /fund with custom amount", async () => {
    const walletRes = await fetch(`${HELPER_URL}/simpleWallet`);
    const wallet = await walletRes.json() as { addresses: string[] };
    const targetAddress = wallet.addresses[0];

    const fundRes = await fetch(`${HELPER_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: targetAddress, amount: 500 }),
    });
    expect(fundRes.status).toBe(200);
    const fund = JSON.parse(await fundRes.text()) as { txId: string; amount: number };
    expect(fund.txId).toBeTruthy();

    await new Promise((r) => setTimeout(r, 2_000));

    const txRes = await fetch(`${FULLNODE_URL}/transaction?id=${fund.txId}`);
    const txData = await txRes.json() as any;
    expect(txData.success).toBe(true);

    const matchingOutput = txData.tx.outputs.find(
      (out: any) => out.decoded?.address === targetAddress
    );
    expect(matchingOutput).toBeTruthy();
    expect(matchingOutput.value).toBe(500);
  }, 60_000);

  test("POST /fund rejects missing address", async () => {
    const res = await fetch(`${HELPER_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  test("GET /multisigWallet returns N-of-M multisig wallets", async () => {
    const res = await fetch(`${HELPER_URL}/multisigWallet?participants=3&numSignatures=2`);
    expect(res.status).toBe(200);
    const body = await res.json() as { wallets: any[] };
    expect(body.wallets).toBeInstanceOf(Array);
    expect(body.wallets.length).toBe(3);
    for (const w of body.wallets) {
      expect(w.words).toBeTruthy();
      expect(w.multisigDebugData).toBeTruthy();
    }
  });

  test("GET /multisigWallet rejects invalid params", async () => {
    const res = await fetch(`${HELPER_URL}/multisigWallet`);
    expect(res.status).toBe(400);
  });

  test("parallel POST /fund requests don't collide", async () => {
    // Get 3 fresh wallets and fund them concurrently
    const wallets = await Promise.all(
      [0, 1, 2].map(() =>
        fetch(`${HELPER_URL}/simpleWallet`).then((r) => r.json() as Promise<{ addresses: string[] }>)
      )
    );

    const fundResults = await Promise.all(
      wallets.map((w) =>
        fetch(`${HELPER_URL}/fund`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: w.addresses[0] }),
        }).then(async (r) => ({
          status: r.status,
          body: await r.json() as { txId: string; amount: number },
        }))
      )
    );

    // All should succeed
    for (const r of fundResults) {
      expect(r.status).toBe(200);
      expect(r.body.txId).toBeTruthy();
    }

    // All txIds must be different (no UTXO collisions)
    const txIds = fundResults.map((r) => r.body.txId);
    expect(new Set(txIds).size).toBe(3);
  }, 60_000);

  test("GET /status reflects decreased UTXO count after funding", async () => {
    const before = await fetch(`${HELPER_URL}/status`).then(
      (r) => r.json() as Promise<{ testUtxos: number }>
    );

    const walletRes = await fetch(`${HELPER_URL}/simpleWallet`);
    const wallet = await walletRes.json() as { addresses: string[] };
    await fetch(`${HELPER_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: wallet.addresses[0] }),
    });

    const after = await fetch(`${HELPER_URL}/status`).then(
      (r) => r.json() as Promise<{ testUtxos: number }>
    );
    // Pool should have fewer UTXOs (at least 1 consumed, possibly +1 leftover from change)
    expect(after.testUtxos).toBeLessThan(before.testUtxos);
  }, 60_000);

  // IMPORTANT: This test MUST be the last one in the suite. It depletes
  // the UTXO pool below REFILL_THRESHOLD to trigger a background re-split.
  // Moving it earlier would starve subsequent tests of UTXOs.
  test("UTXO pool auto-refills when depleted below threshold", async () => {
    // Query current pool size and spend until below REFILL_THRESHOLD (3)
    const REFILL_THRESHOLD = 3;
    const status = await fetch(`${HELPER_URL}/status`)
      .then((r) => r.json() as Promise<{ testUtxos: number }>);
    const toSpend = Math.max(0, status.testUtxos - REFILL_THRESHOLD + 1);
    console.log(`Pool has ${status.testUtxos} UTXOs, spending ${toSpend} to trigger refill`);

    const wallet = await fetch(`${HELPER_URL}/simpleWallet`)
      .then((r) => r.json() as Promise<{ addresses: string[] }>);

    for (let i = 0; i < toSpend; i++) {
      // Small delay between calls to avoid timestamp collisions
      if (i > 0) await new Promise((r) => setTimeout(r, 1_500));
      const res = await fetch(`${HELPER_URL}/fund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: wallet.addresses[i % wallet.addresses.length] }),
      });
      expect(res.status).toBe(200);
    }

    const afterSpend = await fetch(`${HELPER_URL}/status`)
      .then((r) => r.json() as Promise<{ testUtxos: number }>);
    console.log(`Pool after spending: ${afterSpend.testUtxos} test UTXOs`);

    // Poll until the pool recovers (background refill splits the large UTXO)
    const refillTimeout = 60_000;
    const start = Date.now();
    let recovered = false;
    while (Date.now() - start < refillTimeout) {
      const status = await fetch(`${HELPER_URL}/status`)
        .then((r) => r.json() as Promise<{ testUtxos: number }>);
      if (status.testUtxos > afterSpend.testUtxos) {
        console.log(`Pool refilled: ${status.testUtxos} test UTXOs`);
        recovered = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 2_000));
    }

    expect(recovered).toBe(true);
  }, 120_000);
});
