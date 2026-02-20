import { describe, test, expect, beforeAll, afterAll, mock } from "bun:test";
import type { Server } from "bun";
import { JSONBigInt } from "@hathor/wallet-lib/lib/utils/bigint";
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
    { txId: "test-tx-1", index: 0, value: 1000n },
    { txId: "test-tx-2", index: 0, value: 1000n },
    { txId: "test-tx-3", index: 0, value: 1000n },
    { txId: "large-tx", index: 0, value: 500000n },
    { txId: "leftover-tx", index: 0, value: 300n },
  ]);

  genesisReady = true;

  server = Bun.serve({
    port: 0, // OS-assigned port to avoid conflicts
    routes: {
      "/status": {
        GET: () => {
          const stats = getPoolStats();
          return new Response(JSONBigInt.stringify({
            ready: genesisReady,
            ...stats,
            genesisAddress: genesisReady ? mockGenesisAddress : null,
          }), {
            headers: { "Content-Type": "application/json" },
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

          let body: { address?: string; amount?: unknown };
          try {
            body = await req.json();
          } catch {
            return Response.json(
              { error: "Invalid JSON body" },
              { status: 400 }
            );
          }

          const { address, amount: rawAmount } = body;

          if (!address || typeof address !== "string" || address.trim() === "") {
            return Response.json(
              { error: "address is required and must be a non-empty string" },
              { status: 400 }
            );
          }

          let amount: bigint;
          if (rawAmount === undefined || rawAmount === null) {
            amount = 1000n;
          } else if (typeof rawAmount === "number") {
            if (!Number.isFinite(rawAmount) || rawAmount <= 0 || !Number.isInteger(rawAmount)) {
              return Response.json(
                { error: "amount must be a positive integer" },
                { status: 400 }
              );
            }
            console.warn(`[/fund] Received numeric amount ${rawAmount}, converting to BigInt`);
            amount = BigInt(rawAmount);
          } else if (typeof rawAmount === "string") {
            const parsed = Number(rawAmount);
            if (!Number.isFinite(parsed) || parsed <= 0 || !Number.isInteger(parsed)) {
              return Response.json(
                { error: "amount must be a positive integer" },
                { status: 400 }
              );
            }
            console.warn(`[/fund] Received string amount "${rawAmount}", converting to ${parsed}`);
            amount = BigInt(parsed);
          } else {
            return Response.json(
              { error: "amount must be a positive integer" },
              { status: 400 }
            );
          }

          // In this test we just validate the request — actual funding
          // requires a real wallet connection
          return new Response(JSONBigInt.stringify({
            txId: "mock-tx-id",
            amount,
            utxoSource: "test",
          }), {
            headers: { "Content-Type": "application/json" },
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

/** Parse response body using JSONBigInt to preserve bigint values */
async function parseResponse(res: Response) {
  return JSONBigInt.parse(await res.text());
}

describe("GET /status", () => {
  test("returns pool stats when ready", async () => {
    const res = await fetch(`${BASE_URL}/status`);
    expect(res.status).toBe(200);

    const body = await parseResponse(res);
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
    expect(body.error).toContain("positive integer");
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

    const body = await parseResponse(res);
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

describe("POST /fund — forgiving amount coercion", () => {
  /** Helper: capture console.warn calls during a callback */
  async function withCapturedWarns(fn: () => Promise<void>): Promise<string[]> {
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
    try {
      await fn();
    } finally {
      console.warn = originalWarn;
    }
    return warnings;
  }

  test("accepts integer amount and warns about conversion", async () => {
    const warnings = await withCapturedWarns(async () => {
      const res = await fetch(`${BASE_URL}/fund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: "WTestAddr", amount: 500 }),
      });
      expect(res.status).toBe(200);

      const body = await parseResponse(res);
      expect(body.amount).toBe(500);
    });
    expect(warnings.some((w) => w.includes("numeric amount"))).toBe(true);
  });

  test("accepts integer-valued float (e.g. 500.0) and warns about conversion", async () => {
    const warnings = await withCapturedWarns(async () => {
      const res = await fetch(`${BASE_URL}/fund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: "WTestAddr", amount: 500.0 }),
      });
      expect(res.status).toBe(200);

      const body = await parseResponse(res);
      expect(body.amount).toBe(500);
    });
    expect(warnings.some((w) => w.includes("numeric amount"))).toBe(true);
  });

  test("accepts string amount and warns about conversion", async () => {
    const warnings = await withCapturedWarns(async () => {
      const res = await fetch(`${BASE_URL}/fund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: "WTestAddr", amount: "500" }),
      });
      expect(res.status).toBe(200);

      const body = await parseResponse(res);
      expect(body.amount).toBe(500);
    });
    expect(warnings.some((w) => w.includes("string amount"))).toBe(true);
  });

  test("rejects float amount with non-zero decimals", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddr", amount: 500.7 }),
    });
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error).toContain("positive integer");
  });

  test("rejects string float amount with non-zero decimals", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddr", amount: "750.9" }),
    });
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error).toContain("positive integer");
  });

  test("rejects non-numeric string amount", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddr", amount: "abc" }),
    });
    expect(res.status).toBe(400);
  });

  test("rejects negative string amount", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddr", amount: "-100" }),
    });
    expect(res.status).toBe(400);
  });

  test("rejects boolean amount", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddr", amount: true }),
    });
    expect(res.status).toBe(400);
  });

  test("rejects zero string amount", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddr", amount: "0" }),
    });
    expect(res.status).toBe(400);
  });

  test("uses default amount when amount is null", async () => {
    const res = await fetch(`${BASE_URL}/fund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: "WTestAddr", amount: null }),
    });
    expect(res.status).toBe(200);

    const body = await parseResponse(res);
    expect(body.amount).toBe(1000); // default UTXO_SPLIT_AMOUNT
  });
});
