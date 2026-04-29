import { describe, test, expect, mock, beforeEach } from "bun:test";
import { populateFromUtxos } from "../../src/utxo-pool.service";
import {
  PoolExhaustedError,
  UtxoStaleError,
  SplitInProgressError,
} from "../../src/errors";

// Track behavior across the two send attempts that fund.service makes
// when handling a stale UTXO (broadcast, rescan, broadcast).
let sendBehavior: "stale-then-stale" | "stale-then-ok" = "stale-then-stale";
let sendAttempts = 0;
let txCounter = 0;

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
      if (sendBehavior === "stale-then-stale") {
        throw new Error("UTXO has already been spent");
      }
      // stale-then-ok: first call throws stale, subsequent calls succeed
      if (sendAttempts === 1) {
        throw new Error("UTXO has already been spent");
      }
    }
  },
}));

mock.module("../../src/genesis.service", () => ({
  getGenesisWallet: () => ({
    async buildTxTemplate() {
      txCounter += 1;
      return {
        hash: `tx-${txCounter}`,
        outputs: [{ value: 500n }, { value: 500n }],
      };
    },
    async *getAvailableUtxos() {
      // After a stale-then-rescan, the retry needs a UTXO to attempt.
      yield { txId: "fresh-after-rescan", index: 0, value: 1000n };
    },
    async getTx() { return null; },
    on() {},
    off() {},
  }),
  getGenesisAddress: () => "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
}));

beforeEach(() => {
  sendAttempts = 0;
  txCounter = 0;
  populateFromUtxos([]);
});

describe("fund.service typed errors", () => {
  test("throws UtxoStaleError when stale-on-retry-attempt", async () => {
    sendBehavior = "stale-then-stale";
    populateFromUtxos([{ txId: "stale-utxo", index: 0, value: 1000n }]);

    const { fundAddress } = await import("../../src/fund.service");

    // First attempt throws stale → triggers rescan → retry is also stale.
    await expect(
      fundAddress("WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk", 500n),
    ).rejects.toBeInstanceOf(UtxoStaleError);

    expect(sendAttempts).toBe(2);
  });

  test("succeeds on stale-then-ok with no error surfaced", async () => {
    sendBehavior = "stale-then-ok";
    populateFromUtxos([{ txId: "stale-utxo", index: 0, value: 1000n }]);

    const { fundAddress } = await import("../../src/fund.service");

    const result = await fundAddress(
      "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
      500n,
    );
    expect(result.txId).toMatch(/^tx-/);
    expect(sendAttempts).toBe(2);
  });

  test("PoolExhaustedError surfaces unchanged when no split is running", async () => {
    populateFromUtxos([]);

    const { fundAddress } = await import("../../src/fund.service");

    await expect(
      fundAddress("WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk", 500n),
    ).rejects.toBeInstanceOf(PoolExhaustedError);
  });

  test("PoolExhaustedError is rewritten to SplitInProgressError when a split is mid-flight", async () => {
    populateFromUtxos([]);

    const fundService = await import("../../src/fund.service");
    const { __setSplitInProgressForTest } = fundService as unknown as {
      __setSplitInProgressForTest: (v: boolean) => void;
    };

    expect(typeof __setSplitInProgressForTest).toBe("function");
    __setSplitInProgressForTest(true);

    try {
      await expect(
        fundService.fundAddress(
          "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
          500n,
        ),
      ).rejects.toBeInstanceOf(SplitInProgressError);
    } finally {
      __setSplitInProgressForTest(false);
    }
  });
});
