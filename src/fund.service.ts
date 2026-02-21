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
    await sendTx.runFromMining();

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
  await sendTx.runFromMining();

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
 *
 * Waits 1.5s before splitting to avoid timestamp collisions: the fullnode
 * requires tx.timestamp > parent.timestamp, and the parent is typically
 * the fund transaction that just triggered this refill.
 */
function triggerBackgroundRefill(): void {
  setTimeout(() => {
    import("./utxo-pool.service").then(({ getPoolStats }) => {
      const stats = getPoolStats();
      if (stats.largeUtxoAmount && stats.largeUtxoAmount > config.UTXO_SPLIT_AMOUNT * 2n) {
        reserveUtxo(stats.largeUtxoAmount).then((utxo) => {
          splitUtxo(utxo).catch((err) =>
            console.error("[fund] Background refill failed:", err)
          );
        }).catch(() => {
          // No large UTXO available, skip refill
        });
      }
    });
  }, 1_500);
}
