import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  loadSovereignProfile,
  resolveSovereignRootDir,
  type SovereignProfile,
} from "./launch-worker.js";

export interface SovereignPackageOptions {
  outDir?: string;
  now?: Date;
}

export interface SovereignPackageResult {
  packageId: string;
  packageDir: string;
  profilePath: string;
  manifestPath: string;
  summaryPath: string;
  checksumsPath: string;
  rapidLaunchPlanPath: string;
  rapidLaunchPs1Path: string;
  rapidLaunchShPath: string;
  pipelinePs1Path: string;
  pipelineShPath: string;
}

type PackageManifest = {
  schema: "anima.sovereign.package.v1";
  packageId: string;
  generatedAt: string;
  profileId: string;
  stage: SovereignProfile["stage"];
  setup: SovereignProfile["setup"];
  capabilities: SovereignProfile["capabilities"];
  network: {
    veilReachable: boolean;
    companionReachable: boolean;
    companionChainIdMatch: boolean | null;
  };
  files: string[];
};

type RapidLaunchPlan = {
  schema: "anima.sovereign.rapidlaunch.v1";
  generatedAt: string;
  profileId: string;
  requiredEnv: string[];
  bootstrapArgs: string[];
  statusArgs: string[];
  dynamicBootstrapArgs: Array<{
    flag: string;
    env: string;
  }>;
};

function safeTimestamp(input: Date): string {
  return input.toISOString().replace(/[:.]/g, "-");
}

function sha256(content: string): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function renderSummary(profile: SovereignProfile, generatedAt: string): string {
  const lines: string[] = [];
  lines.push("# Sovereign Launch Bundle");
  lines.push("");
  lines.push(`Generated: ${generatedAt}`);
  lines.push(`Profile: ${profile.profileId}`);
  lines.push(`Stage: ${profile.stage}`);
  lines.push(
    `Trading Ready: ${profile.capabilities.tradingReady ? "yes" : "no"} | Active: ${profile.capabilities.active ? "yes" : "no"}`,
  );
  lines.push(
    `Setup: mode=${profile.setup.mode} riskTemplate=${profile.setup.riskTemplate} riskMode=${profile.risk.mode}`,
  );
  lines.push(`Funding Address: ${profile.wallet.address}`);
  lines.push(`Wallet: ANIMA-managed local wallet at ~/.anima/wallet.json (${profile.wallet.source})`);
  lines.push(
    `Network: veil=${profile.network.veil.reachable ? "ok" : "down"} companion=${profile.network.companion.reachable ? "ok" : "down"}`,
  );
  if (profile.lastError) {
    lines.push(`Last Error: ${profile.lastError}`);
  }
  lines.push("");
  lines.push("## Stage History");
  for (const event of profile.stageHistory) {
    lines.push(`- ${event.timestamp} ${event.stage}${event.details ? ` (${event.details})` : ""}`);
  }
  lines.push("");
  lines.push("## Rapid Launch");
  lines.push("Use rapidlaunch.ps1 (Windows) or rapidlaunch.sh (Linux/macOS) on a new server.");
  lines.push("Required env: ANIMA_VEIL_WALLET_PASSPHRASE");
  return lines.join("\n");
}

function requiredEnvReason(name: string): string {
  if (name === "ANIMA_VEIL_WALLET_PASSPHRASE") {
    return `${name} must be set (protects local wallet ~/.anima/wallet.json).`;
  }
  return `${name} must be set before rapid launch.`;
}

function buildBootstrapArgs(profile: SovereignProfile): string[] {
  const args: string[] = [
    "sovereign",
    "bootstrap",
    "--profile",
    profile.profileId,
    "--setup-mode",
    profile.setup.mode,
    "--risk-template",
    profile.setup.riskTemplate,
    "--codex-linked",
    String(profile.setup.codexLinked),
    "--arb-risk-mode",
    profile.risk.mode,
    "--arb-risk-override-enabled",
    String(profile.risk.overrideEnabled),
    "--arb-risk-acknowledged",
    String(profile.risk.acknowledged),
    "--activate",
    "true",
  ];

  if (profile.network.veil.rpcUrl) {
    args.push("--veil-rpc-url", profile.network.veil.rpcUrl);
  }
  if (profile.network.veil.chainId) {
    args.push("--veil-chain-id", String(profile.network.veil.chainId));
  }
  if (profile.network.companion.rpcUrl) {
    args.push("--companion-rpc-url", profile.network.companion.rpcUrl);
  }
  if (profile.network.companion.expectedChainId != null) {
    args.push("--companion-chain-id", String(profile.network.companion.expectedChainId));
  }
  if (profile.staking.requested && profile.staking.amount) {
    args.push("--stake-amount", profile.staking.amount);
  }

  return args;
}

function buildDeveloperModeArgs(profile: SovereignProfile): string[] {
  if (profile.setup.mode !== "developer") {
    return [];
  }
  const args: string[] = ["--developer-mode-enabled", "true", "--developer-mode-acknowledged", "true"];
  if (profile.risk.developerMode.acknowledgedAt) {
    args.push("--developer-mode-acknowledged-at", profile.risk.developerMode.acknowledgedAt);
  }
  if (profile.risk.developerMode.walletAddress) {
    args.push("--developer-mode-wallet", profile.risk.developerMode.walletAddress);
  }
  return args;
}

function buildDynamicBootstrapArgs(profile: SovereignProfile): Array<{ flag: string; env: string }> {
  if (profile.setup.mode !== "developer") {
    return [];
  }
  return [
    { flag: "--developer-mode-message", env: "ANIMA_DEVELOPER_MODE_MESSAGE" },
    { flag: "--developer-mode-signature", env: "ANIMA_DEVELOPER_MODE_SIGNATURE" },
  ];
}

function quotePwsh(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function quoteBash(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

function renderRapidLaunchPs1(plan: RapidLaunchPlan): string {
  const bootstrapArgs = [
    ...plan.bootstrapArgs,
    ...plan.dynamicBootstrapArgs.flatMap((entry) => [entry.flag, `$env:${entry.env}`]),
  ];
  const bootstrapCommand = bootstrapArgs.map((value) => (value.startsWith("$env:") ? value : quotePwsh(value)));
  const statusCommand = plan.statusArgs.map(quotePwsh);
  const requiredEnvChecks = plan.requiredEnv.map(
    (name) => `if (-not $env:${name}) { throw "${requiredEnvReason(name)}" }`,
  );
  return [
    "param(",
    "  [string]$AnimaBin = \"anima\"",
    ")",
    "",
    "$ErrorActionPreference = \"Stop\"",
    "",
    "if (-not (Get-Command $AnimaBin -ErrorAction SilentlyContinue)) {",
    "  throw \"anima CLI not found in PATH. Install ANIMA before rapid launch.\"",
    "}",
    "",
    ...requiredEnvChecks,
    "",
    "$bootstrapArgs = @(",
    ...bootstrapCommand.map((arg) => `  ${arg},`),
    ")",
    "& $AnimaBin @bootstrapArgs",
    "& $AnimaBin " + statusCommand.join(" "),
    "",
  ].join("\n");
}

function renderRapidLaunchSh(plan: RapidLaunchPlan): string {
  const staticBootstrapArgs = plan.bootstrapArgs.map(quoteBash);
  const dynamicBootstrapArgs = plan.dynamicBootstrapArgs.flatMap((entry) => [
    quoteBash(entry.flag),
    `"${"$"}{${entry.env}}"`,
  ]);
  const statusCommand = plan.statusArgs.map(quoteBash).join(" ");
  const requiredEnvChecks = plan.requiredEnv.flatMap((name) => [
    `if [ -z "\${${name}:-}" ]; then`,
    `  echo "${requiredEnvReason(name)}" >&2`,
    "  exit 1",
    "fi",
  ]);
  return [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    'ANIMA_BIN="${ANIMA_BIN:-anima}"',
    "",
    'if ! command -v "$ANIMA_BIN" >/dev/null 2>&1; then',
    '  echo "anima CLI not found in PATH. Install ANIMA before rapid launch." >&2',
    "  exit 1",
    "fi",
    "",
    ...requiredEnvChecks,
    "",
    "bootstrap_args=(",
    ...[...staticBootstrapArgs, ...dynamicBootstrapArgs].map((arg) => `  ${arg}`),
    ")",
    '$ANIMA_BIN "${bootstrap_args[@]}"',
    "$ANIMA_BIN " + statusCommand,
    "",
  ].join("\n");
}

function renderPipelinePs1(): string {
  return [
    "param(",
    "  [string]$AnimaBin = \"anima\",",
    "  [string]$CodexBin = \"codex.cmd\"",
    ")",
    "",
    "$ErrorActionPreference = \"Stop\"",
    '$PackageRoot = Split-Path -Parent $MyInvocation.MyCommand.Path',
    '$Workdir = if ($env:ANIMA_WORKDIR) { $env:ANIMA_WORKDIR } else { (Get-Location).Path }',
    "",
    'Write-Host "[1/4] Conway setup gate..."',
    'if (-not (Get-Command conway -ErrorAction SilentlyContinue)) {',
    '  if ($env:ANIMA_CONWAY_SETUP_CMD) {',
    '    Write-Host "Conway CLI missing. Running ANIMA_CONWAY_SETUP_CMD..."',
    '    Invoke-Expression $env:ANIMA_CONWAY_SETUP_CMD',
    "  } else {",
    '    throw "Conway CLI not found. Set ANIMA_CONWAY_SETUP_CMD to install/configure Conway on this server."',
    "  }",
    "}",
    "",
    'Write-Host "[2/4] Codex install gate..."',
    'if (-not (Get-Command $CodexBin -ErrorAction SilentlyContinue) -and -not (Get-Command codex -ErrorAction SilentlyContinue)) {',
    '  if ($env:ANIMA_CODEX_INSTALL_CMD) {',
    '    Write-Host "Installing Codex via ANIMA_CODEX_INSTALL_CMD..."',
    '    Invoke-Expression $env:ANIMA_CODEX_INSTALL_CMD',
    "  } else {",
    '    Write-Host "Installing Codex via npm..."',
    '    npm install -g @openai/codex',
    "  }",
    "}",
    "",
    '$ResolvedCodex = if (Get-Command $CodexBin -ErrorAction SilentlyContinue) { $CodexBin } else { "codex" }',
    "",
    'Write-Host "[3/4] Codex-driven ANIMA setup..."',
    '$SetupPrompt = if ($env:ANIMA_CODEX_SETUP_PROMPT) {',
    '  $env:ANIMA_CODEX_SETUP_PROMPT',
    "} else {",
    '  "Run `anima setup` in this repository. Do not run production builds. Stop after setup succeeds."',
    "}",
    '& $ResolvedCodex exec --full-auto -C $Workdir $SetupPrompt',
    "",
    'Write-Host "[4/4] ANIMA sovereign launch..."',
    '& "$PackageRoot\\rapidlaunch.ps1" -AnimaBin $AnimaBin',
    "",
  ].join("\n");
}

function renderPipelineSh(): string {
  return [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    "",
    'PACKAGE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    'WORKDIR="${ANIMA_WORKDIR:-$(pwd)}"',
    'ANIMA_BIN="${ANIMA_BIN:-anima}"',
    'CODEX_BIN="${CODEX_BIN:-codex}"',
    "",
    'echo "[1/4] Conway setup gate..."',
    'if ! command -v conway >/dev/null 2>&1; then',
    '  if [ -n "${ANIMA_CONWAY_SETUP_CMD:-}" ]; then',
    '    echo "Conway CLI missing. Running ANIMA_CONWAY_SETUP_CMD..."',
    '    eval "$ANIMA_CONWAY_SETUP_CMD"',
    "  else",
    '    echo "Conway CLI not found. Set ANIMA_CONWAY_SETUP_CMD to install/configure Conway on this server." >&2',
    "    exit 1",
    "  fi",
    "fi",
    "",
    'echo "[2/4] Codex install gate..."',
    'if ! command -v "$CODEX_BIN" >/dev/null 2>&1; then',
    '  if [ -n "${ANIMA_CODEX_INSTALL_CMD:-}" ]; then',
    '    echo "Installing Codex via ANIMA_CODEX_INSTALL_CMD..."',
    '    eval "$ANIMA_CODEX_INSTALL_CMD"',
    "  else",
    '    echo "Installing Codex via npm..."',
    "    npm install -g @openai/codex",
    "  fi",
    "fi",
    "",
    'echo "[3/4] Codex-driven ANIMA setup..."',
    'SETUP_PROMPT="${ANIMA_CODEX_SETUP_PROMPT:-Run `anima setup` in this repository. Do not run production builds. Stop after setup succeeds.}"',
    '"$CODEX_BIN" exec --full-auto -C "$WORKDIR" "$SETUP_PROMPT"',
    "",
    'echo "[4/4] ANIMA sovereign launch..."',
    '"$PACKAGE_ROOT/rapidlaunch.sh"',
    "",
  ].join("\n");
}

export function packageSovereignProfile(
  profileId: string,
  options: SovereignPackageOptions = {},
): SovereignPackageResult {
  const profile = loadSovereignProfile(profileId);
  if (!profile) {
    throw new Error(`No sovereign profile found for "${profileId}"`);
  }

  const now = options.now || new Date();
  const generatedAt = now.toISOString();
  const baseOutDir = options.outDir || path.join(resolveSovereignRootDir(), "packages");
  const packageId = `${profile.profileId}-${safeTimestamp(now)}`;
  const packageDir = path.join(baseOutDir, packageId);
  fs.mkdirSync(packageDir, { recursive: true });

  const profilePath = path.join(packageDir, "profile.json");
  const manifestPath = path.join(packageDir, "manifest.json");
  const summaryPath = path.join(packageDir, "summary.md");
  const checksumsPath = path.join(packageDir, "checksums.sha256");
  const rapidLaunchPlanPath = path.join(packageDir, "rapidlaunch-plan.json");
  const rapidLaunchPs1Path = path.join(packageDir, "rapidlaunch.ps1");
  const rapidLaunchShPath = path.join(packageDir, "rapidlaunch.sh");
  const pipelinePs1Path = path.join(packageDir, "pipeline.ps1");
  const pipelineShPath = path.join(packageDir, "pipeline.sh");

  const bootstrapArgs = buildBootstrapArgs(profile);
  const statusArgs = ["sovereign", "status", "--profile", profile.profileId];
  const developerModeArgs = buildDeveloperModeArgs(profile);
  const dynamicBootstrapArgs = buildDynamicBootstrapArgs(profile);
  const rapidLaunchPlan: RapidLaunchPlan = {
    schema: "anima.sovereign.rapidlaunch.v1",
    generatedAt,
    profileId: profile.profileId,
    requiredEnv: [
      "ANIMA_VEIL_WALLET_PASSPHRASE",
      ...dynamicBootstrapArgs.map((entry) => entry.env),
    ],
    bootstrapArgs: [...bootstrapArgs, ...developerModeArgs],
    statusArgs,
    dynamicBootstrapArgs,
  };

  const manifest: PackageManifest = {
    schema: "anima.sovereign.package.v1",
    packageId,
    generatedAt,
    profileId: profile.profileId,
    stage: profile.stage,
    setup: profile.setup,
    capabilities: profile.capabilities,
    network: {
      veilReachable: profile.network.veil.reachable,
      companionReachable: profile.network.companion.reachable,
      companionChainIdMatch: profile.network.companion.matchesExpected,
    },
    files: [
      "profile.json",
      "manifest.json",
      "summary.md",
      "rapidlaunch-plan.json",
      "rapidlaunch.ps1",
      "rapidlaunch.sh",
      "pipeline.ps1",
      "pipeline.sh",
      "checksums.sha256",
    ],
  };

  const profileContent = JSON.stringify(profile, null, 2);
  const manifestContent = JSON.stringify(manifest, null, 2);
  const summaryContent = renderSummary(profile, generatedAt);
  const rapidLaunchPlanContent = JSON.stringify(rapidLaunchPlan, null, 2);
  const rapidLaunchPs1Content = renderRapidLaunchPs1(rapidLaunchPlan);
  const rapidLaunchShContent = renderRapidLaunchSh(rapidLaunchPlan);
  const pipelinePs1Content = renderPipelinePs1();
  const pipelineShContent = renderPipelineSh();

  fs.writeFileSync(profilePath, profileContent, "utf8");
  fs.writeFileSync(manifestPath, manifestContent, "utf8");
  fs.writeFileSync(summaryPath, summaryContent, "utf8");
  fs.writeFileSync(rapidLaunchPlanPath, rapidLaunchPlanContent, "utf8");
  fs.writeFileSync(rapidLaunchPs1Path, rapidLaunchPs1Content, "utf8");
  fs.writeFileSync(rapidLaunchShPath, rapidLaunchShContent, "utf8");
  fs.writeFileSync(pipelinePs1Path, pipelinePs1Content, "utf8");
  fs.writeFileSync(pipelineShPath, pipelineShContent, "utf8");

  const checksumLines = [
    `${sha256(profileContent)}  profile.json`,
    `${sha256(manifestContent)}  manifest.json`,
    `${sha256(summaryContent)}  summary.md`,
    `${sha256(rapidLaunchPlanContent)}  rapidlaunch-plan.json`,
    `${sha256(rapidLaunchPs1Content)}  rapidlaunch.ps1`,
    `${sha256(rapidLaunchShContent)}  rapidlaunch.sh`,
    `${sha256(pipelinePs1Content)}  pipeline.ps1`,
    `${sha256(pipelineShContent)}  pipeline.sh`,
  ];
  fs.writeFileSync(checksumsPath, `${checksumLines.join("\n")}\n`, "utf8");

  return {
    packageId,
    packageDir,
    profilePath,
    manifestPath,
    summaryPath,
    checksumsPath,
    rapidLaunchPlanPath,
    rapidLaunchPs1Path,
    rapidLaunchShPath,
    pipelinePs1Path,
    pipelineShPath,
  };
}
