import { describe, test, expect, mock } from "bun:test";

mock.module("./config", () => ({
  config: {
    SIMPLE_WALLET_CACHE_SIZE: 10,
    PORT: 3020,
    NETWORK: "testnet",
    ADDRESS_COUNT: 22,
    GENESIS_SEED_WORDS: undefined,
    HATHOR_NODE_URL: "http://localhost:8083/v1a/",
    TX_MINING_URL: "http://localhost:8035/",
    TX_MIN_WEIGHT: 1,
    UTXO_SPLIT_AMOUNT: 1000n,
    UTXO_SPLIT_COUNT: 100,
    REFILL_THRESHOLD: 10,
    FUND_TIMEOUT_MS: 30000,
    MAX_REQUEST_BODY_BYTES: 16384,
    WALLET_PASSWORD: "test-password",
    WALLET_PIN_CODE: "123456",
    TEST_PORT_FALLBACK_START: 13020,
    TEST_PORT_FALLBACK_SPAN: 1000,
  },
}));

mock.module("./genesis.service", () => ({
  isGenesisReady: () => false,
  getGenesisAddress: () => null,
}));

mock.module("./utxo-pool.service", () => ({
  getPoolStats: () => ({
    testUtxos: 0,
    leftoverUtxos: 0,
    largeUtxoAmount: null,
  }),
}));

mock.module("./startup", () => ({
  getStartupState: () => ({
    phase: "disabled",
    lastError: null,
    lastUpdatedAt: new Date().toISOString(),
  }),
}));

mock.module("./fund.service", () => ({
  fundAddress: async () => ({
    txId: "mock",
    amount: 1000n,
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

describe("ready route with funding disabled", () => {
  test("reports ready for wallet-generation-only mode", async () => {
    const { handleReady } = await import("./routes");
    const res = handleReady(new Request("http://localhost/ready"));
    expect(res.status).toBe(200);
    const body = await res.json() as { ready: boolean; readyReason: string };
    expect(body.ready).toBe(true);
    expect(body.readyReason).toBe("funding_disabled_no_genesis_seed");
  });
});
