import hathorLib from "@hathor/wallet-lib";
import { config } from "./config";

const { walletUtils, addressUtils, config: hathorConfig } = hathorLib;

// Set network on import
hathorConfig.setNetwork(config.NETWORK);

export interface SimpleWallet {
  words: string;
  addresses: string[];
}

export interface MultisigDebugData {
  words: string[];
  total: number;
  numSignatures: number;
  pubkeys: string[];
}

export interface MultisigWallet {
  words: string;
  addresses: string[];
  multisigDebugData: MultisigDebugData;
}

/**
 * Generate a simple wallet with a random 24-word BIP39 seed
 * and 22 derived addresses.
 */
export function generateSimpleWallet(): SimpleWallet {
  const words = walletUtils.generateWalletWords();

  // Get xpub at the change derivation path (m/44'/280'/0'/0)
  const xpub = walletUtils.getXPubKeyFromSeed(words, {
    accountDerivationIndex: "0'/0",
    networkName: config.NETWORK,
  });

  // Derive addresses
  const addresses: string[] = [];
  for (let i = 0; i < config.ADDRESS_COUNT; i++) {
    const addressInfo = addressUtils.deriveAddressFromXPubP2PKH(
      xpub,
      i,
      config.NETWORK
    );
    addresses.push(addressInfo.base58);
  }

  return { words, addresses };
}

/**
 * Generate a complete multisig wallet set with N participants
 * requiring M signatures.
 */
export function generateMultisigWallet(
  participants: number,
  numSignatures: number
): MultisigWallet[] {
  // Generate seeds for all participants
  const allWords: string[] = [];
  const pubkeys: string[] = [];

  for (let i = 0; i < participants; i++) {
    const words = walletUtils.generateWalletWords();
    allWords.push(words);

    // Get multisig xpub for this participant
    const xpub = walletUtils.getMultiSigXPubFromWords(words, {
      networkName: config.NETWORK,
    });
    pubkeys.push(xpub);
  }

  // Sort pubkeys for deterministic address derivation
  const sortedPubkeys = [...pubkeys].sort();

  // Multisig data structure required by the library
  const multisigData = {
    pubkeys: sortedPubkeys,
    numSignatures,
  };

  // Derive shared multisig addresses
  const sharedAddresses: string[] = [];
  for (let i = 0; i < config.ADDRESS_COUNT; i++) {
    const addressInfo = addressUtils.deriveAddressFromDataP2SH(
      multisigData,
      i,
      config.NETWORK
    );
    sharedAddresses.push(addressInfo.base58);
  }

  // Create wallet objects for each participant
  const wallets: MultisigWallet[] = allWords.map((words) => ({
    words,
    addresses: sharedAddresses,
    multisigDebugData: {
      words: allWords,
      total: participants,
      numSignatures,
      pubkeys: sortedPubkeys,
    },
  }));

  return wallets;
}
