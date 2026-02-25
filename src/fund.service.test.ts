import { describe, test, expect, mock, beforeEach } from "bun:test";

let sendAttempts = 0;
let reserveAttempts = 0;
let rescanPopulateCalls = 0;

const mockWallet = {
  async buildTxTemplate() {
    return {
      hash: `tx-${sendAttempts + 1}`,
      outputs: [{ value: 500 }, { value: 500 }],
    };
  },
  async *getAvailableUtxos() {
    yield { txId: "rescanned-utxo", index: 0, value: 1000 };
  },
};

mock.module("@hathor/wallet-lib/lib/template/transaction", () => ({
  TransactionTemplateBuilder: {
    new: () => {
      const state = {
        txId: "",
        index: 0,
      };
      return {
        addSetVarAction() {
          return this;
        },
        addRawInput(input: { txId: string; index: number }) {
          state.txId = input.txId;
          state.index = input.index;
          return this;
        },
        addTokenOutput() {
          return this;
        },
        addCompleteAction() {
          return this;
        },
        build() {
          return state;
        },
      };
    },
  },
}));

mock.module("@hathor/wallet-lib/lib/new/sendTransaction", () => ({
  default: class MockSendTransaction {
    async runFromMining() {
      sendAttempts += 1;
      if (sendAttempts === 1) {
        throw new Error("input already been spent");
      }
    }
  },
}));

mock.module("./genesis.service", () => ({
  getGenesisWallet: () => mockWallet,
  getGenesisAddress: () => "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
}));

mock.module("./utxo-pool.service", () => ({
  addTestUtxos: () => {},
  setLargeUtxo: () => {},
  returnChange: () => {},
  needsRefill: () => false,
  reserveUtxo: async () => {
    reserveAttempts += 1;
    if (reserveAttempts === 1) {
      return {
        utxo: { txId: "stale", index: 0, amount: 1000n },
        source: "test",
      };
    }
    return {
      utxo: { txId: "fresh", index: 1, amount: 1000n },
      source: "test",
    };
  },
  populateFromUtxos: () => {
    rescanPopulateCalls += 1;
  },
  getPoolStats: () => ({
    testUtxos: 1,
    leftoverUtxos: 0,
    largeUtxoAmount: null,
  }),
}));

beforeEach(() => {
  sendAttempts = 0;
  reserveAttempts = 0;
  rescanPopulateCalls = 0;
});

describe("fund.service stale UTXO recovery", () => {
  test("rescans and retries once when reserved utxo is stale", async () => {
    const { fundAddress } = await import("./fund.service");

    const result = await fundAddress(
      "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
      500n,
    );

    expect(result.txId).toBe("tx-2");
    expect(result.utxoSource).toBe("test");
    expect(sendAttempts).toBe(2);
    expect(reserveAttempts).toBe(2);
    expect(rescanPopulateCalls).toBe(1);
  });
});

