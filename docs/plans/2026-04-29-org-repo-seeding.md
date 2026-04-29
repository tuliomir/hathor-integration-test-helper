# Plan: Seed `HathorNetwork/hathor-integration-test-helper` as a chain of bite-sized PRs

**Date:** 2026-04-29
**Donor commit:** `325aeac` on this repo's `main` (private:
`tuliomir/hathor-integration-test-helper`)
**Target repo:** `HathorNetwork/hathor-integration-test-helper`
(org-level, to be created)
**Audience:** future Claude Code sessions dispatching sub-agents to
execute each PR. This plan is intentionally NOT carried over into the
org repo — it's a meta-plan that lives only here.

---

## 1) Context

The local repo at `~/code/hathor-integration-test-helper` is now an
RFC-aligned, battle-tested reference implementation of the Hathor
Integration Test Helper service. The RFC was approved at
`HathorNetwork/rfcs/projects/hathor-wallet-lib/0000-integration-test-helper.md`.

The next phase: re-create this codebase inside the org repo
`HathorNetwork/hathor-integration-test-helper`. Per the user's
superior, this MUST be done as a sequence of small, AI-reviewable PRs —
not as a single "feat: initial commit" lump. Each PR must:

- be **self-contained**: `bun run typecheck && bun run test:unit` green at every PR boundary,
- tell **one coherent story** (one feature, one layer, one concern),
- stay **AI-reviewable** (target ≤ ~700 LOC of meaningful change per PR),
- **chain forward**: each PR builds on the previous one without rewriting it.

User-confirmed parameters (recorded for reproducibility):

| Decision | Value |
|---|---|
| PR mechanics | **Hybrid**: PR0 + PR1 sequential, PR2-PR8 stacked (all open simultaneously) |
| RFC vendoring | **None.** All references link to the public RFC URL in `HathorNetwork/rfcs`. |
| Integration harness | **Standalone PR** (PR7), separate from the fund-flow PR. |
| Versioning | **Plain merges, no tags.** Start `package.json` at version `0.0.1`. |

---

## 2) PR sequence overview

Total: **9 PRs**. PR0 + PR1 land sequentially (foundation has no
parallel value). PR2-PR8 are stacked — all opened simultaneously, each
based on the previous PR's branch — so reviewers see the whole arc.

```
main ─ PR0 (scaffold)
       └─→ merge → main ─ PR1 (foundation utilities)
                          └─→ merge → main ─┬─ PR2 (wallet endpoints)   ──┐
                                            ├─ PR3 (genesis + readiness)  │
                                            ├─ PR4 (UTXO pool primitives) │ stacked,
                                            ├─ PR5 (fund flow MVP)        │ each base =
                                            ├─ PR6 (resilience layer)     │ previous PR
                                            ├─ PR7 (integration harness)  │
                                            └─ PR8 (project docs)        ─┘
```

LOC and complexity targets (approx., from donor at `325aeac`):

| PR | Theme | New LOC (src + tests) | New files |
|---|---|---|---|
| PR0 | Scaffold | ~250 | ~12 |
| PR1 | Foundation utilities | ~700 | ~14 |
| PR2 | Wallet endpoints + server skeleton | ~750 | ~10 |
| PR3 | Genesis + readiness | ~600 | ~6 |
| PR4 | UTXO pool primitives | ~700 | ~4 |
| PR5 | Fund flow MVP | ~700 | ~6 |
| PR6 | Resilience (stale + refill + observation) | ~400 | ~2 |
| PR7 | Integration test harness | ~400 | ~4 |
| PR8 | Project docs | ~700 | ~6 |

---

## 3) Per-PR briefs

Each brief is structured to be **directly usable as a sub-agent prompt**.
Donor file paths reference `~/code/hathor-integration-test-helper` at
SHA `325aeac`. Every "copy from donor" instruction means: `git show
325aeac:<path>` from the donor repo, or read the file directly since
that SHA is `main`.

Throughout, replace `<base-branch>` with the actual base for that PR
(see PR-mechanics section below).

---

### PR0 — Repo scaffold *(sequential, ~250 LOC)*

**Sub-agent goal:** Initialise the org repo as a buildable, CI-green
skeleton with no application logic yet.

**Base:** `main` (the empty initial branch in the freshly-created org repo)

**Files (all copied from donor `325aeac` unless noted):**

| Donor path | Org-repo path | Notes |
|---|---|---|
| `package.json` | `package.json` | Set `"version": "0.0.1"`, `"name": "hathor-integration-test-helper"`. Drop the `"private": true` field if appropriate for org publication. |
| `bun.lock` | `bun.lock` | Verbatim. |
| `bunfig.toml` | `bunfig.toml` | Verbatim. |
| `tsconfig.json` | `tsconfig.json` | Verbatim. |
| `Dockerfile` | `Dockerfile` | Verbatim. |
| `.dockerignore` | `.dockerignore` | Verbatim. |
| `.gitignore` | `.gitignore` | Verbatim. |
| `Makefile` | `Makefile` | Verbatim. |
| `CONTRIBUTING.md` | `CONTRIBUTING.md` | Verbatim. |
| `.github/workflows/ci.yml` | `.github/workflows/ci.yml` | Verbatim. Bun 1.3.9, typecheck + unit tests. |
| (custom) | `README.md` | **New** minimal stub: 1 paragraph + link to public RFC URL `https://github.com/HathorNetwork/rfcs/blob/master/projects/hathor-wallet-lib/0000-integration-test-helper.md`. Pointer to CONTRIBUTING.md. |
| (custom) | `CLAUDE.md` | **New** minimal stub: 1-2 paragraphs of intent. Full content lands incrementally per PR. |
| (custom) | `index.ts` | **New** placeholder. `Bun.serve({ port: 3020, fetch: () => Response.json({ alive: true }) })`. Just enough to typecheck and run. |
| (custom) | `__tests__/smoke.test.ts` | **New** trivial test: `expect(1).toBe(1)`. So `bun run test:unit` has something to run and CI exits 0. |

**Acceptance:**
1. Clone the org repo, run `bun install`, then `bun run check` — green.
2. CI on the PR is green.
3. The `index.ts` server starts (`bun run start`) and responds 200 to `/`.

**Commit message:** `chore: bootstrap repo scaffold`

**PR title/body skeleton (use HEREDOC):**
```
chore: bootstrap repo scaffold

Initial scaffold for the Hathor Integration Test Helper service.
Establishes Bun toolchain, CI, Docker, and conventions.

Subsequent PRs (foundation utilities, wallet endpoints, genesis,
UTXO pool, fund flow, resilience, integration tests, docs) will
land in sequence.

## Acceptance Criteria
- `bun install && bun run check` green
- CI passes
- Spec: <link to public RFC>
```

---

### PR1 — Foundation utilities *(sequential, ~700 LOC)*

**Sub-agent goal:** Land all dependency-free utility modules in one
coherent "shared utilities" PR. Every file here imports nothing from
`src/` except `config`, `errors`, `logger`, or `log-context`, all of
which arrive together.

**Base:** `main` (after PR0 has merged)

**Files to add (all from donor `325aeac`):**

| Donor path | Org-repo path |
|---|---|
| `src/config.ts` | `src/config.ts` |
| `__tests__/src/config.test.ts` | `__tests__/src/config.test.ts` |
| `src/errors.ts` | `src/errors.ts` |
| `__tests__/src/errors.test.ts` | `__tests__/src/errors.test.ts` |
| `src/bigint-patch.ts` | `src/bigint-patch.ts` |
| `__tests__/src/bigint-patch.test.ts` | `__tests__/src/bigint-patch.test.ts` |
| `src/log-context.ts` | `src/log-context.ts` |
| `__tests__/src/log-context.test.ts` | `__tests__/src/log-context.test.ts` |
| `src/logger.ts` | `src/logger.ts` |
| `__tests__/src/logger.test.ts` | `__tests__/src/logger.test.ts` |
| `src/http.ts` | `src/http.ts` |
| `__tests__/src/http.test.ts` | `__tests__/src/http.test.ts` |
| `src/address.ts` | `src/address.ts` |
| `src/test-server.ts` | `src/test-server.ts` |
| `__tests__/src/test-server.test.ts` | `__tests__/src/test-server.test.ts` |
| `.env.example` | `.env.example` |

**Files to modify:**
- `index.ts` — add `import { applyWalletLibBigIntPatch } from "./src/bigint-patch";` and call it at the top of the file. Server stays at the placeholder route from PR0.
- Delete `__tests__/smoke.test.ts` if it was added in PR0.

**Acceptance:** `bun run check` green. No new endpoints — server still placeholder.

**Commit message:** `feat: add core utility modules (config, errors, logger, http)`

---

### PR2 — Wallet endpoints + server skeleton *(stacked, ~750 LOC)*

**Sub-agent goal:** First user-visible feature. After this PR, `GET
/simpleWallet`, `GET /multisigWallet`, and `GET /live` work end-to-end.
The full HTTP observability pipeline (X-Test-Name, request-id,
structured logging, latency tracking) is in place from this PR onward.

**Base:** `pr-1-foundation` (the branch backing PR1)

**Files to add (from donor `325aeac`):**

| Donor path | Org-repo path | Notes |
|---|---|---|
| `src/wallet.service.ts` | `src/wallet.service.ts` | Both simple + multisig generators. |
| `src/wallet.cache.ts` | `src/wallet.cache.ts` | FIFO + async refill. |
| `src/signal-handlers.ts` | `src/signal-handlers.ts` | |
| `__tests__/src/signal-handlers.test.ts` | `__tests__/src/signal-handlers.test.ts` | |
| `src/metrics.ts` | `src/metrics.ts` | **Subset only:** request counters. Strip `recordSplit`, `recordRescan`, `recordFundSuccess` from the file — they land PR4/PR5. The exported snapshot's `splitCount`/`splitFailures`/`staleUtxoRescans`/`fundCount` fields can stay at 0. |
| `__tests__/src/metrics.test.ts` | `__tests__/src/metrics.test.ts` | Skip tests for fund/split-specific counters until later PRs. |
| `src/app.ts` | `src/app.ts` | Full `withObservability` + `runWithTestName` wrapper. |
| `__tests__/src/app-test-name.test.ts` | `__tests__/src/app-test-name.test.ts` | Uses `mock.module` for routes — unaffected by missing handlers. |
| `__tests__/src/wallet-cache.test.ts` | `__tests__/src/wallet-cache.test.ts` | |

**Files to author (subset of donor):**
- `src/routes.ts` — **subset:** only `handleSimpleWallet`, `handleMultisigWallet`, `handleLive`. Validation in `handleMultisigWallet` uses `InvalidRequestError` (from PR1). DO NOT include `handleFund`, `handleStatus`, `handleReady`, `handleMetrics` yet.
- `src/app.ts:createRoutes()` — register only the three routes available in this PR.
- `__tests__/index.test.ts` — derive from donor's `__tests__/index.test.ts`. Keep only the `/simpleWallet` and `/multisigWallet` blocks. The `/status` block in donor lives in `__tests__/src/fund-endpoint.test.ts` so no edit needed there yet.

**Files to modify:**
- `index.ts` — replace placeholder with full bootstrap: `applyWalletLibBigIntPatch()`, `initializeCache()`, `Bun.serve({ port: config.PORT, routes: createRoutes() })`, `setupSignalHandlers(server)`. **Do not** call `bootstrapFunding()` yet.

**Acceptance:**
1. `bun run check` green.
2. `curl localhost:3020/simpleWallet` returns 200 with seed + 22 addresses.
3. `curl 'localhost:3020/multisigWallet?participants=2&numSignatures=2'` returns 200.
4. `curl -H 'X-Test-Name: foo' localhost:3020/live` produces a log line containing `"testName":"foo"`.

**Commit message:** `feat: serve simple and multisig wallet endpoints`

---

### PR3 — Genesis wallet + readiness routes *(stacked, ~600 LOC)*

**Sub-agent goal:** Add `/status`, `/ready` endpoints. Wire genesis init
at startup. UTXO pool work is deferred to PR4, so this PR ships a
**stub** `src/utxo-pool.service.ts` with `getPoolStats()` returning
zeros — letting `/status` ship now.

**Base:** `pr-2-wallet-endpoints`

**Files to add (from donor `325aeac`):**

| Donor path | Org-repo path |
|---|---|
| `src/genesis.service.ts` | `src/genesis.service.ts` |
| `__tests__/src/startup.test.ts` | `__tests__/src/startup.test.ts` |
| `__tests__/src/ready-route.disabled.test.ts` | `__tests__/src/ready-route.disabled.test.ts` |
| `__tests__/src/ready-route.enabled.test.ts` | `__tests__/src/ready-route.enabled.test.ts` |

**Files to author (NOT a verbatim copy from donor):**

- `src/utxo-pool.service.ts` — **stub** version. Only export:
  - `getPoolStats(): { testUtxos: 0; leftoverUtxos: 0; largeUtxoAmount: null }` (always zeros)
  - `populateFromUtxos(_: unknown[]): void` — noop
  - Type aliases: `Utxo`, `UtxoSource`
  - Inline comment: `// Stub - real implementation lands in PR4 (UTXO pool primitives).`
- `src/startup.ts` — **subset.** `bootstrapFunding()` only calls
  `initGenesisWallet()`. No `populatePoolFromWallet()` yet. Track
  startup phases (`idle`, `initializing`, `ready`, `disabled`, `degraded`).
  Export `getStartupState()`.

**Files to modify:**
- `src/routes.ts` — add `handleStatus`, `handleReady`, register them in `app.ts:createRoutes()`. The genesis-not-ready / pool-empty logic in `getReadiness()` works against the stub `getPoolStats`.
- `index.ts` — add `void bootstrapFunding();` after `initializeCache()`.

**Acceptance:**
1. `bun run check` green.
2. With `GENESIS_SEED_WORDS` unset, `/ready` returns 200 with `readyReason: "funding_disabled_no_genesis_seed"`.
3. With `GENESIS_SEED_WORDS` set but no fullnode, `/ready` returns 503 with `readyReason: "genesis_wallet_not_ready"` (it can't connect, stays not-ready).
4. `/status` returns the stubbed pool counts (all zero) plus the genesis state.

**Commit message:** `feat: add genesis wallet lifecycle and readiness routes`

---

### PR4 — UTXO pool primitives *(stacked, ~700 LOC)*

**Sub-agent goal:** Replace the PR3 stub `utxo-pool.service.ts` with the
real three-bucket implementation, including the `reservedSet`
race-condition invariant. No `/fund` endpoint yet.

**Base:** `pr-3-genesis`

**Files to replace wholesale (from donor `325aeac`):**

| Donor path | Org-repo path | Notes |
|---|---|---|
| `src/utxo-pool.service.ts` | `src/utxo-pool.service.ts` | Replace stub. Full 290L. |
| `src/tx-observation.ts` | `src/tx-observation.ts` | |
| `__tests__/src/tx-observation.test.ts` | `__tests__/src/tx-observation.test.ts` | |
| `__tests__/src/utxo-pool.test.ts` | `__tests__/src/utxo-pool.test.ts` | Pins `PoolExhaustedError` + `FundTimeoutError` typed errors. |
| `__tests__/src/utxo-pool-reserved-set.test.ts` | `__tests__/src/utxo-pool-reserved-set.test.ts` | The RFC race-condition invariants. |

**Files to modify:**
- `src/metrics.ts` — extend with `recordSplit(success)` and `recordRescan()`. `__tests__/src/metrics.test.ts` updated accordingly.

**No route changes** — `/status` keeps working with the now-real `getPoolStats()` (still 0 until PR5 populates).

**Acceptance:**
1. `bun run check` green.
2. `__tests__/src/utxo-pool-reserved-set.test.ts` passes — these are the RFC's mandatory invariants.
3. `GET /status` returns real pool counts (still zero — PR5 wires startup population).

**Commit message:** `feat: add UTXO pool with reservation invariants`

---

### PR5 — Fund flow MVP *(stacked, ~700 LOC)*

**Sub-agent goal:** Make `POST /fund` work end-to-end on the happy
path: reserve a UTXO, build a tx via `TransactionTemplateBuilder`,
broadcast via `runFromMining`. Wire startup to populate the pool from
the genesis wallet's existing UTXOs and split if needed.

**Base:** `pr-4-utxo-pool`

**Files to add (from donor `325aeac`):**

| Donor path | Org-repo path |
|---|---|
| `src/parse-fund-body.ts` | `src/parse-fund-body.ts` |
| `__tests__/src/parse-fund-body.test.ts` | `__tests__/src/parse-fund-body.test.ts` |
| `__tests__/src/fund-endpoint.test.ts` | `__tests__/src/fund-endpoint.test.ts` |
| `__tests__/src/fund-endpoint-error-codes.test.ts` | `__tests__/src/fund-endpoint-error-codes.test.ts` |
| `__tests__/src/split-utxo.test.ts` | `__tests__/src/split-utxo.test.ts` |
| `__tests__/src/fund.service.test.ts` | `__tests__/src/fund.service.test.ts` |

**Files to author (subset of donor `src/fund.service.ts`):**

- `src/fund.service.ts` — **trim donor version.** Include:
  - `splitUtxo()` (donor `:62-176`)
  - `attemptFund()` happy path: reserve → build → send → release reservation immediately on success (no `scheduleReservationRelease` yet).
  - `fundAddress()` (donor `:292-302`) **without** the `await rescanInProgress` block.
  - `getFundingLifecycleState()` and `__setSplitInProgressForTest()` (used by tests).
  - The `PoolExhaustedError` → `SplitInProgressError` rewrite around `reserveUtxo` (donor `:309-318`). This is needed for PR5 because `splitInProgress` flips during the initial split.
  - **Exclude:** `rescanUtxoPool`, `triggerBackgroundRefill`, `scheduleReservationRelease`, `isStaleUtxoError` use, `UtxoStaleError` mapping. All land PR6. Errors propagate as-is in PR5 (any non-RFC error from the wallet-lib reaches the caller as `INTERNAL_ERROR`).

**Files to modify:**
- `src/startup.ts` — add `populatePoolFromWallet()`: after genesis is ready, scan its UTXOs via `wallet.getAvailableUtxos`, call `populateFromUtxos`. If `testUtxos` is empty and `largeUtxo` exists, await `waitForUtxoUnlock`, then `splitUtxo`.
- `src/routes.ts` — add `handleFund` and `handleMetrics`. Register both.
- `__tests__/index.test.ts` — add the `GET /status` block from donor (it depends on `getPoolStats()` and `getFundingLifecycleState()`, both available now).

**Acceptance:**
1. `bun run check` green.
2. Against a running fullnode + tx-mining + helper, `POST /fund {"address": "<wallet addr>"}` returns 200 + a real `txId`.
3. Bad input (negative amount, missing address, wrong content type) returns 400 `INVALID_REQUEST`, retryable=false.
4. Genesis-not-ready returns 503 `SERVICE_NOT_READY`, retryable=true.
5. Pool-exhausted returns 409 `POOL_EXHAUSTED`, retryable=true.

**Commit message:** `feat: add /fund endpoint with happy-path UTXO reservation`

---

### PR6 — Resilience layer *(stacked, ~400 LOC)*

**Sub-agent goal:** Add the three resilience features the RFC mandates
but PR5 deferred:

1. **Stale-UTXO recovery** — `rescanUtxoPool` + 1-retry in `attemptFund` + `UtxoStaleError` on final stale.
2. **Auto-refill** — `triggerBackgroundRefill` + 1.5s timestamp-collision delay + the `splitInProgress` flag fully in play.
3. **Observed-then-released cleanup** — `scheduleReservationRelease` + `awaitTxObserved` integration + bounded `OBSERVATION_TIMEOUT_MS`.

**Base:** `pr-5-fund-mvp`

**Files to modify:**
- `src/fund.service.ts` — extend to the donor's full 441 LOC. Add the three blocks from the donor:
  - `rescanUtxoPool()` (donor `:230-279`) with concurrent-call coalescing.
  - `scheduleReservationRelease()` (donor `:184-214`).
  - `triggerBackgroundRefill()` (donor `:387-407`) with the 1.5s delay.
  - In `attemptFund`'s catch block: `if (retriesLeft > 0 && isStaleUtxoError(err))` retry path; on final stale, throw `UtxoStaleError` with `cause`.
  - In `fundAddress`: `if (rescanInProgress) await rescanInProgress;` at entry.

**Files to add (from donor `325aeac`):**

| Donor path | Org-repo path |
|---|---|
| `__tests__/src/fund-typed-errors.test.ts` | `__tests__/src/fund-typed-errors.test.ts` |
| `__tests__/src/fund-error-recovery.test.ts` | `__tests__/src/fund-error-recovery.test.ts` |

**Acceptance:**
1. `bun run check` green.
2. `__tests__/src/fund-typed-errors.test.ts` passes — UtxoStaleError, SplitInProgressError, PoolExhaustedError all surface correctly.
3. The donor's behaviour at `325aeac` is fully reproduced.

**Commit message:** `feat: add stale-utxo recovery and auto-refill`

---

### PR7 — Integration test harness *(stacked, ~400 LOC)*

**Sub-agent goal:** Ship Docker/compose stack and the end-to-end test,
with a separate `test:integration` script.

**Base:** `pr-6-resilience`

**Files to add (from donor `325aeac`):**

| Donor path | Org-repo path |
|---|---|
| `integration/docker-compose.yml` | `integration/docker-compose.yml` |
| `integration/privnet.yml` | `integration/privnet.yml` |
| `integration/integration.test.ts` | `integration/integration.test.ts` |

**Files to modify:**
- `package.json` — add `"test:integration": "bun test integration/integration.test.ts"`.
- `Makefile` — add `integration-up`, `integration-down`, `integration-test` targets if not already present from PR0.
- `README.md` — add "Running integration tests" section pointing at the Makefile targets.

**Optional within this PR (defer if risky):**
- `.github/workflows/ci.yml` — add an integration job using
  `docker/setup-buildx-action` + `docker compose up -d` + the
  `test:integration` script. If this proves flaky on first attempt,
  defer to a follow-up PR; do NOT block PR7 on green CI for the
  integration job.

**Acceptance:**
1. Locally: `cd integration && docker compose up -d && bun run test:integration` green.
2. `bun run check` (unit-only) still green.

**Commit message:** `test: add Dockerized integration test harness`

---

### PR8 — Project docs *(stacked, ~700 LOC)*

**Sub-agent goal:** Final polish — project-specific docs that
**complement** (do not duplicate) the public RFC.

**Base:** `pr-7-integration`

**Files to add (from donor `325aeac`):**

| Donor path | Org-repo path | Notes |
|---|---|---|
| `docs/OPENAPI.yaml` | `docs/OPENAPI.yaml` | RFC-aligned `ErrorResponse` shape. |
| `docs/AGENT-CONTRACT.md` | `docs/AGENT-CONTRACT.md` | Already references the public RFC. |
| `docs/INTEGRATION-GUIDE.md` | `docs/INTEGRATION-GUIDE.md` | |
| `docs/API.md` | `docs/API.md` | Or short pointer to OPENAPI.yaml. |

**Files to replace with donor's full version:**
- `README.md` — full version from donor.
- `CLAUDE.md` — full version from donor.
- `.env.example` — full version from donor (if not already).

**Explicitly NOT included:** `docs/rfc-integration-test-helper.md`. The
RFC lives at `HathorNetwork/rfcs`; vendoring it would create drift.
Every doc that needs to cite the RFC links to the canonical URL:
`https://github.com/HathorNetwork/rfcs/blob/master/projects/hathor-wallet-lib/0000-integration-test-helper.md`.

**Acceptance:**
1. `bun run check` green.
2. README and CLAUDE.md render correctly on GitHub.
3. Every link in OPENAPI/AGENT-CONTRACT/INTEGRATION-GUIDE/README resolves (manual eyeball).

**Commit message:** `docs: add project docs and complete README/CLAUDE`

---

## 4) Sub-agent dispatch playbook

When a future Claude Code session is asked to "implement PR-N", it
should:

1. **Read this plan file** and the brief for PR-N.
2. **Confirm donor SHA** is still `325aeac` (or get a fresher SHA from `~/code/hathor-integration-test-helper` `main` if work has continued there).
3. **Clone or attach to** the org repo `HathorNetwork/hathor-integration-test-helper`.
4. **Identify the base branch** (PR0/PR1: `main`; PR2-PR8: previous PR's branch).
5. **Spawn the implementing sub-agent** with a prompt derived from the relevant PR section above. Recommended sub-agent type: `general-purpose` for implementation work, then `pr-review-toolkit:code-reviewer` for self-review before pushing.
6. **Verify acceptance criteria** before opening the PR.
7. **Open the PR** via `gh pr create --base <base-branch>` per CLAUDE.md conventions: assign `tuliomir`, add the `tests` label if test-heavy, project 15 status "In Progress WIP".

### Sub-agent prompt template

Use this template when dispatching a sub-agent for any single PR (fill
in the `{{...}}` placeholders from the relevant PR brief):

> You are implementing **PR{{N}} — {{title}}** for the org repo
> `HathorNetwork/hathor-integration-test-helper`.
>
> **Donor:** files are in `~/code/hathor-integration-test-helper` at SHA
> `325aeac` (private repo: `tuliomir/hathor-integration-test-helper`).
> Read files directly from that path — they're on `main`.
>
> **Base branch (org repo):** `{{base-branch}}`
> **Target branch name:** `pr-{{N}}-{{slug}}`
>
> **Goal:** {{goal from the brief}}
>
> **Files to add/modify:** {{file table from the brief}}
>
> **Acceptance criteria:** {{list from the brief}}
>
> **Commit message:** `{{commit-message}}`. Per CLAUDE.md, sign with
> `--no-gpg-sign`. Title ≤50 chars; body wrapped at 72.
>
> **Steps:**
> 1. `cd` into the org-repo working dir, `git checkout {{base-branch}} && git pull`,
>    `git checkout -b pr-{{N}}-{{slug}}`.
> 2. Copy/author the files per the brief. Verify each is byte-identical
>    to donor where the brief says "verbatim", and a documented subset
>    where the brief says "subset" or "trim".
> 3. Run `bun install` if `bun.lock` changed, then `bun run check`. Iterate until green.
> 4. Run any acceptance smoke tests listed in the brief.
> 5. Commit (HEREDOC, single conventional-commit). Push.
> 6. `gh pr create --base {{base-branch}} --head pr-{{N}}-{{slug}}` with the
>    PR body skeleton from the brief. Assign `tuliomir`. Add labels per CLAUDE.md.
>
> **DO NOT** vendor the RFC into this repo. Link to the public URL.
> **DO NOT** open more than one PR per dispatch.
> **DO NOT** rebase/force-push other people's branches.

---

## 5) Stacked-PR mechanics

For PR2-PR8 stacked, the standard workflow is:

```sh
# Set up
cd <org-repo-clone>
git checkout main && git pull

# PR2
git checkout -b pr-2-wallet-endpoints
# ... commits ...
git push -u origin pr-2-wallet-endpoints
gh pr create --base main --head pr-2-wallet-endpoints --title "..." --body "..."

# PR3 (stacked on PR2)
git checkout -b pr-3-genesis
# ... commits ...
git push -u origin pr-3-genesis
gh pr create --base pr-2-wallet-endpoints --head pr-3-genesis --title "..." --body "..."

# Continue similarly for PR4-PR8.
```

When **PR2 merges to `main`** (squash, presumably), the chain has to
cascade. Two valid options:

**Option A — rebase chain:**
```sh
git fetch origin main
git checkout pr-3-genesis
git rebase --onto main pr-2-wallet-endpoints pr-3-genesis
git push --force-with-lease
gh pr edit pr-3-genesis --base main
# Then for pr-4-utxo-pool: rebase onto pr-3-genesis if it hasn't moved, etc.
```

**Option B — branch-tip reset (simpler when squash-merging):**
After PR2 squash-merges, the tip of `main` IS the squashed PR2 content,
so:
```sh
git checkout pr-3-genesis
git rebase main  # picks up the squashed commit; drops the original PR2 commits as duplicates
git push --force-with-lease
gh pr edit pr-3-genesis --base main
```

Either works. Option B is friendlier for solo work; Option A is
explicit about which commits are being preserved.

---

## 6) Critical donor file references

For sub-agents reading directly from the donor:

- `src/fund.service.ts:62-176` — `splitUtxo` (used in PR5 + PR6).
- `src/fund.service.ts:184-214` — `scheduleReservationRelease` (PR6 only).
- `src/fund.service.ts:230-279` — `rescanUtxoPool` (PR6 only).
- `src/fund.service.ts:387-407` — `triggerBackgroundRefill` (PR6 only).
- `src/utxo-pool.service.ts:39-58` — `reservedSet` invariant module state (PR4).
- `src/utxo-pool.service.ts:111-152` — `populateFromUtxos` excluding reserved set (PR4).
- `src/genesis.service.ts:38-59` — `TX_MIN_WEIGHT` override block (PR3).
- `src/genesis.service.ts:126-184` — `waitForUtxoUnlock` (used in PR5 startup).
- `src/log-context.ts` — entire file (PR1).
- `src/logger.ts:18-31` — `testName` enrichment from context (PR1).
- `src/app.ts:33-38` — `withObservability` wrapping handler in `runWithTestName` (PR2).
- `src/errors.ts` — entire file, all six RFC codes + INTERNAL_ERROR fallback (PR1).
- `src/http.ts:24-32` — `jsonError` and `jsonErrorFromService` (PR1).
- `docs/OPENAPI.yaml:349-372` — RFC `ErrorResponse` schema (PR8).

---

## 7) Verification per PR

Every PR must pass before opening:

```sh
bun install --frozen-lockfile
bun run typecheck
bun run test:unit
```

PR-specific smoke tests are in each brief's Acceptance section.

PR7 additionally requires the docker-compose stack:

```sh
cd integration && docker compose up -d
bun run test:integration
docker compose down -v
```

---

## 8) Risks and mitigations

| Risk | Likelihood | Mitigation |
|---|---|---|
| Rebase pain as PRs squash-merge into main | Medium | Each PR's diff is forward-only; rebases are mechanical. The conflict-prone files (`routes.ts`, `app.ts`, `index.ts`, `startup.ts`, `metrics.ts`) only grow append-only by design. |
| PR3's stub `utxo-pool.service.ts` feels redundant | Low | The alternative (forward-declaring the pool API in `routes.ts`) bleeds knowledge across PRs. The stub is the lesser evil and is replaced wholesale in PR4. |
| PR5/PR6 split is artificial-feeling | Low | Together they exceed 1.4K LOC, which is too much for one AI-reviewable PR. If reviewers push back on the split, the two can be merged into a single rebased PR5 trivially. |
| Donor SHA `325aeac` drifts forward (more fixes happen here) | Medium | Sub-agents should re-confirm donor SHA before each dispatch and prefer `main` of the donor at dispatch time. Update this plan's SHA reference when materially out of date. |
| Sub-agent vendors the RFC despite instructions | Low | Plan repeats the rule in PR0, PR8, and this section. Sub-agent prompt template restates it. |
| CI integration job is flaky on first try | Medium | PR7 makes the CI extension explicitly **optional within the PR**. Ship core integration harness first; CI integration is a follow-up. |

---

## 9) When this plan is "done"

PR8 merged to `main` of `HathorNetwork/hathor-integration-test-helper`,
with:

- All unit tests green in CI.
- Integration test harness working locally (CI integration job optional).
- README + CLAUDE.md + OPENAPI + AGENT-CONTRACT + INTEGRATION-GUIDE in place.
- Repo at `0.0.1`, no tags.
- This plan can then be archived or marked complete; the org repo
  becomes the source of truth for further work.
