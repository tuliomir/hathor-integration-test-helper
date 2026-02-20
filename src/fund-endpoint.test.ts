import { describe, test, expect, beforeAll, afterAll, mock } from "bun:test";
import type { Server } from "bun";
import { populateFromUtxos, getPoolStats } from "./utxo-pool.service";

// Mock genesis service to simulate a ready wallet without real node
let genesisReady = false;
const mockGenesisAddress = "WgHRBhXFmiKHQDkzyS9bYWp3GOOFakeFake";

mock.module("./genesis.service", () => ({
  initGenesisWallet: async () => {},
  isGenesisReady: () => genesisReady,
  getGenesisAddress: () => mockGenesisAddress,
  getGenesisWallet: () => {
    throw new Error("Mock wallet — cannot call wallet methods");
  },
}));

let server: Server;
let BASE_URL: string;

beforeAll(() => {
  // Populate pool with test UTXOs
  populateFromUtxos([
    { txId: "test-tx-1", index: 0, value: 1000 },
    { txId: "test-tx-2", index: 0, value: 1000 },
    { txId: "test-tx-3", index: 0, value: 1000 },
    { txId: "large-tx", index: 0, value: 500000 },
    { txId: "leftover-tx", index: 0, value: 300 },
  ]);

  genesisReady = true;

  server = Bun.serve({
    port: 0, // OS-assigned port to avoid conflicts
    routes: {
      "/status": {
        GET: () => {
          const stats = getPoolStats();
          return Response.json({
            ready: genesisReady,
            ...stats,
            genesisAddress: genesisReady ? mockGenesisAddress : null,
          });
        },
      },
      "/fund": {
        POST: async (req) => {
          if (!genesisReady) {
            return Response.json(
              { error: "Genesis wallet not ready" },
              { status: 503 }
            );
          }

          let body: { address?: string; amount?: number };
          try {
            body = await req.json();
          } catch {
            return Response.json(
              { error: "Invalid JSON body" },
              { status: 400 }
            );
          }

          const { address, amount = 1000 } = body;

          if (!address || typeof address !== "string" || address.trim() === "") {
            return Response.json(
              { error: "address is required and must be a non-empty string" },
              { status: 400 }
            );
          }

          if (typeof amount !== "number" || amount <= 0) {
            return Response.json(
              { error: "amount must be a positive number" },
              { status: 400 }
            );
          }

          // In this test we just validate the request — actual funding
          // requires a real wallet connection
          return Response.json({
            txId: "mock-tx-id",
            amount,
            utxoSource: "test",
          });
        },
      },
    },
    fetch() {
      return new Response("Not Found", { status: 404 });
    },
  });
  BASE_URL = `http://localhost:${server.port}`;
});

afterAll(() => {
  server.stop();
});

describe("GET /status", () => {
  test("returns pool stats when ready", async () => {
    const res = await fetch(`${BASE_URL}/status`);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.ready).toBe(true);
    expect(body.genesisAddress).toBe(mockGenesisAddress);
    expect(typeof body.testUtxos).toBe("number");
    expect(typeof body.leftoverUtxos).toBe("number");
  });
});

describe("POST /fund", () => {
  test("returns 400 when address missing", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amount: 100 }),
    });
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error).toContain("address is required");
  });

  test("returns 400 when address is empty string", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "", amount: 100 }),
    });
    expect(res.status).toBe(400);
  });

  test("returns 400 when amount is negative", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddr", amount: -10 }),
    });
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error).toContain("positive number");
  });

  test("returns 400 for invalid JSON", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not json",
    });
    expect(res.status).toBe(400);
  });

  test("returns success with valid address and amount", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddress123", amount: 500 }),
    });
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body).toHaveProperty("txId");
    expect(body).toHaveProperty("amount", 500);
    expect(body).toHaveProperty("utxoSource");
  });

  test("returns 503 when genesis not ready", async () => {
    genesisReady = false;
    try {
      const res = await fetch(`${BASE_URL}/fund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: "WTestAddr", amount: 100 }),
      });
      expect(res.status).toBe(503);
    } finally {
      genesisReady = true;
    }
  });
});
