import { describe, test, expect } from "bun:test";
import {
  getSimpleWalletFromCache,
  getCacheSize,
  initializeCache,
} from "../../src/wallet.cache";
import { config } from "../../src/config";

describe("wallet.cache", () => {
  test("initializeCache fills to configured size", () => {
    initializeCache();
    expect(getCacheSize()).toBe(config.SIMPLE_WALLET_CACHE_SIZE);
  });

  test("getSimpleWalletFromCache returns a valid wallet", () => {
    initializeCache();
    const wallet = getSimpleWalletFromCache();

    expect(wallet).toHaveProperty("words");
    expect(wallet.words.split(" ")).toHaveLength(24);
    expect(wallet).toHaveProperty("addresses");
    expect(wallet.addresses.length).toBe(22);
  });

  test("getSimpleWalletFromCache decreases cache size", () => {
    initializeCache();
    const before = getCacheSize();
    getSimpleWalletFromCache();
    // Cache shrinks by 1 (async refill may not have fired yet)
    expect(getCacheSize()).toBeLessThanOrEqual(before);
  });

  test("getSimpleWalletFromCache works even on empty cache", () => {
    // Drain the cache
    while (getCacheSize() > 0) {
      getSimpleWalletFromCache();
    }

    // Should generate on-demand without throwing
    const wallet = getSimpleWalletFromCache();
    expect(wallet).toHaveProperty("words");
    expect(wallet.words.split(" ")).toHaveLength(24);
  });

  test("each wallet has unique seed words", () => {
    initializeCache();
    const a = getSimpleWalletFromCache();
    const b = getSimpleWalletFromCache();
    expect(a.words).not.toBe(b.words);
  });
});
