import type { RuntimeEnv } from "../runtime.js";
import { defaultRuntime } from "../runtime.js";
import {
  bootstrapSovereignAgent,
  loadSovereignProfile,
  resolveSovereignProfilePath,
  type SovereignBootstrapOptions,
  type SovereignProfile,
} from "../sovereign/launch-worker.js";
import { formatCliCommand } from "../cli/command-format.js";
import { packageSovereignProfile } from "../sovereign/packaging.js";

type Booleanish = boolean | string | undefined;

export type SovereignBootstrapCliOptions = {
  profile?: string;
  setupMode?: string;
  riskTemplate?: string;
  codexLinked?: Booleanish;
  arbRiskMode?: string;
  arbRiskOverrideEnabled?: Booleanish;
  arbRiskAcknowledged?: Booleanish;
  developerModeEnabled?: Booleanish;
  developerModeAcknowledged?: Booleanish;
  developerModeAcknowledgedAt?: string;
  developerModeWallet?: string;
  developerModeMessage?: string;
  developerModeSignature?: string;
  walletPassphrase?: string;
  createWalletIfMissing?: Booleanish;
  stakeAmount?: string;
  activate?: Booleanish;
  veilRpcUrl?: string;
  veilChainId?: string;
  companionRpcUrl?: string;
  companionChainId?: string;
  json?: boolean;
};

export type SovereignStatusCliOptions = {
  profile?: string;
  json?: boolean;
};

export type SovereignPackageCliOptions = {
  profile?: string;
  outDir?: string;
  json?: boolean;
};

export type SovereignQuickstartCliOptions = {
  profile?: string;
  companionRpcUrl?: string;
  companionChainId?: string;
  stakeAmount?: string;
  activate?: Booleanish;
  codexLinked?: Booleanish;
  json?: boolean;
};

function parseBoolean(value: Booleanish, fallback: boolean): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  throw new Error(`Invalid boolean value: ${value}`);
}

function parseOptionalNumber(value: string | undefined, label: string): number | undefined {
  if (!value) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return parsed;
}

function toBootstrapOptions(cli: SovereignBootstrapCliOptions): SovereignBootstrapOptions {
  return {
    profileId: cli.profile,
    setupMode: cli.setupMode,
    riskTemplate: cli.riskTemplate,
    codexLinked: parseBoolean(cli.codexLinked, true),
    arbRiskMode: cli.arbRiskMode,
    arbRiskOverrideEnabled: parseBoolean(cli.arbRiskOverrideEnabled, false),
    arbRiskAcknowledged: parseBoolean(cli.arbRiskAcknowledged, false),
    developerMode: {
      enabled: parseBoolean(cli.developerModeEnabled, false),
      acknowledged: parseBoolean(cli.developerModeAcknowledged, false),
      acknowledgedAt: cli.developerModeAcknowledgedAt,
      walletAddress: cli.developerModeWallet,
      message: cli.developerModeMessage,
      signature: cli.developerModeSignature,
    },
    walletPassphrase: cli.walletPassphrase,
    createWalletIfMissing: parseBoolean(cli.createWalletIfMissing, true),
    stakeAmount: cli.stakeAmount,
    activate: parseBoolean(cli.activate, true),
    veilRpcUrl: cli.veilRpcUrl,
    veilChainId: parseOptionalNumber(cli.veilChainId, "veilChainId"),
    companionRpcUrl: cli.companionRpcUrl,
    companionChainId: parseOptionalNumber(cli.companionChainId, "companionChainId"),
  };
}

function summarizeBlockers(profile: SovereignProfile): string[] {
  const blockers: string[] = [];
  if (!profile.setup.codexLinked) {
    blockers.push("Codex link is disabled");
  }
  if (!profile.network.veil.reachable) {
    blockers.push(`VEIL RPC down (${profile.network.veil.error || "unknown error"})`);
  }
  if (!profile.network.companion.reachable) {
    blockers.push(`Companion RPC down (${profile.network.companion.error || "unknown error"})`);
  }
  if (profile.network.companion.matchesExpected === false) {
    blockers.push(
      `Companion chain id mismatch (expected ${profile.network.companion.expectedChainId}, got ${profile.network.companion.observedChainId})`,
    );
  }
  if (profile.staking.status === "failed") {
    blockers.push(`Staking failed (${profile.staking.error || "unknown error"})`);
  }
  return blockers;
}

function renderProfileSummary(profile: SovereignProfile, profilePath: string): string {
  const lines: string[] = [];
  lines.push(`Sovereign profile: ${profile.profileId}`);
  lines.push(`Profile path: ${profilePath}`);
  lines.push(`Funding address (C-Chain / EVM): ${profile.wallet.address}`);
  lines.push(`Wallet: ANIMA-managed local VEIL wallet (${profile.wallet.source}) at ~/.anima/wallet.json`);
  lines.push("Wallet passphrase env: ANIMA_VEIL_WALLET_PASSPHRASE");
  lines.push(`Stage: ${profile.stage}`);
  lines.push(
    `Trading ready: ${profile.capabilities.tradingReady ? "yes" : "no"} | Active: ${profile.capabilities.active ? "yes" : "no"}`,
  );
  lines.push(
    `Setup: mode=${profile.setup.mode} riskTemplate=${profile.setup.riskTemplate} riskMode=${profile.risk.mode}`,
  );
  lines.push(
    `Health: veil=${profile.network.veil.reachable ? "ok" : "down"} companion=${profile.network.companion.reachable ? "ok" : "down"}`,
  );
  const blockers = summarizeBlockers(profile);
  if (blockers.length > 0) {
    lines.push("Blocked by:");
    for (const blocker of blockers) {
      lines.push(`- ${blocker}`);
    }
  }
  return lines.join("\n");
}

export async function sovereignBootstrapCommand(
  opts: SovereignBootstrapCliOptions,
  runtime: RuntimeEnv = defaultRuntime,
): Promise<void> {
  try {
    const result = await bootstrapSovereignAgent(toBootstrapOptions(opts));
    if (opts.json) {
      runtime.log(
        JSON.stringify(
          {
            profilePath: result.profilePath,
            profile: result.profile,
          },
          null,
          2,
        ),
      );
      return;
    }

    runtime.log(renderProfileSummary(result.profile, result.profilePath));
    runtime.log(
      `Inspect: ${formatCliCommand(`anima sovereign status --profile ${result.profile.profileId}`)}`,
    );
  } catch (error) {
    runtime.error(`Sovereign bootstrap failed: ${error instanceof Error ? error.message : String(error)}`);
    runtime.exit(1);
  }
}

export async function sovereignStatusCommand(
  opts: SovereignStatusCliOptions,
  runtime: RuntimeEnv = defaultRuntime,
): Promise<void> {
  const profileId = opts.profile || "default";
  const profile = loadSovereignProfile(profileId);
  if (!profile) {
    runtime.error(
      `No sovereign profile found for "${profileId}". Run ${formatCliCommand(
        `anima sovereign bootstrap --profile ${profileId}`,
      )} first.`,
    );
    runtime.exit(1);
    return;
  }

  if (opts.json) {
    runtime.log(JSON.stringify(profile, null, 2));
    return;
  }

  runtime.log(renderProfileSummary(profile, resolveSovereignProfilePath(profileId)));
}

export async function sovereignPackageCommand(
  opts: SovereignPackageCliOptions,
  runtime: RuntimeEnv = defaultRuntime,
): Promise<void> {
  const profileId = opts.profile || "default";
  try {
    const packaged = packageSovereignProfile(profileId, {
      outDir: opts.outDir,
    });
    if (opts.json) {
      runtime.log(JSON.stringify(packaged, null, 2));
      return;
    }

    runtime.log(`Sovereign bundle packaged: ${packaged.packageId}`);
    runtime.log(`Bundle directory: ${packaged.packageDir}`);
    runtime.log(`Manifest: ${packaged.manifestPath}`);
    runtime.log(`Summary: ${packaged.summaryPath}`);
    runtime.log(`Rapid Launch Plan: ${packaged.rapidLaunchPlanPath}`);
    runtime.log(`Rapid Launch (PowerShell): ${packaged.rapidLaunchPs1Path}`);
    runtime.log(`Rapid Launch (Bash): ${packaged.rapidLaunchShPath}`);
    runtime.log(`End-to-end Pipeline (PowerShell): ${packaged.pipelinePs1Path}`);
    runtime.log(`End-to-end Pipeline (Bash): ${packaged.pipelineShPath}`);
    runtime.log(`Checksums: ${packaged.checksumsPath}`);
  } catch (error) {
    runtime.error(`Sovereign package failed: ${error instanceof Error ? error.message : String(error)}`);
    runtime.exit(1);
  }
}

export async function sovereignQuickstartCommand(
  opts: SovereignQuickstartCliOptions,
  runtime: RuntimeEnv = defaultRuntime,
): Promise<void> {
  const bootstrap: SovereignBootstrapCliOptions = {
    profile: opts.profile || "default",
    setupMode: "standard",
    riskTemplate: "low",
    codexLinked: parseBoolean(opts.codexLinked, true),
    arbRiskMode: "no-risk",
    arbRiskOverrideEnabled: false,
    arbRiskAcknowledged: false,
    activate: parseBoolean(opts.activate, true),
    companionRpcUrl: opts.companionRpcUrl,
    companionChainId: opts.companionChainId,
    stakeAmount: opts.stakeAmount,
    json: opts.json,
  };
  await sovereignBootstrapCommand(bootstrap, runtime);
}
