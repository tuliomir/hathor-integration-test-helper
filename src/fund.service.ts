import { TransactionTemplateBuilder } from "@hathor/wallet-lib/lib/template/transaction";
import SendTransaction from "@hathor/wallet-lib/lib/new/sendTransaction";
import { getGenesisWallet, getGenesisAddress } from "./genesis.service";
import {
  addTestUtxos,
  setLargeUtxo,
  returnChange,
  needsRefill,
  reserveUtxo,
  type Utxo,
} from "./utxo-pool.service";
import { config } from "./config";

/**
 * Mine and push a transaction locally, bypassing the tx-mining-service.
 *
 * On a private testnet with --test-mode-tx-weight, the fullnode accepts
 * transactions with weight=1. This avoids the race condition where the
 * external tx-mining-service assigns parents from recently-mined blocks
 * that haven't been fully committed to the fullnode's storage yet.
 *
 * Steps:
 * 1. Fetch valid parents from the fullnode's /tx_parents endpoint
 * 2. Set timestamp, weight=1, nonce=0
 * 3. Compute the transaction hash
 * 4. Push directly to the fullnode via /push_tx
 */
async function mineAndPushLocally(sendTx: InstanceType<typeof SendTransaction>): Promise<void> {
  const tx = sendTx.transaction!;
  const nodeUrl = config.HATHOR_NODE_URL;

  // 1. Get valid parents from the fullnode
  const parentsRes = await fetch(`${nodeUrl}tx_parents`);
  const parentsData = await parentsRes.json() as { success: boolean; tx_parents: string[] };
  if (!parentsData.success || !parentsData.tx_parents?.length) {
    throw new Error(`Failed to get tx_parents: ${JSON.stringify(parentsData)}`);
  }

  tx.parents = parentsData.tx_parents;
  tx.timestamp = Math.floor(Date.now() / 1000);
  tx.weight = 1;

  // 2. Solve PoW: hash must be < 2^(256 - weight) = 2^255
  //    With weight=1, ~50% of nonces pass on the first try.
  const target = 2n ** 255n;
  for (let nonce = 0; nonce < 1000; nonce++) {
    tx.nonce = nonce;
    tx.updateHash();
    const hashInt = BigInt("0x" + tx.hash!);
    if (hashInt < target) break;
  }

  // 3. Push to fullnode
  const txHex = tx.toHex();
  const pushRes = await fetch(`${nodeUrl}push_tx`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ hex_tx: txHex }),
  });
  const pushData = await pushRes.json() as { success: boolean; message?: string };
  if (!pushData.success) {
    throw new Error(pushData.message || "push_tx failed");
  }
}

let splitInProgress = false;

/**
 * Split a large UTXO into many test-sized UTXOs.
 * Used at startup and whenever the pool runs low.
 *
 * Input:  1 large UTXO
 * Output: N × {genesisAddr, UTXO_SPLIT_AMOUNT} + 1 × {genesisAddr, change}
 */
export async function splitUtxo(utxo: Utxo): Promise<void> {
  if (splitInProgress) {
    console.log("[fund] Split already in progress, skipping");
    return;
  }
  splitInProgress = true;

  try {
    const wallet = getGenesisWallet();
    const genesisAddr = getGenesisAddress();
    const splitAmount = config.UTXO_SPLIT_AMOUNT;

    // Calculate how many test UTXOs we can create
    const maxOutputs = Math.min(
      config.UTXO_SPLIT_COUNT,
      Number(utxo.amount / splitAmount) - 1 // Reserve room for change
    );

    if (maxOutputs < 1) {
      console.log("[fund] UTXO too small to split");
      // Return it as a leftover
      returnChange(utxo);
      return;
    }

    console.log(`[fund] Splitting UTXO ${utxo.txId}:${utxo.index} (${utxo.amount}) into ${maxOutputs} × ${splitAmount}`);

    const builder = TransactionTemplateBuilder.new()
      .addSetVarAction({ name: "addr", value: genesisAddr })
      .addRawInput({ txId: utxo.txId, index: utxo.index });

    for (let i = 0; i < maxOutputs; i++) {
      builder.addTokenOutput({
        address: "{addr}",
        amount: splitAmount,
      });
    }

    builder.addCompleteAction({
      changeAddress: "{addr}",
      skipSelection: true,
    });

    const template = builder.build();
    const tx = await wallet.buildTxTemplate(template, {
      signTx: true,
      pinCode: config.WALLET_PIN_CODE,
    });

    const sendTx = new SendTransaction({
      storage: wallet.storage,
      transaction: tx,
    });
    await mineAndPushLocally(sendTx);

    const txId = tx.hash!;
    console.log(`[fund] Split tx: ${txId}`);

    // Collect test UTXOs from outputs 0..(maxOutputs-1)
    const newTestUtxos: Utxo[] = [];
    for (let i = 0; i < maxOutputs; i++) {
      newTestUtxos.push({
        txId,
        index: i,
        amount: splitAmount,
      });
    }
    addTestUtxos(newTestUtxos);

    // Change output is the last one (if it exists)
    if (tx.outputs.length > maxOutputs) {
      const changeOutput = tx.outputs[maxOutputs]!;
      const changeAmount = BigInt(changeOutput.value);
      if (changeAmount > 0n) {
        setLargeUtxo({ txId, index: maxOutputs, amount: changeAmount });
      }
    }

    console.log(`[fund] Split complete: ${newTestUtxos.length} test UTXOs created`);
  } finally {
    splitInProgress = false;
  }
}

export type UtxoSource = "test" | "large" | "leftover";

export interface FundResult {
  txId: string;
  amount: bigint;
  utxoSource: UtxoSource;
}

/**
 * Fund a test address by reserving a UTXO and sending a transaction.
 */
export async function fundAddress(
  address: string,
  amount: bigint
): Promise<FundResult> {
  const utxo = await reserveUtxo(amount);

  // Determine source for response metadata
  const utxoSource: UtxoSource =
    utxo.amount > config.UTXO_SPLIT_AMOUNT * 11n / 10n
      ? "large"
      : utxo.amount >= config.UTXO_SPLIT_AMOUNT * 9n / 10n
        ? "test"
        : "leftover";

  const wallet = getGenesisWallet();
  const genesisAddr = getGenesisAddress();

  const builder = TransactionTemplateBuilder.new()
    .addSetVarAction({ name: "recipient", value: address })
    .addSetVarAction({ name: "change", value: genesisAddr })
    .addRawInput({ txId: utxo.txId, index: utxo.index })
    .addTokenOutput({
      address: "{recipient}",
      amount,
    })
    .addCompleteAction({
      changeAddress: "{change}",
      skipSelection: true,
    });

  const template = builder.build();
  const tx = await wallet.buildTxTemplate(template, {
    signTx: true,
    pinCode: config.WALLET_PIN_CODE,
  });

  const sendTx = new SendTransaction({
    storage: wallet.storage,
    transaction: tx,
  });
  await mineAndPushLocally(sendTx);

  const txId = tx.hash!;

  // Return change UTXO to pool (output at index 1 if it exists)
  if (tx.outputs.length > 1) {
    const changeOutput = tx.outputs[1]!;
    const changeAmount = BigInt(changeOutput.value);
    if (changeAmount > 0n) {
      returnChange({ txId, index: 1, amount: changeAmount });
    }
  }

  // Auto-refill if pool is running low
  if (needsRefill()) {
    triggerBackgroundRefill();
  }

  return { txId, amount, utxoSource };
}

/**
 * Trigger a background split refill (non-blocking).
 */
function triggerBackgroundRefill(): void {
  // Import dynamically to get current largeUtxo
  import("./utxo-pool.service").then(({ getPoolStats }) => {
    const stats = getPoolStats();
    if (stats.largeUtxoAmount && stats.largeUtxoAmount > config.UTXO_SPLIT_AMOUNT * 2n) {
      // Re-reserve the large UTXO for splitting
      reserveUtxo(stats.largeUtxoAmount).then((utxo) => {
        splitUtxo(utxo).catch((err) =>
          console.error("[fund] Background refill failed:", err)
        );
      }).catch(() => {
        // No large UTXO available, skip refill
      });
    }
  });
}
