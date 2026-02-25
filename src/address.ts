import hathorLib from "@hathor/wallet-lib";
import { config } from "./config";

const { Address, Network } = hathorLib;
const network = new Network(config.NETWORK);

export function isValidHathorAddress(address: string): boolean {
  try {
    const parsed = new Address(address, { network });
    return parsed.isValid();
  } catch {
    return false;
  }
}

