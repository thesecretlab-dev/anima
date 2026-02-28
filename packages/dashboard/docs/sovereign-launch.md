# Sovereign Launch

The `anima sovereign` command bootstraps a user-owned VEIL agent profile with fail-closed risk gates.

## One-time Setup

Run:

```bash
anima sovereign bootstrap \
  --profile main \
  --setup-mode standard \
  --risk-template low \
  --codex-linked true \
  --arb-risk-mode no-risk \
  --companion-rpc-url http://127.0.0.1:9650/ext/bc/C/rpc \
  --activate true
```

What this does:

1. Loads or creates the encrypted VEIL wallet.
2. Checks VEIL RPC and companion EVM RPC reachability.
3. Applies risk policy gates (default no-risk).
4. Writes profile state under `~/.anima/sovereign/profiles/<profile>.json`.
5. Activates only if all gates pass.

## Quickstart (Noob Path)

Use safe defaults in one command:

```bash
anima sovereign quickstart \
  --profile main \
  --companion-rpc-url http://127.0.0.1:9650/ext/bc/C/rpc
```

This always uses:

- `setup-mode=standard`
- `risk-template=low`
- `arb-risk-mode=no-risk`

## Wallet Model (Important)

`anima sovereign` uses an ANIMA-managed local wallet file:

- Path: `~/.anima/wallet.json`
- Encryption key: `ANIMA_VEIL_WALLET_PASSPHRASE`
- Address shown in status output is this wallet's EVM/C-Chain address

## Developer Override Mode

If a user wants to operate outside default risk templates, require explicit acknowledgement:

```bash
anima sovereign bootstrap \
  --profile dev \
  --setup-mode developer \
  --risk-template high \
  --arb-risk-mode outside-template \
  --arb-risk-override-enabled true \
  --arb-risk-acknowledged true \
  --developer-mode-enabled true \
  --developer-mode-acknowledged true \
  --developer-mode-acknowledged-at 2026-02-28T12:00:00.000Z \
  --developer-mode-wallet 0x... \
  --developer-mode-message "wallet:0x... risk_template:high ..." \
  --developer-mode-signature 0x...
```

If proof fields are missing, launch fails before activation.

## Inspect Status

Run:

```bash
anima sovereign status --profile main
```

Use `--json` on both commands for machine-readable output.

## Package a Launch Bundle

Create a release-style bundle (manifest, summary, checksums):

```bash
anima sovereign package --profile main
```

Output lands in `~/.anima/sovereign/packages/<profile>-<timestamp>/`.

For probe agents on new virtual servers:

1. Copy the package folder to the new server.
2. Set `ANIMA_VEIL_WALLET_PASSPHRASE`.
3. Run `pipeline.ps1` (Windows) or `pipeline.sh` (Linux/macOS).

The pipeline handles:

1. Conway setup gate
2. Codex install gate
3. Codex-driven `anima setup`
4. ANIMA sovereign VEIL launch

`rapidlaunch.*` scripts still exist for direct ANIMA-only launch.
The scripts execute deterministic bootstrap + status commands from `rapidlaunch-plan.json`.
If the package was built from a developer-mode profile, also set:

- `ANIMA_DEVELOPER_MODE_MESSAGE`
- `ANIMA_DEVELOPER_MODE_SIGNATURE`

Optional overrides for fully non-interactive server bring-up:

- `ANIMA_CONWAY_SETUP_CMD`
- `ANIMA_CODEX_INSTALL_CMD`
- `ANIMA_CODEX_SETUP_PROMPT`
- `ANIMA_WORKDIR`
