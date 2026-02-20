import { describe, test, expect, beforeEach } from "bun:test";
import {
  populateFromUtxos,
  reserveUtxo,
  returnChange,
  needsRefill,
  getPoolStats,
  addTestUtxos,
  setLargeUtxo,
} from "./utxo-pool.service";

// Reset pool state before each test by repopulating
function resetPool() {
  populateFromUtxos([]);
}

describe("utxo-pool.service", () => {
  beforeEach(() => {
    resetPool();
  });

  describe("populateFromUtxos", () => {
    test("categorizes test-sized UTXOs correctly", () => {
      populateFromUtxos([
        { txId: "tx1", index: 0, value: 1000n },
        { txId: "tx2", index: 0, value: 950n },
        { txId: "tx3", index: 0, value: 1050n },
      ]);

      const stats = getPoolStats();
      expect(stats.testUtxos).toBe(3);
      expect(stats.leftoverUtxos).toBe(0);
      expect(stats.largeUtxoAmount).toBeNull();
    });

    test("identifies the largest UTXO as largeUtxo", () => {
      populateFromUtxos([
        { txId: "tx1", index: 0, value: 1000n },
        { txId: "tx2", index: 0, value: 50000n },
        { txId: "tx3", index: 0, value: 20000n },
      ]);

      const stats = getPoolStats();
      expect(stats.testUtxos).toBe(1);
      expect(stats.largeUtxoAmount).toBe(50000n);
      // 20000 is not test-sized and not the largest, so it's leftover
      expect(stats.leftoverUtxos).toBe(1);
    });

    test("handles empty UTXO list", () => {
      populateFromUtxos([]);
      const stats = getPoolStats();
      expect(stats.testUtxos).toBe(0);
      expect(stats.largeUtxoAmount).toBeNull();
      expect(stats.leftoverUtxos).toBe(0);
    });

    test("single UTXO goes to largeUtxo if not test-sized", () => {
      populateFromUtxos([{ txId: "tx1", index: 0, value: 500000n }]);
      const stats = getPoolStats();
      expect(stats.testUtxos).toBe(0);
      expect(stats.largeUtxoAmount).toBe(500000n);
    });
  });

  describe("reserveUtxo", () => {
    test("dequeues from testUtxos in FIFO order", async () => {
      populateFromUtxos([
        { txId: "first", index: 0, value: 1000n },
        { txId: "second", index: 0, value: 1000n },
        { txId: "third", index: 0, value: 1000n },
      ]);

      const u1 = await reserveUtxo(500n);
      expect(u1.txId).toBe("first");

      const u2 = await reserveUtxo(500n);
      expect(u2.txId).toBe("second");

      const u3 = await reserveUtxo(500n);
      expect(u3.txId).toBe("third");
    });

    test("falls back to leftoverUtxos when testUtxos empty", async () => {
      populateFromUtxos([
        { txId: "leftover1", index: 0, value: 500n },
        { txId: "large1", index: 0, value: 50000n },
      ]);

      // 500 is not test-sized (too small), 50000 is the large UTXO
      // leftover1 should be a leftover
      const stats = getPoolStats();
      expect(stats.testUtxos).toBe(0);
      expect(stats.leftoverUtxos).toBe(1);

      const u = await reserveUtxo(400n);
      expect(u.txId).toBe("leftover1");
    });

    test("throws when no UTXOs available for small amount", async () => {
      populateFromUtxos([]);

      await expect(reserveUtxo(500n)).rejects.toThrow("No available UTXOs");
    });

    test("claims largeUtxo for large amounts", async () => {
      populateFromUtxos([
        { txId: "big", index: 0, value: 100000n },
      ]);

      const u = await reserveUtxo(50000n);
      expect(u.txId).toBe("big");
      expect(u.amount).toBe(100000n);

      // largeUtxo should now be null
      const stats = getPoolStats();
      expect(stats.largeUtxoAmount).toBeNull();
    });

    test("times out when no large UTXO available", async () => {
      populateFromUtxos([]);

      // Override timeout to be short for testing
      const originalTimeout = (await import("./config")).config.FUND_TIMEOUT_MS;
      (await import("./config")).config.FUND_TIMEOUT_MS = 50;

      try {
        await expect(reserveUtxo(50000n)).rejects.toThrow("Timed out");
      } finally {
        (await import("./config")).config.FUND_TIMEOUT_MS = originalTimeout;
      }
    });
  });

  describe("returnChange", () => {
    test("adds test-sized change back to testUtxos", () => {
      populateFromUtxos([]);

      returnChange({ txId: "change1", index: 1, amount: 1000n });
      const stats = getPoolStats();
      expect(stats.testUtxos).toBe(1);
    });

    test("sets largeUtxo when returning large change", () => {
      populateFromUtxos([]);

      returnChange({ txId: "change1", index: 1, amount: 50000n });
      const stats = getPoolStats();
      expect(stats.largeUtxoAmount).toBe(50000n);
    });

    test("pushes to leftoverUtxos for small non-test amounts", () => {
      populateFromUtxos([]);

      returnChange({ txId: "change1", index: 1, amount: 200n });
      const stats = getPoolStats();
      expect(stats.leftoverUtxos).toBe(1);
    });

    test("resolves waiter when large UTXO returned", async () => {
      populateFromUtxos([]);

      // Override timeout
      const cfg = (await import("./config")).config;
      cfg.FUND_TIMEOUT_MS = 5000;

      // Start waiting for large UTXO
      const promise = reserveUtxo(50000n);

      // Return a large UTXO after a short delay
      setTimeout(() => {
        returnChange({ txId: "returned", index: 0, amount: 100000n });
      }, 10);

      const utxo = await promise;
      expect(utxo.txId).toBe("returned");
    });
  });

  describe("needsRefill", () => {
    test("returns true when below threshold", () => {
      populateFromUtxos([]);
      expect(needsRefill()).toBe(true);
    });

    test("returns false when above threshold", () => {
      const utxos = Array.from({ length: 20 }, (_, i) => ({
        txId: `tx${i}`,
        index: 0,
        value: 1000n,
      }));
      populateFromUtxos(utxos);
      expect(needsRefill()).toBe(false);
    });
  });

  describe("addTestUtxos", () => {
    test("adds multiple UTXOs to the test pool", () => {
      populateFromUtxos([]);

      addTestUtxos([
        { txId: "split1", index: 0, amount: 1000n },
        { txId: "split1", index: 1, amount: 1000n },
        { txId: "split1", index: 2, amount: 1000n },
      ]);

      expect(getPoolStats().testUtxos).toBe(3);
    });
  });

  describe("setLargeUtxo", () => {
    test("overwrites the current largeUtxo", () => {
      populateFromUtxos([{ txId: "old", index: 0, value: 50000n }]);
      expect(getPoolStats().largeUtxoAmount).toBe(50000n);

      setLargeUtxo({ txId: "new", index: 0, amount: 100000n });
      expect(getPoolStats().largeUtxoAmount).toBe(100000n);
    });
  });
});
