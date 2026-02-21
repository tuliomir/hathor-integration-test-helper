# Prompt: Build a Lightweight Development Block Miner for Hathor

## Goal

Replace `hathornetwork/cpuminer` in our Docker Compose development stack with a purpose-built, minimal block miner. The current cpuminer is a production SHA256d miner designed for multi-peer proof-of-work competition. In our private testnet it wastes CPU cycles mining at full speed when we only need one block roughly every `AVG_TIME_BETWEEN_BLOCKS` seconds.

The replacement should:
- Mine blocks at a gentle, configurable pace (just enough to keep the chain moving)
- Process pending transactions by mining blocks when needed
- Use negligible CPU compared to the current cpuminer
- Be a single self-contained Docker service (no dependencies beyond the fullnode)
- Bypass the `tx-mining-service` entirely — talk directly to the fullnode

## Architecture

### Current setup (wasteful)
```
cpuminer ──stratum──▶ tx-mining-service ──http──▶ fullnode
```
The cpuminer grinds SHA256d hashes at 100% CPU through the stratum protocol, while the tx-mining-service acts as a middleman that fetches block templates from the fullnode and feeds work to the miner.

### Target setup (minimal)
```
dev-miner ──http──▶ fullnode
```
A single lightweight service that polls the fullnode directly for block templates, solves the trivial PoW, and submits blocks.

## Fullnode Mining API

The fullnode exposes two mining APIs. **Use the legacy `/mining` endpoint** — it returns a pre-serialized block that can be round-tripped with only a nonce change, avoiding the complexity of block serialization from scratch.

### GET `/v1a/mining?address=<reward_address>`

Returns a ready-to-mine block template:

```json
{
  "parents": ["<hash_hex>", "<hash_hex>", "<hash_hex>"],
  "block_bytes": "<base64_encoded_block_struct>"
}
```

- `block_bytes` is the **complete serialized block** with `nonce=0` (16 zero bytes near the end)
- The response includes 3 parent hashes for reference (but they're already embedded in block_bytes)
- The block includes: signal_bits, version, outputs (with reward), weight, timestamp, parents, data, nonce

### POST `/v1a/mining`

Submits a solved block:

```json
{
  "block_bytes": "<base64_encoded_solved_block_struct>"
}
```

Returns `"1"` on success, `"0"` on failure.

There is also a modern API pair (`GET /v1a/get_block_template` + `POST /v1a/submit_block`) but it requires building the full block serialization, which involves a custom variable-length output value encoding. The legacy endpoint avoids this entirely.

### GET `/v1a/getmininginfo`

Returns current mining statistics:

```json
{
  "hashrate": 69905.07,
  "difficulty": 1,
  "blocks": 485,
  "mined_tokens": 3104000,
  "success": true
}
```

### GET `/v1a/status`

Returns node status — useful for the healthcheck and to verify the node is `READY` before starting to mine.

## Block Hash Algorithm (SHA256d)

The block hash is calculated as follows:

```
mining_header = SHA256(funds_struct) || SHA256(graph_struct + headers_struct)  # 64 bytes
hash1 = SHA256(mining_header)
hash2 = SHA256(hash1 || nonce_bytes)  # nonce is 16 bytes big-endian
block_hash = reverse(hash2)           # flip to big-endian
```

Where `reverse` means byte-reverse the 32-byte digest (the double-SHA256 produces a little-endian result that must be flipped to big-endian for comparison against the target).

### Nonce location in block_bytes

The nonce is the **last 16 bytes** of the serialized block (before any trailing headers, which are typically empty). The structure is:

```
block_bytes = [funds_struct] [graph_struct] [nonce: 16 bytes] [headers: 0 bytes typically]
```

To mine: replace the last 16 bytes (or last 16 before any headers) with your candidate nonce, then compute the hash.

However, instead of parsing the full structure, you can use the **mining header shortcut**:

1. The fullnode computes the hash from a **64-byte mining header**: `SHA256(funds) || SHA256(graph+headers)`
2. These two halves can be pre-computed once per template (they don't change with nonce)
3. Then iterate nonces: `SHA256(SHA256(mining_header || nonce_16_bytes))` reversed

Since we're working with the pre-serialized `block_bytes`, the simplest approach is:
1. Separate `block_bytes` into `prefix` (everything before nonce) and `suffix` (everything after nonce, if any)
2. For each nonce candidate: reassemble `prefix + nonce_bytes + suffix`, compute hash, check target
3. On match: base64-encode the reassembled block and POST it back

For the optimized approach (pre-computing SHA256 intermediate state), you'd need to parse the block format to extract `funds_struct` and `graph_struct` separately. This is only worth doing if the simple approach is too slow (unlikely at weight ~21).

### Target / PoW check

A block hash is valid when:

```
int(block_hash_hex, 16) < 2^(256 - weight) - 1
```

The `weight` comes from the block template. On our private testnet it's typically ~21 (the minimum). With weight 21, roughly 1 in 2 million nonces is valid — trivially solvable in milliseconds.

## Private Testnet Configuration

From `privnet.yml`:

```yaml
AVG_TIME_BETWEEN_BLOCKS: 1    # 1 second target (very fast for dev)
MIN_TX_WEIGHT: 1               # Transactions are trivially mineable
REWARD_SPEND_MIN_BLOCKS: 1     # Block rewards unlock after 1 block
MIN_BLOCK_WEIGHT: 21            # Inherited from mainnet defaults
```

Block weight is governed by the DAA (Difficulty Adjustment Algorithm). With `AVG_TIME_BETWEEN_BLOCKS: 1` and only one miner, the DAA will settle to the minimum weight of 21. If blocks are produced faster than 1/second, weight increases; slower, it decreases (floored at 21).

## Desired Behavior

1. **On startup**: Wait for the fullnode to be `READY` (poll `GET /status`)
2. **Mining loop**:
   - Fetch a block template from `GET /mining?address=<addr>`
   - Solve the PoW (iterate nonces until hash < target)
   - Submit the solved block via `POST /mining`
   - Sleep for a configurable interval before the next block
3. **Pacing**: Mine at roughly `AVG_TIME_BETWEEN_BLOCKS` pace. A simple approach: after submitting a block, sleep for ~1 second. The DAA will naturally keep weight at ~21 if blocks arrive at the expected rate.
4. **Configurable via environment variables**:
   - `FULLNODE_URL` — fullnode base URL (default: `http://fullnode:8080/v1a`)
   - `MINING_ADDRESS` — reward address (default: a well-known testnet address)
   - `BLOCK_INTERVAL_MS` — milliseconds between mining attempts (default: `1000`)

## Docker Compose Integration

The miner should replace both `tx-mining-service` and `cpuminer` in the compose file. Current:

```yaml
tx-mining-service:
  image: hathornetwork/tx-mining-service
  depends_on:
    fullnode:
      condition: service_healthy
  command: ["http://fullnode:8080", "--stratum-port=8034", "--api-port=8035"]

cpuminer:
  image: hathornetwork/cpuminer
  depends_on:
    - tx-mining-service
  command: ["-a", "sha256d", "--coinbase-addr", "WPhehTyNHTPz954CskfuSgLEfuKXbXeK3f",
            "-o", "stratum+tcp://tx-mining-service:8034", "--retry-pause", "5", "-t", "1"]
```

Target: a single service that replaces both:

```yaml
dev-miner:
  build:
    context: ./dev-miner   # or inline Dockerfile
  depends_on:
    fullnode:
      condition: service_healthy
  environment:
    FULLNODE_URL: http://fullnode:8080/v1a
    MINING_ADDRESS: WPhehTyNHTPz954CskfuSgLEfuKXbXeK3f
    BLOCK_INTERVAL_MS: "1000"
```

## Implementation Constraints

- **Language**: Python, TypeScript/Bun, or Go — whatever produces the smallest Docker image and simplest implementation. Python is natural since hathor-core is Python, but a 20-line Bun script would work too.
- **No external dependencies beyond standard crypto** (SHA256 is in every stdlib)
- **Dockerfile should produce a small image** (alpine-based or distroless)
- **Graceful shutdown**: handle SIGTERM/SIGINT cleanly
- **Logging**: print block height, hash, and mining time for each block found

## Important Notes

- The `tx-mining-service` is still needed in the Docker Compose for **transaction** mining (the wallet-lib's `SendTransaction.runFromMining()` submits transactions there). However, our `hathor-test-helper` already bypasses it with local PoW for transactions. If only the test-helper sends transactions, the tx-mining-service can be removed entirely. **Start by replacing only the cpuminer; the tx-mining-service removal can be a follow-up.**
- The nonce field is 16 bytes (128-bit) but iterating 32-bit values (0 to 2^32) is more than sufficient — with weight 21 you'll find a solution in ~2M attempts on average.
- The mining reward address should be the genesis wallet address (`WPhehTyNHTPz954CskfuSgLEfuKXbXeK3f`) so the rewards end up in the funding wallet.

## Reference: hathor-core source paths

For detailed implementation reference, the relevant source files in `hathor-core` are:

| File | Contents |
|------|----------|
| `hathor/p2p/resources/mining.py` | Legacy `/mining` GET/POST endpoint implementation |
| `hathor/transaction/resources/mining.py` | Modern `/get_block_template` and `/submit_block` |
| `hathor/transaction/base_transaction.py` | Block serialization, hash calculation, `TxOutput.__bytes__` |
| `hathor/transaction/block.py` | `get_funds_struct()`, `get_graph_struct()` for blocks |
| `hathor/mining/cpu_mining_service.py` | Reference CPU mining loop (hash1/hash2 pattern) |
| `hathor/daa.py` | Difficulty Adjustment Algorithm, `calculate_block_difficulty` |
| `hathor/verification/block_verifier.py` | `verify_weight` — what makes a block valid |
