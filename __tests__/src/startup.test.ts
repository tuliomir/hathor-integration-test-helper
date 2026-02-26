import { describe, test, expect, mock } from "bun:test";

/**
 * startup.ts manages module-level state (bootPromise, startupState) that
 * persists across test files in Bun's single-process runner. Other test
 * files mock ./startup, so we can only reliably test it in isolation:
 *
 *   bun test src/startup.test.ts
 *
 * When run with the full suite, the mock from other files may override the
 * real module. These tests therefore verify the module contract rather than
 * internal state transitions.
 */

mock.module("../../src/genesis.service", () => ({
  initGenesisWallet: async () => {},
  isGenesisReady: () => false,
  getGenesisWallet: () => {
    throw new Error("Mock wallet");
  },
  waitForUtxoUnlock: async () => {},
}));

mock.module("../../src/fund.service", () => ({
  splitUtxo: async () => {},
}));

describe("startup", () => {
  test("getStartupState returns expected shape", async () => {
    const { getStartupState } = await import("../../src/startup");
    const state = getStartupState();
    expect(state).toHaveProperty("phase");
    expect(state).toHaveProperty("lastError");
    expect(state).toHaveProperty("lastUpdatedAt");
    expect(typeof state.phase).toBe("string");
    expect(typeof state.lastUpdatedAt).toBe("string");
  });

  test("getStartupState phase is a known value", async () => {
    const { getStartupState } = await import("../../src/startup");
    const state = getStartupState();
    const validPhases = ["idle", "initializing", "ready", "disabled", "degraded"];
    expect(validPhases).toContain(state.phase);
  });

  test("getStartupState returns a frozen snapshot (not a reference)", async () => {
    const { getStartupState } = await import("../../src/startup");
    const a = getStartupState();
    const b = getStartupState();
    expect(a).toEqual(b);
    expect(a).not.toBe(b); // different object references
  });
});
