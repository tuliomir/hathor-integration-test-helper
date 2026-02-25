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

import { initializeCache } from "./src/wallet.cache";
import { config } from "./src/config";
import { initGenesisWallet, isGenesisReady, waitForUtxoUnlock } from "./src/genesis.service";
import { populateFromUtxos, getPoolStats, needsRefill } from "./src/utxo-pool.service";
import { splitUtxo } from "./src/fund.service";
import { NATIVE_TOKEN_UID } from "@hathor/wallet-lib/lib/constants";
import { handleSimpleWallet, handleMultisigWallet, handleFund, handleStatus } from "./src/routes";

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

Bun.serve({
  port: config.PORT,
  routes: {
    "/simpleWallet": { GET: handleSimpleWallet },
    "/multisigWallet": { GET: handleMultisigWallet },
    "/fund": { POST: handleFund },
    "/status": { GET: handleStatus },
  },
  fetch(req) {
    return new Response("Not Found", { status: 404 });
  },
});

console.log(
  `Hathor Integration Test Helper running on http://localhost:${config.PORT}`
);
