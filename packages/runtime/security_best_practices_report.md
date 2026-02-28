# Security Best Practices Report

## Executive Summary
- Reviewed the ANIMA native runtime (VEIL VM + ANIMA Agent) for Tier0 action plumbing, signer override routing, strict-private enforcement, and logging/secret handling. No critical/high findings were identified; a single medium-risk issue remains in how signer role hints are honored, and a couple of low-risk residual concerns persist.

## Findings

### Medium — Signer role hints are entrusted to unbounded Brain data
- **Location:** `sdks/anima/src/agent.ts:246-304`, `sdks/anima/src/agent.ts:552-594`
- **Evidence:** Every Tier0 action (`commit_order`, `reveal_batch`, etc.) relays the brain-supplied `action.signerRole` into `executeTier0ClientMethod`, which in turn calls `resolveTier0WriteOptions`. That helper simply routes the hint to whatever private key is configured under `config.signerRegistry.byRole` without any per-action allowlist or validation.
- **Impact:** A compromised or third-party brain can misroute any Tier0 request through **any** signer role that exists in the registry. If one of those roles is privileged (committee/operator/validator), the attacker now gains a full Tier0 execution channel under that identity, bypassing intended role separation. This can lead to unauthorized order commits, proof submissions, and even batch configuration changes.
- **Fix:** Reject or log unexpected signer roles per action. Maintain a per-action allowlist (e.g., Tier0 actions should only ever use the Tier0 operator key unless explicitly configured) before the Brain hint is honored. Alternatively, keep signer routing deterministic (mapping-only) and drop the Brain’s `signerRole` field altogether unless a trusted override flag is enabled.

## Residual Risks (Low)

- **Loose Tier0 request validation:** Tier0 payloads from the brain are forwarded untyped to `VeilClient` (`agent.ts:247-304`), so malformed `request` objects can trigger RPC failures or unexpected VM behavior. Consider schema validation or explicit request shaping before dispatching.
- **Logging surface:** Logs under `agent.ts:114-347` surface agent addresses, action types, and errors. None currently include secrets, but be cautious that future error `message`s (e.g., from `VeilClient.nativeCall`) may embed request payloads (encrypted envelopes, proofs). Avoid dumping raw error objects in production logging to eliminate accidental leaks.
