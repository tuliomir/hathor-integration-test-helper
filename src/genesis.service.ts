import HathorWallet from "@hathor/wallet-lib/lib/new/wallet";
import WalletConnection from "@hathor/wallet-lib/lib/new/connection";
import walletLibConfig from "@hathor/wallet-lib/lib/config";
import { TX_WEIGHT_CONSTANTS } from "@hathor/wallet-lib/lib/constants";
import Transaction from "@hathor/wallet-lib/lib/models/transaction";
import { config } from "./config";
import { logger } from "./logger";

let wallet: InstanceType<typeof HathorWallet> | null = null;
let genesisAddress: string | null = null;
let ready = false;

const SYNC_CHECK_INTERVAL = 500;

/**
 * Initialize the genesis wallet using GENESIS_SEED_WORDS.
 * Connects to the full node, starts the wallet, and waits until ready.
 */
export async function initGenesisWallet(): Promise<void> {
  if (!config.GENESIS_SEED_WORDS) {
    logger.info({
      event: "genesis.disabled",
      reason: "GENESIS_SEED_WORDS not configured",
    });
    return;
  }

  logger.info({ event: "genesis.starting" });

  walletLibConfig.setTxMiningUrl(config.TX_MINING_URL);
  logger.info({ event: "genesis.tx_mining_url", txMiningUrl: config.TX_MINING_URL });

  // On private testnets with --test-mode-tx-weight, the fullnode accepts
  // weight=1. Wallet-lib hardcodes txMinWeight=14, coefficient=1.6, k=100
  // which produces high weights that the dev-miner can't solve quickly.
  // Override all three to produce minimal weights, matching the approach
  // in wallet-lib's own integration test setup.
  if (config.TX_MIN_WEIGHT) {
    // Capture in a local const so the closure below sees a `number` rather
    // than `number | undefined` — the optional config field cannot be
    // narrowed through a function expression that re-reads it.
    const txMinWeight = config.TX_MIN_WEIGHT;
    TX_WEIGHT_CONSTANTS.txMinWeight = txMinWeight;
    TX_WEIGHT_CONSTANTS.txWeightCoefficient = 0;
    TX_WEIGHT_CONSTANTS.txMinWeightK = 0;

    // Override calculateWeight to always return the minimum weight.
    // Even with the constants zeroed, the default implementation may
    // still produce higher values in edge cases. This guarantees
    // weight=1 on private testnets with --test-mode-tx-weight.
    Transaction.prototype.calculateWeight = function () {
      return txMinWeight;
    };

    logger.info({
      event: "genesis.tx_weight_overridden",
      txMinWeight,
    });
  }

  const connection = new WalletConnection({
    network: config.NETWORK,
    servers: [config.HATHOR_NODE_URL],
  } as ConstructorParameters<typeof WalletConnection>[0]);

  wallet = new HathorWallet({
    seed: config.GENESIS_SEED_WORDS,
    connection,
    password: config.WALLET_PASSWORD,
    pinCode: config.WALLET_PIN_CODE,
  });

  await wallet.start();
  logger.info({ event: "genesis.wallet_started_waiting_sync" });

  // Poll until ready
  await new Promise<void>((resolve) => {
    const check = () => {
      if (wallet?.isReady()) {
        resolve();
      } else {
        setTimeout(check, SYNC_CHECK_INTERVAL);
      }
    };
    check();
  });

  genesisAddress = await wallet.getAddressAtIndex(0);
  ready = true;
  logger.info({ event: "genesis.ready", genesisAddress });
}

export function getGenesisWallet(): InstanceType<typeof HathorWallet> {
  if (!wallet) throw new Error("Genesis wallet not initialized");
  return wallet;
}

export function getGenesisAddress(): string {
  if (!genesisAddress) throw new Error("Genesis wallet not initialized");
  return genesisAddress;
}

export function isGenesisReady(): boolean {
  return ready;
}

/**
 * Wait until a specific UTXO's reward lock has expired.
 *
 * Block reward UTXOs in Hathor are height-locked: they can't be spent
 * until `reward_spend_min_blocks` blocks have been mined after the
 * block that contains them. The formula is:
 *
 *   locked = currentHeight < blockHeight + reward_spend_min_blocks
 *
 * On a fresh private testnet the genesis UTXO is almost always still
 * locked when the service starts. Rather than blindly attempting the
 * split (which would pollute the full node's mempool on failure), we
 * query wallet-lib's storage for the UTXO's block height and the
 * network's `reward_spend_min_blocks` setting, then poll
 * `getCurrentHeight()` until the lock expires.
 *
 * This avoids the "full validation failed" / "inputs already spent"
 * errors that occur when a failed tx lingers in the mempool.
 */
export async function waitForUtxoUnlock(txId: string): Promise<void> {
  const w = getGenesisWallet();
  const storage = w.storage;

  const rewardLock = storage.version?.reward_spend_min_blocks ?? 0;
  if (rewardLock === 0) {
    // No reward lock configured — nothing to wait for.
    return;
  }

  const tx = await storage.getTx(txId);
  const blockHeight = tx?.height;
  if (blockHeight == null) {
    // Not a block or height unknown — can't compute lock, skip.
    logger.warn({
      event: "genesis.reward_lock_unknown_block_height",
      txId,
    });
    return;
  }

  const unlockHeight = blockHeight + rewardLock + 1;
  let currentHeight = await storage.getCurrentHeight();

  if (currentHeight >= unlockHeight) {
    return; // Already unlocked.
  }

  const blocksNeeded = unlockHeight - currentHeight;
  logger.info({
    event: "genesis.reward_lock_waiting",
    txId,
    blockHeight,
    rewardLock,
    unlockHeight,
    currentHeight,
    blocksNeeded,
  });

  const timeout = 600_000; // 10 minutes safety net
  const start = Date.now();

  while (currentHeight < unlockHeight) {
    if (Date.now() - start > timeout) {
      throw new Error(
        `Timeout waiting for reward unlock (need height ${unlockHeight}, at ${currentHeight})`
      );
    }
    await new Promise((r) => setTimeout(r, 1_000));
    currentHeight = await storage.getCurrentHeight();
  }

  logger.info({
    event: "genesis.reward_lock_unlocked",
    txId,
    currentHeight,
    unlockHeight,
  });
}
