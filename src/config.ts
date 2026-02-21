/**
 * Configuration for the Hathor Integration Test Helper
 */

export const config = {
  /** Number of simple wallets to pre-generate and keep in cache */
  SIMPLE_WALLET_CACHE_SIZE: parseInt(process.env.SIMPLE_WALLET_CACHE_SIZE || "10", 10),

  /** Server port */
  PORT: parseInt(process.env.PORT || "3020", 10),

  /** Network to use for address generation */
  NETWORK: "testnet" as const,

  /** Number of addresses to derive per wallet */
  ADDRESS_COUNT: 22,

  // --- Genesis wallet & UTXO pool ---

  /** 24-word BIP39 seed for the genesis (funding) wallet */
  GENESIS_SEED_WORDS: process.env.GENESIS_SEED_WORDS as string | undefined,

  /** Full node URL (wallet-lib Connection server) */
  HATHOR_NODE_URL: process.env.HATHOR_NODE_URL || "http://localhost:8083/v1a/",

  /** TX mining service URL for wallet-lib to delegate PoW */
  TX_MINING_URL: process.env.TX_MINING_URL || "http://localhost:8035/",

  /** Override wallet-lib's hardcoded txMinWeight (14) for private testnets */
  TX_MIN_WEIGHT: process.env.TX_MIN_WEIGHT ? parseInt(process.env.TX_MIN_WEIGHT, 10) : undefined,

  /** HTR amount per test UTXO (integer, no decimals) */
  UTXO_SPLIT_AMOUNT: BigInt(process.env.UTXO_SPLIT_AMOUNT || "1000"),

  /** Number of test UTXOs per split batch (max 254 outputs minus change) */
  UTXO_SPLIT_COUNT: parseInt(process.env.UTXO_SPLIT_COUNT || "100", 10),

  /** Trigger refill when testUtxos pool drops below this count */
  REFILL_THRESHOLD: parseInt(process.env.REFILL_THRESHOLD || "10", 10),

  /** Timeout in ms for queued large-UTXO requests */
  FUND_TIMEOUT_MS: parseInt(process.env.FUND_TIMEOUT_MS || "30000", 10),

  /** Password for wallet-lib storage encryption */
  WALLET_PASSWORD: process.env.WALLET_PASSWORD || "test-password",

  /** PIN code for signing transactions */
  WALLET_PIN_CODE: process.env.WALLET_PIN_CODE || "123456",
};
