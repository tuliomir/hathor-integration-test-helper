# API Reference

Base URL: `http://localhost:3020` (configurable via `PORT` env var).

All responses are JSON with `Content-Type: application/json`.

---

## GET /simpleWallet

Generate a new simple (P2PKH) wallet with a random 24-word BIP39 seed
and 22 pre-derived testnet addresses.

### Request

No parameters.

### Response 200

```json
{
  "words": "abandon abandon abandon ... about",
  "addresses": [
    "WYBwT3xLpDnHNtYZPx...",
    "WZ3rUqhE7tFGq9ePx..."
  ],
  "genTime": 12.34
}
```

| Field       | Type       | Description                                          |
|-------------|------------|------------------------------------------------------|
| `words`     | `string`   | 24-word BIP39 mnemonic seed phrase                   |
| `addresses` | `string[]` | 22 derived P2PKH addresses (testnet, start with `W`) |
| `genTime`   | `number`   | Generation time in milliseconds                      |

### TypeScript type

```ts
interface SimpleWalletResponse {
  words: string;
  addresses: string[];
  genTime: number;
}
```

### Example

```ts
const res = await fetch("http://localhost:3020/simpleWallet");
const wallet: SimpleWalletResponse = await res.json();
// wallet.words → "abandon abandon ..."
// wallet.addresses[0] → first address to use for funding
```

---

## GET /multisigWallet

Generate N-of-M multisig wallets. Returns one wallet object per
participant, all sharing the same derived P2SH addresses.

### Request

Query parameters (both required):

| Param           | Type     | Constraints           |
|-----------------|----------|-----------------------|
| `participants`  | `number` | >= 1, total signers   |
| `numSignatures` | `number` | >= 1, <= participants |

### Response 200

```json
{
  "wallets": [
    {
      "words": "seed phrase for participant 1...",
      "addresses": ["wMultisigAddr1...", "wMultisigAddr2..."],
      "multisigDebugData": {
        "words": ["seed1...", "seed2..."],
        "total": 2,
        "numSignatures": 2,
        "pubkeys": ["xpub1...", "xpub2..."]
      }
    }
  ],
  "genTime": 45.67
}
```

| Field                         | Type               | Description                               |
|-------------------------------|--------------------|-------------------------------------------|
| `wallets`                     | `MultisigWallet[]` | One per participant                       |
| `wallets[].words`             | `string`           | This participant's seed                   |
| `wallets[].addresses`         | `string[]`         | 22 shared P2SH addresses (start with `w`) |
| `wallets[].multisigDebugData` | `object`           | All seeds, pubkeys, config                |
| `genTime`                     | `number`           | Generation time in milliseconds           |

### Response 400

```json
{ "error": "Missing required query parameters: participants and numSignatures" }
{ "error": "participants and numSignatures must be valid numbers" }
{ "error": "participants must be >= 1" }
{ "error": "numSignatures must be >= 1" }
{ "error": "numSignatures must be <= participants" }
```

### Example

```ts
const res = await fetch(
  "http://localhost:3020/multisigWallet?participants=3&numSignatures=2"
);
const data = await res.json();
// data.wallets.length === 3 (one per participant)
// All share the same addresses
```

---

## POST /fund

Send HTR from the genesis wallet's UTXO pool to a test wallet address.
Each call atomically reserves one UTXO, so parallel calls never
conflict.

### Request

```json
{
  "address": "WYBwT3xLpDnHNtYZPx...",
  "amount": 1000
}
```

| Field     | Type     | Default | Description                        |
|-----------|----------|---------|------------------------------------|
| `address` | `string` | —       | **Required.** Destination address  |
| `amount`  | `number` | `1000`  | HTR to send (integer, no decimals) |

### Response 200

```json
{
  "txId": "00000abc123...",
  "amount": 1000,
  "utxoSource": "test"
}
```

| Field        | Type                              | Description                              |
|--------------|-----------------------------------|------------------------------------------|
| `txId`       | `string`                          | Transaction hash (on the Hathor network) |
| `amount`     | `number`                          | HTR amount sent                          |
| `utxoSource` | `"test" \| "large" \| "leftover"` | Which pool bucket the UTXO came from     |

### UTXO source types

| Source     | Meaning                                                      |
|------------|--------------------------------------------------------------|
| `test`     | Standard pre-split UTXO (~1000 HTR). Normal case.            |
| `large`    | The large change UTXO. Used when `amount > 1000`.            |
| `leftover` | A variable-size change UTXO from a previous partial funding. |

### Error responses

| Status | Condition                         | Body                                                                |
|--------|-----------------------------------|---------------------------------------------------------------------|
| 400    | Missing/invalid address or amount | `{ "error": "address is required and must be a non-empty string" }` |
| 400    | Invalid JSON body                 | `{ "error": "Invalid JSON body" }`                                  |
| 400    | Non-positive amount               | `{ "error": "amount must be a positive number" }`                   |
| 409    | No UTXOs available                | `{ "error": "No available UTXOs for this amount" }`                 |
| 409    | Large UTXO wait timed out         | `{ "error": "Timed out waiting for large UTXO (30000ms)" }`         |
| 500    | Transaction broadcast failure     | `{ "error": "<wallet-lib error message>" }`                         |
| 503    | Genesis wallet not synced yet     | `{ "error": "Genesis wallet not ready" }`                           |

### Example

```ts
const res = await fetch("http://localhost:3020/fund", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    address: "WYBwT3xLpDnHNtYZPx...",
    amount: 1000,
  }),
});

if (res.status === 503) {
  // Service not ready yet, retry after delay
}
if (res.status === 409) {
  // No UTXOs available, wait for refill or retry
}

const { txId, amount, utxoSource } = await res.json();
```

---

## GET /status

Health check and UTXO pool visibility.

### Request

No parameters.

### Response 200

```json
{
  "ready": true,
  "testUtxos": 248,
  "leftoverUtxos": 3,
  "largeUtxoAmount": 246000,
  "genesisAddress": "WYBwT3xLpDnHNtYZPx..."
}
```

| Field             | Type             | Description                                                |
|-------------------|------------------|------------------------------------------------------------|
| `ready`           | `boolean`        | `true` when genesis wallet is synced and pool is populated |
| `testUtxos`       | `number`         | Count of available standard UTXOs (~1000 HTR each)         |
| `leftoverUtxos`   | `number`         | Count of variable-size leftover UTXOs                      |
| `largeUtxoAmount` | `number \| null` | HTR in the large UTXO, or `null` if none                   |
| `genesisAddress`  | `string \| null` | Genesis wallet address at index 0, or `null` if not ready  |

### Example

```ts
const res = await fetch("http://localhost:3020/status");
const status = await res.json();

if (!status.ready) {
  // Wait and retry — genesis wallet is still syncing
}

console.log(`${status.testUtxos} funding slots available`);
```

---

## Any other path

### Response 404

```
Not Found
```

Content-Type: `text/plain`.
