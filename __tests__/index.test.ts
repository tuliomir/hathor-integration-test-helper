import { describe, test, expect } from "bun:test";
import { handleSimpleWallet, handleMultisigWallet } from "../src/routes";

describe("GET /simpleWallet", () => {
  test("returns a wallet with 24-word seed phrase", async () => {
    const response = handleSimpleWallet(new Request("http://localhost/simpleWallet"));
    expect(response.status).toBe(200);

    const wallet = await response.json() as { words: string; addresses: string[]; genTime: number };
    expect(wallet).toHaveProperty("words");
    expect(wallet.words.split(" ")).toHaveLength(24);
  });

  test("returns a wallet with 22 addresses", async () => {
    const response = handleSimpleWallet(new Request("http://localhost/simpleWallet"));
    const wallet = await response.json() as { words: string; addresses: string[]; genTime: number };

    expect(wallet).toHaveProperty("addresses");
    expect(wallet.addresses).toHaveLength(22);
  });

  test("returns testnet addresses (starting with W)", async () => {
    const response = handleSimpleWallet(new Request("http://localhost/simpleWallet"));
    const wallet = await response.json() as { words: string; addresses: string[]; genTime: number };

    for (const address of wallet.addresses) {
      expect(address).toMatch(/^W/);
    }
  });

  test("returns genTime in milliseconds", async () => {
    const response = handleSimpleWallet(new Request("http://localhost/simpleWallet"));
    const wallet = await response.json() as { words: string; addresses: string[]; genTime: number };

    expect(wallet).toHaveProperty("genTime");
    expect(typeof wallet.genTime).toBe("number");
    expect(wallet.genTime).toBeGreaterThanOrEqual(0);
  });
});

describe("GET /multisigWallet", () => {
  test("returns array of wallets for each participant", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=3&numSignatures=2"),
    );
    expect(response.status).toBe(200);

    const { wallets } = await response.json() as { wallets: Array<{ words: string; addresses: string[]; multisigDebugData: { words: string[]; total: number; numSignatures: number; pubkeys: string[] } }>; genTime: number };
    expect(wallets).toHaveLength(3);
  });

  test("each participant has unique 24-word seed", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=3&numSignatures=2"),
    );
    const { wallets } = await response.json() as { wallets: Array<{ words: string; addresses: string[]; multisigDebugData: { words: string[]; total: number; numSignatures: number; pubkeys: string[] } }>; genTime: number };

    const seeds = wallets.map((w: { words: string }) => w.words);
    const uniqueSeeds = new Set(seeds);
    expect(uniqueSeeds.size).toBe(3);

    for (const seed of seeds) {
      expect(seed.split(" ")).toHaveLength(24);
    }
  });

  test("all participants share the same 22 addresses", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=3&numSignatures=2"),
    );
    const { wallets } = await response.json() as { wallets: Array<{ words: string; addresses: string[]; multisigDebugData: { words: string[]; total: number; numSignatures: number; pubkeys: string[] } }>; genTime: number };

    const firstAddresses = wallets[0]!.addresses;
    expect(firstAddresses).toHaveLength(22);

    for (const wallet of wallets) {
      expect(wallet.addresses).toEqual(firstAddresses);
    }
  });

  test("returns multisig addresses (starting with lowercase w)", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=2&numSignatures=2"),
    );
    const { wallets } = await response.json() as { wallets: Array<{ words: string; addresses: string[]; multisigDebugData: { words: string[]; total: number; numSignatures: number; pubkeys: string[] } }>; genTime: number };

    for (const address of wallets[0]!.addresses) {
      expect(address).toMatch(/^w/);
    }
  });

  test("includes multisigDebugData with all seeds and pubkeys", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=3&numSignatures=2"),
    );
    const { wallets } = await response.json() as { wallets: Array<{ words: string; addresses: string[]; multisigDebugData: { words: string[]; total: number; numSignatures: number; pubkeys: string[] } }>; genTime: number };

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
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=2&numSignatures=2"),
    );
    const { genTime } = await response.json() as { wallets: unknown[]; genTime: number };

    expect(typeof genTime).toBe("number");
    expect(genTime).toBeGreaterThanOrEqual(0);
  });
});

describe("GET /multisigWallet validation", () => {
  test("returns 400 when missing parameters", async () => {
    const response = handleMultisigWallet(new Request("http://localhost/multisigWallet"));
    expect(response.status).toBe(400);

    const body = await response.json() as { message: string };
    expect(body.message).toContain("Missing required query parameters");
  });

  test("returns 400 when participants < 1", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=0&numSignatures=1"),
    );
    expect(response.status).toBe(400);

    const body = await response.json() as { message: string };
    expect(body.message).toBe("participants must be >= 1");
  });

  test("returns 400 when numSignatures < 1", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=2&numSignatures=0"),
    );
    expect(response.status).toBe(400);

    const body = await response.json() as { message: string };
    expect(body.message).toBe("numSignatures must be >= 1");
  });

  test("returns 400 when numSignatures > participants", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=2&numSignatures=5"),
    );
    expect(response.status).toBe(400);

    const body = await response.json() as { message: string };
    expect(body.message).toBe("numSignatures must be <= participants");
  });

  test("returns 400 for non-numeric parameters", async () => {
    const response = handleMultisigWallet(
      new Request("http://localhost/multisigWallet?participants=abc&numSignatures=2"),
    );
    expect(response.status).toBe(400);

    const body = await response.json() as { message: string };
    expect(body.message).toContain("must be valid numbers");
  });
});
