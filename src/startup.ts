import { NATIVE_TOKEN_UID } from "@hathor/wallet-lib/lib/constants";
import {
  getGenesisWallet,
  initGenesisWallet,
  isGenesisReady,
  waitForUtxoUnlock,
} from "./genesis.service";
import {
  getPoolStats,
  populateFromUtxos,
  reserveUtxo,
} from "./utxo-pool.service";
import { splitUtxo } from "./fund.service";
import { config } from "./config";
import { logger } from "./logger";

/** Lifecycle phases of the funding subsystem bootstrap. */
type StartupPhase = "idle" | "initializing" | "ready" | "disabled" | "degraded";

/** Externally visible startup state exposed by GET /status. */
interface StartupState {
  phase: StartupPhase;
  lastError: string | null;
  lastUpdatedAt: string;
}

const startupState: StartupState = {
  phase: "idle",
  lastError: null,
  lastUpdatedAt: new Date().toISOString(),
};

let bootPromise: Promise<void> | null = null;

/** Transition to a new startup phase, recording the timestamp. */
function setStartupState(phase: StartupPhase, lastError: string | null): void {
  startupState.phase = phase;
  startupState.lastError = lastError;
  startupState.lastUpdatedAt = new Date().toISOString();
}

/** Return a shallow copy of the current startup state (safe to expose). */
export function getStartupState() {
  return { ...startupState };
}

/** Re-query wallet-lib for available UTXOs and repopulate the pool from scratch. */
async function refreshPoolFromWallet(): Promise<void> {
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
}

/** Attempt the first UTXO split up to maxAttempts times with exponential backoff. */
async function runInitialSplitWithRetry(maxAttempts: number): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const stats = getPoolStats();
      if (stats.largeUtxoAmount === null) {
        throw new Error("No large UTXO available for initial split");
      }

      const { utxo } = await reserveUtxo(stats.largeUtxoAmount);
      await waitForUtxoUnlock(utxo.txId);
      await splitUtxo(utxo);
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown split error";
      logger.warn({
        event: "startup.initial_split_failed",
        attempt,
        maxAttempts,
        error: message,
      });
      await refreshPoolFromWallet();

      if (attempt < maxAttempts) {
        const backoffMs = 1000 * attempt;
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }
  }

  throw new Error(`Initial split failed after ${maxAttempts} attempts`);
}

/**
 * Bootstrap genesis wallet and UTXO pool in the background.
 * Safe to call multiple times; initialization runs once.
 */
export async function bootstrapFunding(): Promise<void> {
  if (bootPromise) return bootPromise;

  bootPromise = (async () => {
    if (!config.GENESIS_SEED_WORDS) {
      setStartupState("disabled", null);
      logger.info({
        event: "startup.funding_disabled",
        reason: "GENESIS_SEED_WORDS not configured",
      });
      return;
    }

    setStartupState("initializing", null);
    logger.info({ event: "startup.begin" });

    await initGenesisWallet();
    if (!isGenesisReady()) {
      setStartupState("disabled", null);
      return;
    }

    await refreshPoolFromWallet();

    const stats = getPoolStats();
    if (stats.testUtxos === 0 && stats.largeUtxoAmount !== null) {
      logger.info({ event: "startup.initial_split_required" });
      await runInitialSplitWithRetry(3);
    }

    setStartupState("ready", null);
    logger.info({ event: "startup.ready" });
  })().catch((err) => {
    const message = err instanceof Error ? err.message : "Unknown startup error";
    setStartupState("degraded", message);
    logger.error({ event: "startup.failed", error: message });
  });

  return bootPromise;
}

