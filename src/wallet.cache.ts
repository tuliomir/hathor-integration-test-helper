import { generateSimpleWallet, type SimpleWallet } from "./wallet.service";
import { config } from "./config";
import { logger } from "./logger";

/** Cache of pre-generated simple wallets */
const simpleWalletCache: SimpleWallet[] = [];

/** Flag to prevent concurrent refills */
let isRefilling = false;

/**
 * Fill the cache up to the configured size.
 * Runs synchronously on startup, then asynchronously for refills.
 */
function fillCache(): void {
  while (simpleWalletCache.length < config.SIMPLE_WALLET_CACHE_SIZE) {
    simpleWalletCache.push(generateSimpleWallet());
  }
}

/**
 * Refill cache in the background using setImmediate to avoid blocking.
 */
function refillCacheAsync(): void {
  if (isRefilling) return;
  if (simpleWalletCache.length >= config.SIMPLE_WALLET_CACHE_SIZE) return;

  isRefilling = true;

  const refillOne = () => {
    if (simpleWalletCache.length < config.SIMPLE_WALLET_CACHE_SIZE) {
      simpleWalletCache.push(generateSimpleWallet());
      setImmediate(refillOne);
    } else {
      isRefilling = false;
    }
  };

  setImmediate(refillOne);
}

/**
 * Get a pre-generated wallet from cache, or generate one if cache is empty.
 * Triggers background refill when cache is consumed.
 */
export function getSimpleWalletFromCache(): SimpleWallet {
  const wallet = simpleWalletCache.shift();

  // Trigger async refill
  refillCacheAsync();

  if (wallet) {
    return wallet;
  }

  // Cache empty, generate on-demand
  return generateSimpleWallet();
}

/**
 * Get current cache size (useful for monitoring)
 */
export function getCacheSize(): number {
  return simpleWalletCache.length;
}

/**
 * Initialize the cache on startup
 */
export function initializeCache(): void {
  logger.info({
    event: "wallet_cache.initializing",
    size: config.SIMPLE_WALLET_CACHE_SIZE,
  });
  const start = performance.now();
  fillCache();
  const elapsed = (performance.now() - start).toFixed(2);
  logger.info({
    event: "wallet_cache.ready",
    size: simpleWalletCache.length,
    elapsedMs: Number(elapsed),
  });
}
