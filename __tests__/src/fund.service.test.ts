import { describe, test, expect, mock, beforeEach } from "bun:test";
import { EventEmitter } from "node:events";
import { populateFromUtxos } from "../../src/utxo-pool.service";

let sendAttempts = 0;

// Mock wallet exposes the surface fund.service touches:
//   - buildTxTemplate / getAvailableUtxos for tx construction & rescan
//   - getTx + 'new-tx' event for the observation-based reservation release
const mockWalletEvents = new EventEmitter();
const mockWallet = Object.assign(mockWalletEvents, {
  async buildTxTemplate() {
    return {
      hash: `tx-${sendAttempts + 1}`,
      outputs: [{ value: 500 }, { value: 500 }],
    };
  },
  async *getAvailableUtxos() {
    yield { txId: "rescanned-utxo", index: 0, value: 1000n };
  },
  // Pretend every tx is already observed by the wallet — fund.service
  // can release reservations immediately without waiting on 'new-tx'.
  async getTx(_id: string) {
    return { id: _id };
  },
});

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

mock.module("../../src/genesis.service", () => ({
  getGenesisWallet: () => mockWallet,
  getGenesisAddress: () => "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
}));

beforeEach(() => {
  sendAttempts = 0;
});

describe("fund.service stale UTXO recovery", () => {
  test("rescans and retries once when reserved utxo is stale", async () => {
    // Seed the real pool with a UTXO that will become "stale"
    populateFromUtxos([
      { txId: "stale", index: 0, value: 1000n },
    ]);

    const { fundAddress } = await import("../../src/fund.service");

    const result = await fundAddress(
      "WjS6pizxsgNQypgYvGQ8jDB9JMS4P9nVgk",
      500n,
    );

    expect(result.txId).toBe("tx-2");
    expect(result.utxoSource).toBe("test");
    // 2 attempts: first fails (stale), rescan repopulates pool, second succeeds
    expect(sendAttempts).toBe(2);
  });
});
