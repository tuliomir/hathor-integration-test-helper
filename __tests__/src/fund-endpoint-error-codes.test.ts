import { describe, test, expect, mock } from "bun:test";
import { populateFromUtxos } from "../../src/utxo-pool.service";
import { generateSimpleWallet } from "../../src/wallet.service";
import {
  PoolExhaustedError,
  FundTimeoutError,
  UtxoStaleError,
  SplitInProgressError,
} from "../../src/errors";

const validAddress = generateSimpleWallet().addresses[0]!;
let nextThrow: Error | null = null;

mock.module("../../src/genesis.service", () => ({
  initGenesisWallet: async () => {},
  isGenesisReady: () => true,
  getGenesisAddress: () => validAddress,
  getGenesisWallet: () => {
    throw new Error("not used in this test");
  },
  waitForUtxoUnlock: async () => {},
}));

mock.module("../../src/fund.service", () => ({
  fundAddress: async () => {
    if (nextThrow) {
      const err = nextThrow;
      nextThrow = null;
      throw err;
    }
    return { txId: "ok", amount: 1n, utxoSource: "test" };
  },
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

const { handleFund } = await import("../../src/routes");

populateFromUtxos([{ txId: "warmup", index: 0, value: 1000n }]);

function fundReq(body: unknown): Request {
  return new Request("http://localhost/fund", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function expectRfcError(
  res: Response,
  status: number,
  code: string,
  retryable: boolean,
) {
  expect(res.status).toBe(status);
  const body = (await res.json()) as { error: string; message: string; retryable: boolean };
  expect(body.error).toBe(code);
  expect(body.retryable).toBe(retryable);
  expect(typeof body.message).toBe("string");
  expect(body.message.length).toBeGreaterThan(0);
}

describe("POST /fund maps ServiceError → RFC response codes", () => {
  test("PoolExhaustedError → 409 POOL_EXHAUSTED retryable", async () => {
    nextThrow = new PoolExhaustedError();
    const res = await handleFund(fundReq({ address: validAddress, amount: 100 }));
    await expectRfcError(res, 409, "POOL_EXHAUSTED", true);
  });

  test("FundTimeoutError → 409 FUND_TIMEOUT retryable", async () => {
    nextThrow = new FundTimeoutError(30000);
    const res = await handleFund(fundReq({ address: validAddress, amount: 100 }));
    await expectRfcError(res, 409, "FUND_TIMEOUT", true);
  });

  test("UtxoStaleError → 409 UTXO_STALE retryable", async () => {
    nextThrow = new UtxoStaleError();
    const res = await handleFund(fundReq({ address: validAddress, amount: 100 }));
    await expectRfcError(res, 409, "UTXO_STALE", true);
  });

  test("SplitInProgressError → 409 SPLIT_IN_PROGRESS retryable", async () => {
    nextThrow = new SplitInProgressError();
    const res = await handleFund(fundReq({ address: validAddress, amount: 100 }));
    await expectRfcError(res, 409, "SPLIT_IN_PROGRESS", true);
  });

  test("Unknown internal failure → 500 with retryable: false", async () => {
    nextThrow = new Error("kaboom");
    const res = await handleFund(fundReq({ address: validAddress, amount: 100 }));
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string; retryable: boolean };
    // Internal failures are not in the RFC's retryable error table.
    expect(body.retryable).toBe(false);
  });
});
