import { describe, test, expect, mock, beforeEach } from "bun:test";
import { populateFromUtxos, getPoolStats } from "../../src/utxo-pool.service";

let sendAttempts = 0;

mock.module("@hathor/wallet-lib/lib/template/transaction", () => ({
  TransactionTemplateBuilder: {
    new: () => ({
      addSetVarAction() { return this; },
      addRawInput() { return this; },
      addTokenOutput() { return this; },
      addCompleteAction() { return this; },
      build() { return {}; },
    }),
  },
}));

mock.module("@hathor/wallet-lib/lib/new/sendTransaction", () => ({
  default: class MockSendTransaction {
    async runFromMining() {
      sendAttempts += 1;
      // Always throw a non-stale error
      throw new Error("transaction weight is too low");
    }
  },
}));

mock.module("../../src/genesis.service", () => ({
  getGenesisWallet: () => ({
    async buildTxTemplate() {
      return { hash: "tx-fail", outputs: [{ value: 500 }, { value: 500 }] };
    },
    async *getAvailableUtxos() {},
  }),
  getGenesisAddress: () => "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
}));

beforeEach(() => {
  sendAttempts = 0;
  populateFromUtxos([]);
});

describe("fund.service non-stale error recovery", () => {
  test("returns UTXO to pool when send fails with non-stale error", async () => {
    populateFromUtxos([
      { txId: "good-utxo", index: 0, value: 1000n },
    ]);

    const { fundAddress } = await import("../../src/fund.service");

    // Pool starts with 1 test UTXO
    expect(getPoolStats().testUtxos).toBe(1);

    await expect(
      fundAddress("WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk", 500n),
    ).rejects.toThrow("transaction weight is too low");

    // UTXO should be returned to the pool (as leftover since change routing
    // may recategorize it), not leaked
    const stats = getPoolStats();
    expect(stats.testUtxos + stats.leftoverUtxos).toBeGreaterThanOrEqual(1);

    // Should NOT have retried (non-stale errors don't trigger rescan)
    expect(sendAttempts).toBe(1);
  });
});
