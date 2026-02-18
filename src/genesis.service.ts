import HathorWallet from "@hathor/wallet-lib/lib/new/wallet";
import WalletConnection from "@hathor/wallet-lib/lib/new/connection";
import { config } from "./config";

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
    console.log("[genesis] GENESIS_SEED_WORDS not set — /fund routes disabled");
    return;
  }

  console.log("[genesis] Starting genesis wallet...");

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
  console.log("[genesis] Wallet started, waiting for sync...");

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
  console.log(`[genesis] Ready — address[0]: ${genesisAddress}`);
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
