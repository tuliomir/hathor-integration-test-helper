import { describe, test, expect, mock } from "bun:test";

let genesisReady = false;
let poolStats = {
  testUtxos: 0,
  leftoverUtxos: 0,
  largeUtxoAmount: null as bigint | null,
};

mock.module("./config", () => ({
  config: {
    SIMPLE_WALLET_CACHE_SIZE: 10,
    PORT: 3020,
    NETWORK: "testnet",
    ADDRESS_COUNT: 22,
    GENESIS_SEED_WORDS: "seed enabled",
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
  isGenesisReady: () => genesisReady,
  getGenesisAddress: () => "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
}));

mock.module("./utxo-pool.service", () => ({
  getPoolStats: () => poolStats,
}));

mock.module("./startup", () => ({
  getStartupState: () => ({
    phase: "ready",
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

describe("ready/live routes with funding enabled", () => {
  test("returns not ready when genesis wallet is not ready", async () => {
    const { handleReady } = await import("./routes");
    genesisReady = false;
    poolStats = { testUtxos: 10, leftoverUtxos: 0, largeUtxoAmount: 1000n };

    const res = handleReady(new Request("http://localhost/ready"));
    expect(res.status).toBe(503);
    const body = await res.json() as { ready: boolean; readyReason: string };
    expect(body.ready).toBe(false);
    expect(body.readyReason).toBe("genesis_wallet_not_ready");
  });

  test("returns not ready when pool is empty", async () => {
    const { handleReady } = await import("./routes");
    genesisReady = true;
    poolStats = { testUtxos: 0, leftoverUtxos: 0, largeUtxoAmount: null };

    const res = handleReady(new Request("http://localhost/ready"));
    expect(res.status).toBe(503);
    const body = await res.json() as { ready: boolean; readyReason: string };
    expect(body.ready).toBe(false);
    expect(body.readyReason).toBe("utxo_pool_empty");
  });

  test("returns ready when genesis is ready and pool has funds", async () => {
    const { handleReady } = await import("./routes");
    genesisReady = true;
    poolStats = { testUtxos: 1, leftoverUtxos: 0, largeUtxoAmount: null };

    const res = handleReady(new Request("http://localhost/ready"));
    expect(res.status).toBe(200);
    const body = await res.json() as { ready: boolean; readyReason: string };
    expect(body.ready).toBe(true);
    expect(body.readyReason).toBe("ready");
  });

  test("live endpoint always returns live true", async () => {
    const { handleLive } = await import("./routes");
    const res = handleLive(new Request("http://localhost/live"));
    expect(res.status).toBe(200);
    const body = await res.json() as { live: boolean };
    expect(body.live).toBe(true);
  });
});
