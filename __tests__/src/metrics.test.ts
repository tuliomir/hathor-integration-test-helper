import { describe, test, expect } from "bun:test";
import {
  recordHttpRequest,
  recordFundSuccess,
  recordSplit,
  recordRescan,
  getMetricsSnapshot,
} from "../../src/metrics";

describe("metrics", () => {
  test("recordHttpRequest tracks requests, errors, and latency", () => {
    recordHttpRequest("/fund", 200, 50);
    recordHttpRequest("/fund", 200, 30);
    recordHttpRequest("/fund", 500, 100);

    // Metrics are global counters that accumulate across tests in the same
    // process, so we use >= rather than exact values here.
    const snap = getMetricsSnapshot();
    const fund = snap.routes["/fund"]!;
    expect(fund.requests).toBeGreaterThanOrEqual(3);
    expect(fund.errors).toBeGreaterThanOrEqual(1);
    expect(fund.avgLatencyMs).toBeGreaterThan(0);
  });

  test("recordFundSuccess increments fund counter", () => {
    const before = getMetricsSnapshot().fundCount;
    recordFundSuccess();
    recordFundSuccess();
    expect(getMetricsSnapshot().fundCount).toBe(before + 2);
  });

  test("recordSplit tracks successes and failures separately", () => {
    const before = getMetricsSnapshot();
    recordSplit(true);
    recordSplit(false);
    const after = getMetricsSnapshot();
    expect(after.splitCount).toBe(before.splitCount + 1);
    expect(after.splitFailures).toBe(before.splitFailures + 1);
  });

  test("recordRescan increments rescan counter", () => {
    const before = getMetricsSnapshot().staleUtxoRescans;
    recordRescan();
    expect(getMetricsSnapshot().staleUtxoRescans).toBe(before + 1);
  });

  test("getMetricsSnapshot returns expected shape", () => {
    const snap = getMetricsSnapshot();
    expect(snap).toHaveProperty("routes");
    expect(snap).toHaveProperty("fundCount");
    expect(snap).toHaveProperty("staleUtxoRescans");
    expect(snap).toHaveProperty("splitCount");
    expect(snap).toHaveProperty("splitFailures");
    expect(typeof snap.fundCount).toBe("number");
  });
});
