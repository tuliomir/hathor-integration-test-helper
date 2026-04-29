import { describe, test, expect, beforeAll, mock } from "bun:test";
import { JSONBigInt } from "@hathor/wallet-lib/lib/utils/bigint";
import { populateFromUtxos } from "../../src/utxo-pool.service";

let genesisReady = false;
const mockGenesisAddress = "WgHRBhXFmiKHQDkzyS9bYWp3GOOFsXHUhN";

mock.module("../../src/genesis.service", () => ({
  initGenesisWallet: async () => {},
  isGenesisReady: () => genesisReady,
  getGenesisAddress: () => mockGenesisAddress,
  getGenesisWallet: () => {
    throw new Error("Mock wallet — cannot call wallet methods");
  },
  waitForUtxoUnlock: async () => {},
}));

mock.module("../../src/fund.service", () => ({
  fundAddress: async (_address: string, amount: bigint) => ({
    txId: "mock-tx-id",
    amount,
    utxoSource: "test",
  }),
  getFundingLifecycleState: () => ({
    splitInProgress: false,
    rescanInProgress: false,
    refillScheduled: false,
    lastSplitAt: null,
    lastSplitError: null,
    lastRescanAt: null,
    lastRescanError: null,
  }),
}));

mock.module("../../src/startup", () => ({
  getStartupState: () => ({
    phase: "ready",
    lastError: null,
    lastUpdatedAt: new Date().toISOString(),
  }),
}));

import { handleStatus, handleFund, handleSimpleWallet } from "../../src/routes";

let validAddress = "";

beforeAll(async () => {
  populateFromUtxos([
    { txId: "test-tx-1", index: 0, value: 1000n },
    { txId: "test-tx-2", index: 0, value: 1000n },
    { txId: "large-tx", index: 0, value: 500000n },
  ]);

  const walletRes = handleSimpleWallet(new Request("http://localhost/simpleWallet"));
  const wallet = await walletRes.json() as { addresses: string[] };
  validAddress = wallet.addresses[0]!;
  genesisReady = true;
});

async function parseBigIntResponse(res: Response) {
  return JSONBigInt.parse(await res.text());
}

describe("GET /status", () => {
  test("returns pool stats when ready", async () => {
    const res = handleStatus(new Request("http://localhost/status"));
    expect(res.status).toBe(200);

    const body = await parseBigIntResponse(res);
    expect(body.ready).toBe(true);
    expect(body.genesisAddress).toBe(mockGenesisAddress);
    expect(typeof body.testUtxos).toBe("number");
    expect(typeof body.leftoverUtxos).toBe("number");
  });
});

describe("POST /fund", () => {
  function fundRequest(body: unknown): Request {
    return new Request("http://localhost/fund", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  test("returns 400 INVALID_REQUEST when address missing", async () => {
    const res = await handleFund(fundRequest({ amount: 100 }));
    expect(res.status).toBe(400);

    const body = await res.json() as { error: string; message: string; retryable: boolean };
    expect(body.error).toBe("INVALID_REQUEST");
    expect(body.retryable).toBe(false);
    expect(typeof body.message).toBe("string");
  });

  test("returns 400 INVALID_REQUEST when address is empty string", async () => {
    const res = await handleFund(fundRequest({ address: "", amount: 100 }));
    expect(res.status).toBe(400);
    const body = await res.json() as { error: string; retryable: boolean };
    expect(body.error).toBe("INVALID_REQUEST");
    expect(body.retryable).toBe(false);
  });

  test("returns 400 INVALID_REQUEST when amount is negative", async () => {
    const res = await handleFund(fundRequest({ address: validAddress, amount: -10 }));
    expect(res.status).toBe(400);

    const body = await res.json() as { error: string; retryable: boolean };
    expect(body.error).toBe("INVALID_REQUEST");
    expect(body.retryable).toBe(false);
  });

  test("returns 400 INVALID_REQUEST for invalid JSON", async () => {
    const res = await handleFund(
      new Request("http://localhost/fund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not json",
      }),
    );
    expect(res.status).toBe(400);
    const body = await res.json() as { error: string; retryable: boolean };
    expect(body.error).toBe("INVALID_REQUEST");
    expect(body.retryable).toBe(false);
  });

  test("returns 400 INVALID_REQUEST for invalid content type", async () => {
    const res = await handleFund(
      new Request("http://localhost/fund", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ address: validAddress, amount: 100 }),
      }),
    );
    expect(res.status).toBe(400);

    const body = await res.json() as { error: string; retryable: boolean };
    expect(body.error).toBe("INVALID_REQUEST");
    expect(body.retryable).toBe(false);
  });

  test("returns success with valid address and amount", async () => {
    const res = await handleFund(fundRequest({ address: validAddress, amount: 500 }));
    expect(res.status).toBe(200);

    const body = await parseBigIntResponse(res);
    expect(body).toHaveProperty("txId");
    expect(body).toHaveProperty("amount", 500);
    expect(body).toHaveProperty("utxoSource");
  });

  test("returns 503 SERVICE_NOT_READY when genesis not ready", async () => {
    genesisReady = false;
    try {
      const res = await handleFund(fundRequest({ address: validAddress, amount: 100 }));
      expect(res.status).toBe(503);
      const body = await res.json() as { error: string; message: string; retryable: boolean };
      expect(body.error).toBe("SERVICE_NOT_READY");
      expect(body.retryable).toBe(true);
    } finally {
      genesisReady = true;
    }
  });
});
