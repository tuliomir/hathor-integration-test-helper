import { JSONBigInt } from "@hathor/wallet-lib/lib/utils/bigint";
import { getSimpleWalletFromCache } from "./wallet.cache";
import { generateMultisigWallet } from "./wallet.service";
import { parseFundBody } from "./parse-fund-body";
import { isGenesisReady, getGenesisAddress } from "./genesis.service";
import { fundAddress } from "./fund.service";
import { getPoolStats } from "./utxo-pool.service";

let fundSeq = 0;

export function handleSimpleWallet(req: Request): Response {
  const start = performance.now();
  const wallet = getSimpleWalletFromCache();
  const genTime = performance.now() - start;
  return Response.json({ ...wallet, genTime });
}

export function handleMultisigWallet(req: Request): Response {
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
}

export async function handleFund(req: Request): Promise<Response> {
  if (!isGenesisReady()) {
    return Response.json(
      { error: "Genesis wallet not ready" },
      { status: 503 }
    );
  }

  const parsed = await parseFundBody(req);
  if (parsed instanceof Response) {
    return parsed;
  }

  const { address, amount } = parsed;

  try {
    const result = await fundAddress(address, amount);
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
}

export function handleStatus(req: Request): Response {
  const stats = getPoolStats();
  return new Response(JSONBigInt.stringify({
    ready: isGenesisReady(),
    ...stats,
    genesisAddress: isGenesisReady() ? getGenesisAddress() : null,
  }), {
    headers: { "Content-Type": "application/json" },
  });
}
