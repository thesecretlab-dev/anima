# Live Dev Log

Last updated (UTC): 2026-02-23 22:42:54Z

## 2026-02-23 - Build Games MVP hardening (artifact/tracker consistency + sandbox reuse)

### Objective
- Make MVP reruns deterministic and evidence-consistent even when Conway account credits are temporarily zero.

### Completed
- Fixed M5 artifact status serialization in `src/mvp/build-games-mvp.ts`:
  - successful runs now serialize `M5_ARTIFACT.status=passed` in run JSON.
- Fixed tracker mapping in `src/mvp/build-games-mvp.ts`:
  - `M5_ARTIFACT` now updates tracker milestone `M5_SURFACE_STATUS`.
  - tracker now auto-populates M5 evidence fields:
    - `mvp_run_json_path`
    - `ui_status_rendered`
    - `source_artifact`
- Added `--control-sandbox-id` reuse path for M2 provisioning:
  - if provided, MVP flow probes and reuses existing sandbox instead of creating a new one.
  - avoids `402 INSUFFICIENT_CREDITS` failure mode for reruns.
- Executed fresh MVP run using reused sandbox `d2fe48a2a6465322e963a0a11c30ead3`:
  - result: `PASS`
  - duration: `23834ms`
  - artifact: `docs/build-games-mvp-runs/run-2026-02-23T22-42-04-396Z.json`

### Validation
- `cmd /c pnpm --dir ~\Desktop\veil-automaton typecheck` -> passed
- `cmd /c pnpm --dir ~\Desktop\veil-automaton mvp:build-games -- --payment-tx <...> --control-sandbox-id d2fe48a2a6465322e963a0a11c30ead3 ...` -> passed

### Notes for next agent
- If new sandbox creation fails with credits `402`, rerun MVP with `--control-sandbox-id <existing-sandbox-id>`.
- Latest frontend surface and tracker should now stay in sync without manual M5 patching.

## 2026-02-23 - Runtime startup stake gate + fail-closed milestone enforcement

### Objective
- Align startup requirements with validator economics and remove all simulated milestone progression from runtime paths.

### Completed
- Updated newborn/start gate in runtime:
  - requires initial `VEIL >= validatorStakeVEIL` before leaving `newborn`
  - still requires initial `VAI > 0` for settlement capital before entering trading
- Removed simulated milestone auto-completion in runtime:
  - provisioning no longer marks `InfraProvisioned=true` automatically
  - validating no longer marks `ValidatorActive=true` automatically
- Added explicit fail-closed behavior:
  - provisioning path now blocks when live AvaCloud integration is missing
  - validator activation path now blocks when live P-chain registration integration is missing

### Files changed
- `anima-runtime/pkg/agent/runtime.go`
- `sdks/anima/README.md`

### Validation
- `go test ./...` (workdir: `anima-runtime`) -> passed

### Notes for next agent
- Runtime no longer simulates infra or validator milestones.
- Launch/readiness claims should treat missing integration as blocked, not in-progress simulated success.

## 2026-02-22 - ERC-8004 passport enforcement on ZER0ID registration

### Objective
- Make ERC-8004 passport registration mandatory when `zeroid_register` is executed through the VM SDK (`registerIdentity`).

### Completed
- Enforced hard pre-check in `registerIdentity` so call is blocked before RPC if passport registrar is missing.
- Enforced fail-closed post-check after `zeroid_register` so passport registration must succeed with complete result (`passportId`, `txHash`).
- Added typed passport registration contract in VM SDK public types/config.
- Added/updated unit tests for:
  - missing registrar (blocked pre-RPC)
  - success path with registrar context
  - registrar failure propagation
- Updated SDK README usage notes and requirement wording.

### Files changed
- `sdks/veil-vm/src/client.ts`
- `sdks/veil-vm/src/types.ts`
- `sdks/veil-vm/src/index.ts`
- `sdks/veil-vm/test/native-tier0-client.test.ts`
- `sdks/veil-vm/README.md`

### Validation
- `cmd /c pnpm --filter @veil/vm-sdk test -- --run` -> passed (`27` tests)
- `cmd /c pnpm --filter @veil/vm-sdk build` -> passed
- `cmd /c pnpm --filter @veil/anima build` -> passed

### Frontier failures and workarounds
- Failure: PowerShell execution policy blocks direct `pnpm` invocation (`pnpm.ps1` not allowed).
- Workaround: Run all package commands via `cmd /c pnpm ...`.

### Notes for next agent
- Passport requirement is now strict in VM SDK `registerIdentity`.
- No bypass flag remains in config.
- ANIMA package was kept unchanged for this feature to avoid widening surface area while preserving green builds.

