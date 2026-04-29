import { JSONBigInt } from "@hathor/wallet-lib/lib/utils/bigint";
import { getSimpleWalletFromCache } from "./wallet.cache";
import { generateMultisigWallet } from "./wallet.service";
import { parseFundBody } from "./parse-fund-body";
import { isGenesisReady, getGenesisAddress } from "./genesis.service";
import { fundAddress } from "./fund.service";
import { getPoolStats } from "./utxo-pool.service";
import { config } from "./config";
import { jsonError, jsonErrorFromService } from "./http";
import { logger } from "./logger";
import { getMetricsSnapshot, recordFundSuccess } from "./metrics";
import { getStartupState } from "./startup";
import { getFundingLifecycleState } from "./fund.service";
import { ServiceError, ServiceNotReadyError, InvalidRequestError } from "./errors";

let fundSeq = 0;

/** GET /simpleWallet — return a pre-cached BIP39 wallet with 22 derived addresses. */
export function handleSimpleWallet(req: Request): Response {
  const start = performance.now();
  const wallet = getSimpleWalletFromCache();
  const genTime = performance.now() - start;
  return Response.json({ ...wallet, genTime });
}

/** GET /multisigWallet — generate N-of-M multisig wallets from query params. */
export function handleMultisigWallet(req: Request): Response {
  const start = performance.now();
  const url = new URL(req.url);
  const participantsParam = url.searchParams.get("participants");
  const numSignaturesParam = url.searchParams.get("numSignatures");

  if (!participantsParam || !numSignaturesParam) {
    return jsonErrorFromService(
      new InvalidRequestError(
        "Missing required query parameters: participants and numSignatures",
      ),
    );
  }

  const participants = parseInt(participantsParam, 10);
  const numSignatures = parseInt(numSignaturesParam, 10);

  if (isNaN(participants) || isNaN(numSignatures)) {
    return jsonErrorFromService(
      new InvalidRequestError(
        "participants and numSignatures must be valid numbers",
      ),
    );
  }

  if (participants < 1) {
    return jsonErrorFromService(
      new InvalidRequestError("participants must be >= 1"),
    );
  }

  if (numSignatures < 1) {
    return jsonErrorFromService(
      new InvalidRequestError("numSignatures must be >= 1"),
    );
  }

  if (numSignatures > participants) {
    return jsonErrorFromService(
      new InvalidRequestError("numSignatures must be <= participants"),
    );
  }

  const wallets = generateMultisigWallet(participants, numSignatures);
  const genTime = performance.now() - start;
  return Response.json({ wallets, genTime });
}

/** POST /fund — reserve a UTXO and send funds to the requested address. */
export async function handleFund(req: Request): Promise<Response> {
  if (!isGenesisReady()) {
    return jsonErrorFromService(new ServiceNotReadyError());
  }

  const parsed = await parseFundBody(req);
  if (parsed instanceof Response) {
    return parsed;
  }

  const { address, amount } = parsed;

  try {
    const result = await fundAddress(address, amount);
    fundSeq++;
    recordFundSuccess();
    const stats = getPoolStats();
    logger.info({
      event: "fund.sent",
      seq: fundSeq,
      txId: result.txId,
      testUtxos: stats.testUtxos,
      utxoSource: result.utxoSource,
      amount: result.amount.toString(),
    });
    return new Response(JSONBigInt.stringify(result), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    if (err instanceof ServiceError) {
      // RFC's six documented error codes are surfaced via their descriptors.
      return jsonErrorFromService(err);
    }
    const message = err instanceof Error ? err.message : "Unknown error";
    logger.error({ event: "fund.failed", error: message });
    return jsonError(500, "INTERNAL_ERROR", message, false);
  }
}

/** Compute readiness based on genesis wallet state and UTXO pool availability. */
function getReadiness() {
  const stats = getPoolStats();

  if (!config.GENESIS_SEED_WORDS) {
    return {
      ready: true,
      readyReason: "funding_disabled_no_genesis_seed",
      stats,
    };
  }

  if (!isGenesisReady()) {
    return {
      ready: false,
      readyReason: "genesis_wallet_not_ready",
      stats,
    };
  }

  if (stats.testUtxos === 0 && stats.largeUtxoAmount === null) {
    return {
      ready: false,
      readyReason: "utxo_pool_empty",
      stats,
    };
  }

  return {
    ready: true,
    readyReason: "ready",
    stats,
  };
}

/** GET /status — full operational status: pool stats, startup phase, funding lifecycle. */
export function handleStatus(req: Request): Response {
  const readiness = getReadiness();
  const startup = getStartupState();
  const funding = getFundingLifecycleState();

  return new Response(JSONBigInt.stringify({
    ready: readiness.ready,
    readyReason: readiness.readyReason,
    ...readiness.stats,
    genesisAddress: isGenesisReady() ? getGenesisAddress() : null,
    startup,
    funding,
  }), {
    headers: { "Content-Type": "application/json" },
  });
}

/** GET /live — liveness probe (always 200). */
export function handleLive(_req: Request): Response {
  return Response.json({ live: true });
}

/** GET /ready — readiness probe (200 when ready, 503 otherwise). */
export function handleReady(_req: Request): Response {
  const readiness = getReadiness();
  const status = readiness.ready ? 200 : 503;
  return new Response(
    JSONBigInt.stringify({
      ready: readiness.ready,
      readyReason: readiness.readyReason,
      ...readiness.stats,
    }),
    {
      status,
      headers: { "Content-Type": "application/json" },
    },
  );
}

/** GET /metrics — JSON snapshot of request counts, latencies, and pool operations. */
export function handleMetrics(_req: Request): Response {
  return Response.json(getMetricsSnapshot());
}
