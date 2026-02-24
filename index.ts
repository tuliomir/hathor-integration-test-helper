// Replace wallet-lib's BigInt reviver for Bun/JSC compatibility.
// The original catches SyntaxError from BigInt() on floats (e.g. "1.7e10")
// but only matches V8 error messages. Bun's JSC throws "Failed to parse
// String to BigInt", which the original logs as an error and then re-throws.
// We replace the reviver entirely so the JSC case is handled silently,
// matching the V8 behavior exactly.
import { JSONBigInt } from "@hathor/wallet-lib/lib/utils/bigint";

JSONBigInt.bigIntReviver = function bunCompatibleBigIntReviver(
  _key: string,
  value: unknown,
  context: { source: string }
) {
  if (typeof value !== "number") return value;
  try {
    const bigIntValue = BigInt(context.source);
    if (bigIntValue < Number.MIN_SAFE_INTEGER || bigIntValue > Number.MAX_SAFE_INTEGER) {
      return bigIntValue;
    }
    return value;
  } catch (e) {
    if (e instanceof SyntaxError) {
      // Float or scientific notation (e.g. "1.5", "1e2") — keep as number.
      return value;
    }
    throw e;
  }
};

import { generateMultisigWallet } from "./src/wallet.service";
import { getSimpleWalletFromCache, initializeCache } from "./src/wallet.cache";
import { config } from "./src/config";
import { initGenesisWallet, isGenesisReady, getGenesisAddress, waitForUtxoUnlock } from "./src/genesis.service";
import { populateFromUtxos, getPoolStats, needsRefill } from "./src/utxo-pool.service";
import { fundAddress, splitUtxo } from "./src/fund.service";
import { NATIVE_TOKEN_UID } from "@hathor/wallet-lib/lib/constants";

// Initialize wallet cache (seed generation — always available)
initializeCache();

// Initialize genesis wallet in background (funding — only if configured)
initGenesisWallet()
  .then(async () => {
    if (!isGenesisReady()) return;

    // Scan wallet UTXOs and populate the pool
    const { getGenesisWallet } = await import("./src/genesis.service");
    const wallet = getGenesisWallet();

    const utxos: Array<{ txId: string; index: number; value: bigint }> = [];
    for await (const utxo of wallet.getAvailableUtxos({ token: NATIVE_TOKEN_UID })) {
      utxos.push({
        txId: utxo.txId,
        index: utxo.index,
        value: BigInt(utxo.value),
      });
    }

    populateFromUtxos(utxos);

    // If no test UTXOs, perform initial split.
    // Genesis reward UTXOs are height-locked: they can't be spent until
    // reward_spend_min_blocks have been mined after them. We wait for the
    // lock to expire BEFORE attempting the split, to avoid polluting the
    // full node's mempool with rejected transactions.
    const stats = getPoolStats();
    if (stats.testUtxos === 0 && stats.largeUtxoAmount !== null) {
      console.log("[startup] No test UTXOs found, performing initial split...");
      const { reserveUtxo } = await import("./src/utxo-pool.service");
      const largeUtxo = await reserveUtxo(stats.largeUtxoAmount);

      // Wait for reward lock to expire before attempting the split.
      await waitForUtxoUnlock(largeUtxo.txId);

      await splitUtxo(largeUtxo);
    }

    console.log("[startup] Genesis wallet ready, UTXO pool populated");
  })
  .catch((err) => {
    console.error("[startup] Genesis wallet initialization failed:", err);
  });

let fundSeq = 0;

Bun.serve({
  port: config.PORT,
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

        // Validation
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
    "/fund": {
      POST: async (req) => {
        if (!isGenesisReady()) {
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
          amount = config.UTXO_SPLIT_AMOUNT;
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

        try {
          const result = await fundAddress(address.trim(), amount);
          fundSeq++;
          const stats = getPoolStats();
          console.log(`[/fund] #${fundSeq} sent, ${stats.testUtxos} test UTXOs remaining (txId=${result.txId})`);
          return new Response(JSONBigInt.stringify(result), {
            headers: { "Content-Type": "application/json" },
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : "Unknown error";
          if (message.includes("No available UTXOs") || message.includes("Timed out")) {
            return Response.json({ error: message }, { status: 409 });
          }
          console.error("[/fund] Error:", err);
          return Response.json({ error: message }, { status: 500 });
        }
      },
    },
    "/status": {
      GET: () => {
        const stats = getPoolStats();
        return new Response(JSONBigInt.stringify({
          ready: isGenesisReady(),
          ...stats,
          genesisAddress: isGenesisReady() ? getGenesisAddress() : null,
        }), {
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
  fetch(req) {
    return new Response("Not Found", { status: 404 });
  },
});

console.log(
  `Hathor Integration Test Helper running on http://localhost:${config.PORT}`
);
