# Design: Lightweight Mining Stack for Hathor Integration Tests

## Vision

Replace the production-grade mining stack (`hathornetwork/cpuminer` + `hathornetwork/tx-mining-service`) with a purpose-built, minimal alternative for development and integration testing. The replacement should behave like a real blockchain — blocks are mined at the correct pace and transactions go through a mining service — but with negligible CPU usage.

The result is a drop-in replacement that works across all HathorNetwork products' integration tests without changing any application code.

## Problem

Every HathorNetwork product with integration tests runs this stack:

```
cpuminer ──stratum──▶ tx-mining-service ──http──▶ fullnode
```

| Product | Docker Compose Location |
|---------|------------------------|
| wallet-lib | `__tests__/integration/configuration/docker-compose.yml` |
| wallet-lib-playground | `__tests__/integration/configuration/docker-compose.yml` |
| wallet-lib-ts | `__tests__/integration/configuration/docker-compose.yml` |
| hathor-wallet | `qa/large-values-network/docker-compose.yml` |
| hathor-wallet-headless | `__tests__/integration/docker-compose.yml` |
| hathor-integration-test-helper | `integration/docker-compose.yml` |

The `cpuminer` is a production SHA256d miner that grinds at 100% CPU. The `tx-mining-service` is a full stratum pool implementation. In private testnets with `MIN_TX_WEIGHT: 1` and `AVG_TIME_BETWEEN_BLOCKS: 1`, both are massive overkill.

Worse: the tx-mining-service has a race condition where it assigns block parents that the fullnode hasn't committed to storage yet, causing `"full validation failed"` errors in fast-mining environments.

## Target Architecture

```
┌──────────────┐           ┌──────────┐
│  dev-miner   │───http───▶│ fullnode  │
│ (block loop) │           │          │
└──────────────┘           │          │
                           │          │
┌──────────────┐           │          │
│ dev-tx-miner │───http───▶│          │
│  (HTTP API)  │◀──http────│ clients  │
└──────────────┘           └──────────┘
```

Two lightweight services, or a single service with two roles:

1. **Block miner** — polls fullnode for block templates, solves trivial PoW, submits blocks at the right pace
2. **Transaction miner** — HTTP API compatible with the existing `tx-mining-service`, solves trivial PoW for transactions synchronously

## Part 1: Block Miner (replaces `cpuminer`)

### Fullnode Block Mining API

Use the legacy `/mining` endpoint — it returns a pre-serialized block that can be round-tripped with only a nonce change, avoiding block serialization complexity.

#### GET `/v1a/mining?address=<reward_address>`

Returns a ready-to-mine block template:

```json
{
  "parents": ["<hash_hex>", "<hash_hex>", "<hash_hex>"],
  "block_bytes": "<base64_encoded_block_struct>"
}
```

- `block_bytes` is the **complete serialized block** with `nonce=0` (16 zero bytes near the end)
- The block includes: signal_bits, version, outputs (with reward), weight, timestamp, parents, data, nonce
- The parents are embedded in block_bytes already; the array is for reference

#### POST `/v1a/mining`

Submits a solved block:

```json
{
  "block_bytes": "<base64_encoded_solved_block_struct>"
}
```

Returns `"1"` on success, `"0"` on failure.

### Block Hash Algorithm (SHA256d)

```
mining_header = SHA256(funds_struct) || SHA256(graph_struct + headers_struct)  # 64 bytes
hash1 = SHA256(mining_header)
hash2 = SHA256(hash1 || nonce_bytes)  # nonce is 16 bytes, big-endian unsigned
block_hash = reverse(hash2)           # byte-reverse to big-endian
```

A block hash is valid when:

```
int(block_hash_hex, 16) < 2^(256 - weight) - 1
```

With weight 21 (the minimum), roughly 1 in 2M nonces is valid — solvable in milliseconds.

### Nonce Location in block_bytes

The nonce is the **last 16 bytes** of the serialized block (no trailing headers in standard blocks):

```
block_bytes = [funds_struct] [graph_struct] [nonce: 16 bytes]
```

Mining approach:
1. Get template, decode base64 to bytes
2. Split into `prefix = bytes[:-16]` and nonce region `bytes[-16:]`
3. For each candidate nonce: reassemble `prefix + nonce_16_bytes`, compute SHA256d hash, check against target
4. On success: base64-encode the solved block and POST back

### Block Miner Behavior

1. **Startup**: Poll `GET /v1a/status` until fullnode reports `state: "READY"`
2. **Mining loop**:
   - `GET /v1a/mining?address=<addr>` — fetch template
   - Solve PoW (iterate nonces)
   - `POST /v1a/mining` — submit solved block
   - Sleep `BLOCK_INTERVAL_MS` milliseconds
3. **Pacing**: The DAA adjusts difficulty based on block arrival rate. Mining at ~1 block per `AVG_TIME_BETWEEN_BLOCKS` keeps weight at the minimum (~21). If you mine too fast, weight rises; too slow, it drops (floored at 21).

### Block Miner Configuration

| Variable | Default | Purpose |
|----------|---------|---------|
| `FULLNODE_URL` | `http://fullnode:8080/v1a` | Fullnode API base URL |
| `MINING_ADDRESS` | `WPhehTyNHTPz954CskfuSgLEfuKXbXeK3f` | Block reward address |
| `BLOCK_INTERVAL_MS` | `1000` | Sleep between mining attempts |

## Part 2: Transaction Miner (replaces `tx-mining-service`)

### Why Replace

The `tx-mining-service` exists to solve PoW for transactions before they can be pushed to the fullnode. On a private testnet with `MIN_TX_WEIGHT: 1`, transaction PoW is trivial — the first nonce almost always works. Yet the current service:

- Requires the full stratum infrastructure
- Has a race condition with parent selection on fast testnets
- Adds unnecessary latency through its async job polling model

### API Contract (must be compatible)

All HathorNetwork client libraries (`wallet-lib`, `wallet-lib-ts`, etc.) talk to the tx-mining-service through these endpoints. The replacement MUST implement the same API contract.

#### POST `/submit-job`

Submit a transaction to be mined.

**Request:**
```json
{
  "tx": "<transaction_hex>",
  "propagate": false,
  "add_parents": true,
  "timeout": null
}
```

**Response:**
```json
{
  "job_id": "<uuid>",
  "expected_total_time": 0
}
```

Key fields:
- `tx` — Transaction in hex, WITHOUT parents/nonce (when `add_parents: true`)
- `propagate` — Whether to push to fullnode after mining (wallet-lib always sends `false`, it pushes separately)
- `add_parents` — Whether the mining service should assign parent transactions (wallet-lib always sends `true`)
- `expected_total_time` — Estimated solve time in seconds. Return `0` for instant. Return `-1` to signal "no miners available" (triggers error in client).

#### GET `/job-status?job-id=<uuid>`

Poll for mining result.

**Response (done):**
```json
{
  "status": "done",
  "tx": {
    "nonce": "<hex_string>",
    "parents": ["<hash>", "<hash>"],
    "timestamp": 1234567890,
    "weight": 1.0
  }
}
```

**Response (pending):**
```json
{
  "status": "mining",
  "expected_total_time": 0.5
}
```

**Response (timeout):**
```json
{
  "status": "timeout"
}
```

Key details:
- `nonce` is returned as a **hex string** — the client parses it with `parseInt(nonce, 16)`
- `parents` — array of 2 parent transaction hashes (obtained from fullnode's `/tx_parents` endpoint)
- `timestamp` — Unix epoch seconds
- `weight` — the transaction's minimum weight (compute using the weight formula, or just return `1` for test mode)
- Client polls at interval `max(expected_total_time / 2, 500ms) * 1000` milliseconds

#### POST `/cancel-job`

Cancel an active job.

**Request:**
```json
{
  "job-id": "<uuid>"
}
```

**Response:**
```json
{
  "status": "cancelled"
}
```

#### GET `/health`

Health check.

**Response:**
```json
{
  "status": "pass"
}
```

### Transaction Mining Implementation

Since PoW is trivial on the private testnet, the entire flow can be synchronous:

1. Receive `POST /submit-job` with transaction hex
2. Get valid parents from fullnode's `GET /tx_parents` endpoint
3. Deserialize the transaction hex (or treat it as opaque bytes with known structure)
4. Set: parents, timestamp = now, weight = 1, nonce = 0
5. Solve PoW: iterate nonce until `hash < 2^(256 - weight)` (with weight 1, ~50% pass on first try)
6. Store result keyed by job_id
7. Return immediately with `{ job_id, expected_total_time: 0 }`
8. When client polls `GET /job-status`, return the pre-computed result

### Transaction Hash Algorithm

Same SHA256d as blocks, but transaction nonces may be 4 bytes instead of 16 (check `SERIALIZATION_NONCE_SIZE`). The structure:

```
tx_bytes = [funds_struct] [graph_struct] [nonce: N bytes] [headers]
```

The key difference from blocks: transactions have 2 parents (not 3), and the nonce size may differ.

### Important: Transaction Serialization

The tricky part is that `submit-job` receives a transaction hex that needs to be modified (add parents, set timestamp/weight/nonce). There are two approaches:

**Approach A — Use hathor-core's Python libraries** (recommended for correctness):
- Deserialize the hex with `Transaction.create_from_struct(bytes.fromhex(hex))`
- Modify parents, timestamp, weight, nonce
- Re-serialize with `tx.get_struct().hex()`
- This guarantees correct serialization including variable-length output values

**Approach B — Binary manipulation** (fragile, not recommended):
- Parse the raw bytes to locate parent/timestamp/weight/nonce fields
- Patch them in place
- Risk: the serialization format has variable-length fields (output values, scripts) that make offset calculation error-prone

**Approach C — Use the fullnode as a helper**:
- Forward the transaction to fullnode's `POST /create_tx` or `POST /push_tx` with appropriate parameters
- Combine with fullnode's `/tx_parents` for parent selection
- This offloads serialization to the fullnode but adds a network round-trip

### Recommended: Python Service Using hathor-core

Since the transaction serialization is complex (variable-length output values, custom encoding), the safest approach is a Python service that imports hathor-core's transaction module:

```python
from hathor.transaction import Transaction
from hathor.transaction.base_transaction import tx_or_block_from_bytes

# Deserialize
tx_bytes = bytes.fromhex(tx_hex)
tx = tx_or_block_from_bytes(tx_bytes)

# Modify
tx.parents = [bytes.fromhex(p) for p in parent_hashes]
tx.timestamp = int(time.time())
tx.weight = 1.0
tx.nonce = 0

# Solve PoW
target = tx.get_target()
while True:
    hash_result = tx.calculate_hash()
    if int(hash_result.hex(), 16) < target:
        break
    tx.nonce += 1

# Serialize back
solved_hex = tx.get_struct().hex()
solved_nonce = format(tx.nonce, 'x')  # hex string for client
```

This means the Docker image needs hathor-core as a dependency, but it guarantees perfect serialization compatibility.

## Part 3: Combined Service Design

### Single Image, Two Roles

Build one Docker image (`hathornetwork/dev-miner` or similar) that runs both roles:

```
dev-miner
├── Block mining loop (background goroutine/task)
│   └── GET /mining → solve → POST /mining → sleep → repeat
│
└── Transaction mining HTTP API (foreground)
    ├── POST /submit-job
    ├── GET  /job-status
    ├── POST /cancel-job
    └── GET  /health
```

### Docker Compose (target)

Replaces **both** `tx-mining-service` and `cpuminer` with a single service:

```yaml
dev-miner:
  image: hathornetwork/dev-miner  # or build from local Dockerfile
  depends_on:
    fullnode:
      condition: service_healthy
  ports:
    - "8035:8035"  # TX mining API (same port as tx-mining-service)
  environment:
    FULLNODE_URL: http://fullnode:8080/v1a
    MINING_ADDRESS: WPhehTyNHTPz954CskfuSgLEfuKXbXeK3f
    BLOCK_INTERVAL_MS: "1000"
    API_PORT: "8035"
```

Key: the API must listen on port **8035** (same as the current tx-mining-service) so existing docker-compose configs only need to replace two services with one — no client-side URL changes needed.

### Compatibility Across Products

All products configure wallet-lib to talk to `http://tx-mining-service:8035` for transaction mining. The replacement service:

1. **Must use the same Docker network hostname** — either name the service `tx-mining-service` in compose, or use `dev-miner` and update the client configs
2. **Must expose port 8035** with the same API
3. **Must respond to the same endpoints** with the same JSON schema

The simplest migration path: name the service `tx-mining-service` (or add a network alias) so zero application config changes are needed:

```yaml
dev-miner:
  image: hathornetwork/dev-miner
  networks:
    privnet:
      aliases:
        - tx-mining-service  # backward compatibility
  ports:
    - "8035:8035"
  environment:
    FULLNODE_URL: http://fullnode:8080/v1a
    MINING_ADDRESS: WPhehTyNHTPz954CskfuSgLEfuKXbXeK3f
```

### Coinbase Addresses Used Across Products

| Product | Coinbase Address |
|---------|-----------------|
| wallet-lib, wallet-lib-playground, wallet-lib-ts | `WTjhJXzQJETVx7BVXdyZmvk396DRRsubdw` |
| hathor-wallet, hathor-wallet-headless | `WTjhJXzQJETVx7BVXdyZmvk396DRRsubdw` |
| hathor-integration-test-helper | `WPhehTyNHTPz954CskfuSgLEfuKXbXeK3f` |

The `MINING_ADDRESS` should be configurable per-compose, defaulting to the most common one.

## Private Testnet Configuration

From `privnet.yml` (used by all products):

```yaml
AVG_TIME_BETWEEN_BLOCKS: 1    # 1 second target
MIN_TX_WEIGHT: 1               # Trivial transaction PoW
MIN_TX_WEIGHT_K: 0             # No amount-based weight scaling
MIN_TX_WEIGHT_COEFFICIENT: 0   # No size-based weight scaling
REWARD_SPEND_MIN_BLOCKS: 1     # Rewards unlock after 1 block
MIN_BLOCK_WEIGHT: 21           # Inherited from mainnet defaults
```

With `MIN_TX_WEIGHT: 1` and all weight coefficients at 0, the fullnode in `--test-mode-tx-weight` accepts transactions with weight 1. This means the entire PoW for transactions is: find a nonce where `hash < 2^255` (~50% of nonces work on the first try).

## Implementation Recommendations

### Language Choice

**Python** is strongly recommended because:
- Transaction deserialization requires hathor-core's `Transaction.create_from_struct()` — reimplementing the variable-length output value encoding in another language is error-prone
- The block miner part is trivial in any language, but combining both in one service favors a single language
- hathor-core is already Python, so importing it as a library is natural
- A simple Flask/FastAPI HTTP server + background thread is ~200 lines total

### Image Size

Use a multi-stage build. The hathor-core dependency adds weight, but for a dev-only image this is acceptable. Alternative: vendor only the `hathor.transaction` subpackage.

### Graceful Shutdown

- Handle `SIGTERM`/`SIGINT` to stop the block mining loop
- Cancel any in-progress mining jobs
- Clean up HTTP server

### Logging

For each mined block:
```
[block] height=486 hash=0000ab12... weight=21.0 nonce=1234 time=0.3ms
```

For each mined transaction:
```
[tx] job=<uuid> hash=ab12cd34... weight=1.0 nonce=0 time=0.01ms
```

## Fullnode API Reference

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/v1a/mining?address=<addr>` | GET | Get pre-serialized block template |
| `/v1a/mining` | POST | Submit solved block (base64 block_bytes) |
| `/v1a/get_block_template?address=<addr>` | GET | Modern block template (JSON, no serialization) |
| `/v1a/submit_block` | POST | Submit solved block (hex) |
| `/v1a/tx_parents` | GET | Get valid transaction parents |
| `/v1a/push_tx` | POST | Push a fully-mined transaction |
| `/v1a/getmininginfo` | GET | Current block height, difficulty, hashrate |
| `/v1a/status` | GET | Node state (READY, syncing, etc.) |

## hathor-core Source Reference

| File | Contents |
|------|----------|
| `hathor/p2p/resources/mining.py` | Legacy `/mining` GET/POST endpoint |
| `hathor/transaction/resources/mining.py` | Modern `/get_block_template` and `/submit_block` |
| `hathor/transaction/base_transaction.py` | Block/tx serialization, hash calc, `TxOutput.__bytes__` |
| `hathor/transaction/block.py` | `get_funds_struct()`, `get_graph_struct()` for blocks |
| `hathor/transaction/util.py` | `output_value_to_bytes()` — custom output value encoding |
| `hathor/mining/cpu_mining_service.py` | Reference CPU mining loop (hash1/hash2 pattern) |
| `hathor/daa.py` | Difficulty Adjustment Algorithm |
| `hathor/verification/block_verifier.py` | `verify_weight` — block validation |
| `hathor/stratum/stratum.py` | Stratum protocol (for understanding, not reimplementation) |

## Migration Path

### Phase 1: Block miner only
Replace `cpuminer` with the block miner component. Keep `tx-mining-service` for now. This alone saves most of the CPU waste.

### Phase 2: Transaction miner
Add the tx-mining-service-compatible API to the same service. Test with one product (e.g., `hathor-integration-test-helper`).

### Phase 3: Drop-in replacement
Remove both `cpuminer` and `tx-mining-service` from all docker-compose files, replaced by a single `dev-miner` service. Use network aliases for backward compatibility.

### Phase 4: Publish
Publish as `hathornetwork/dev-miner` on Docker Hub so all products can reference it.
