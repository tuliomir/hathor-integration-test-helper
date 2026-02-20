import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import type { Server } from "bun";

let server: Server;
let BASE_URL: string;

beforeAll(async () => {
  // Import wallet service and cache
  const { generateMultisigWallet } = await import("./src/wallet.service");
  const { getSimpleWalletFromCache } = await import("./src/wallet.cache");

  server = Bun.serve({
    port: 0, // OS-assigned port to avoid conflicts
    routes: {
      "/simpleWallet": {
        GET: () => {
          const start = performance.now();
          const wallet = getSimpleWalletFromCache();
          const genTime = performance.now() - start;
          return Response.json({ ...wallet, genTime });
        },
      },
      "/multisigWallet": {
        GET: (req) => {
          const start = performance.now();
          const url = new URL(req.url);
          const participantsParam = url.searchParams.get("participants");
          const numSignaturesParam = url.searchParams.get("numSignatures");

          if (!participantsParam || !numSignaturesParam) {
            return Response.json(
              {
                error:
                  "Missing required query parameters: participants and numSignatures",
              },
              { status: 400 }
            );
          }

          const participants = parseInt(participantsParam, 10);
          const numSignatures = parseInt(numSignaturesParam, 10);

          if (isNaN(participants) || isNaN(numSignatures)) {
            return Response.json(
              { error: "participants and numSignatures must be valid numbers" },
              { status: 400 }
            );
          }

          if (participants < 1) {
            return Response.json(
              { error: "participants must be >= 1" },
              { status: 400 }
            );
          }

          if (numSignatures < 1) {
            return Response.json(
              { error: "numSignatures must be >= 1" },
              { status: 400 }
            );
          }

          if (numSignatures > participants) {
            return Response.json(
              { error: "numSignatures must be <= participants" },
              { status: 400 }
            );
          }

          const wallets = generateMultisigWallet(participants, numSignatures);
          const genTime = performance.now() - start;
          return Response.json({ wallets, genTime });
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

describe("GET /simpleWallet", () => {
  test("returns a wallet with 24-word seed phrase", async () => {
    const response = await fetch(`${BASE_URL}/simpleWallet`);
    expect(response.status).toBe(200);

    const wallet = await response.json();
    expect(wallet).toHaveProperty("words");
    expect(wallet.words.split(" ")).toHaveLength(24);
  });

  test("returns a wallet with 22 addresses", async () => {
    const response = await fetch(`${BASE_URL}/simpleWallet`);
    const wallet = await response.json();

    expect(wallet).toHaveProperty("addresses");
    expect(wallet.addresses).toHaveLength(22);
  });

  test("returns testnet addresses (starting with W)", async () => {
    const response = await fetch(`${BASE_URL}/simpleWallet`);
    const wallet = await response.json();

    for (const address of wallet.addresses) {
      expect(address).toMatch(/^W/);
    }
  });

  test("returns genTime in milliseconds", async () => {
    const response = await fetch(`${BASE_URL}/simpleWallet`);
    const wallet = await response.json();

    expect(wallet).toHaveProperty("genTime");
    expect(typeof wallet.genTime).toBe("number");
    expect(wallet.genTime).toBeGreaterThanOrEqual(0);
  });
});

describe("GET /multisigWallet", () => {
  test("returns array of wallets for each participant", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=3&numSignatures=2`
    );
    expect(response.status).toBe(200);

    const { wallets } = await response.json();
    expect(wallets).toHaveLength(3);
  });

  test("each participant has unique 24-word seed", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=3&numSignatures=2`
    );
    const { wallets } = await response.json();

    const seeds = wallets.map((w: { words: string }) => w.words);
    const uniqueSeeds = new Set(seeds);
    expect(uniqueSeeds.size).toBe(3);

    for (const seed of seeds) {
      expect(seed.split(" ")).toHaveLength(24);
    }
  });

  test("all participants share the same 22 addresses", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=3&numSignatures=2`
    );
    const { wallets } = await response.json();

    const firstAddresses = wallets[0].addresses;
    expect(firstAddresses).toHaveLength(22);

    for (const wallet of wallets) {
      expect(wallet.addresses).toEqual(firstAddresses);
    }
  });

  test("returns multisig addresses (starting with lowercase w)", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=2&numSignatures=2`
    );
    const { wallets } = await response.json();

    for (const address of wallets[0].addresses) {
      expect(address).toMatch(/^w/);
    }
  });

  test("includes multisigDebugData with all seeds and pubkeys", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=3&numSignatures=2`
    );
    const { wallets } = await response.json();

    for (const wallet of wallets) {
      expect(wallet.multisigDebugData).toHaveProperty("words");
      expect(wallet.multisigDebugData).toHaveProperty("total", 3);
      expect(wallet.multisigDebugData).toHaveProperty("numSignatures", 2);
      expect(wallet.multisigDebugData).toHaveProperty("pubkeys");
      expect(wallet.multisigDebugData.words).toHaveLength(3);
      expect(wallet.multisigDebugData.pubkeys).toHaveLength(3);
    }
  });

  test("returns genTime in milliseconds", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=2&numSignatures=2`
    );
    const { genTime } = await response.json();

    expect(typeof genTime).toBe("number");
    expect(genTime).toBeGreaterThanOrEqual(0);
  });
});

describe("GET /multisigWallet validation", () => {
  test("returns 400 when missing parameters", async () => {
    const response = await fetch(`${BASE_URL}/multisigWallet`);
    expect(response.status).toBe(400);

    const body = await response.json();
    expect(body.error).toContain("Missing required query parameters");
  });

  test("returns 400 when participants < 1", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=0&numSignatures=1`
    );
    expect(response.status).toBe(400);

    const body = await response.json();
    expect(body.error).toBe("participants must be >= 1");
  });

  test("returns 400 when numSignatures < 1", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=2&numSignatures=0`
    );
    expect(response.status).toBe(400);

    const body = await response.json();
    expect(body.error).toBe("numSignatures must be >= 1");
  });

  test("returns 400 when numSignatures > participants", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=2&numSignatures=5`
    );
    expect(response.status).toBe(400);

    const body = await response.json();
    expect(body.error).toBe("numSignatures must be <= participants");
  });

  test("returns 400 for non-numeric parameters", async () => {
    const response = await fetch(
      `${BASE_URL}/multisigWallet?participants=abc&numSignatures=2`
    );
    expect(response.status).toBe(400);

    const body = await response.json();
    expect(body.error).toContain("must be valid numbers");
  });
});

describe("404 handling", () => {
  test("returns 404 for unknown routes", async () => {
    const response = await fetch(`${BASE_URL}/unknown`);
    expect(response.status).toBe(404);
  });
});
