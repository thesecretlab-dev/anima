import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { VeilChain } from "../veil/chain.js";
import { VEIL_CHAIN_CONFIG } from "../veil/constants.js";
import { VeilStaking } from "../veil/staking.js";
import { createWallet, loadWallet, walletExists, type VeilWallet } from "../veil/wallet.js";

export type SetupMode = "standard" | "developer";
export type RiskTemplate = "low" | "medium" | "high";
export type SovereignStage =
  | "requested"
  | "provisioning"
  | "staking"
  | "validating"
  | "trading_ready"
  | "active"
  | "failed";

type StageEvent = {
  stage: SovereignStage;
  timestamp: string;
  details?: string;
};

type WalletSource = "created" | "loaded";

type StakeResult = {
  success: boolean;
  txHash?: string;
  error?: string;
};

type ChainClient = {
  getHeight: () => Promise<number>;
};

type StakingClient = {
  stake: (amount: string, privateKey: string) => Promise<StakeResult>;
};

export interface DeveloperModeProofInput {
  enabled?: boolean;
  acknowledged?: boolean;
  acknowledgedAt?: string;
  walletAddress?: string;
  message?: string;
  signature?: string;
}

export interface SovereignBootstrapOptions {
  profileId?: string;
  setupMode?: SetupMode | string;
  riskTemplate?: RiskTemplate | string;
  codexLinked?: boolean;
  arbRiskMode?: string;
  arbRiskOverrideEnabled?: boolean;
  arbRiskAcknowledged?: boolean;
  developerMode?: DeveloperModeProofInput;
  walletPassphrase?: string;
  createWalletIfMissing?: boolean;
  stakeAmount?: string;
  activate?: boolean;
  veilRpcUrl?: string;
  veilChainId?: number;
  companionRpcUrl?: string;
  companionChainId?: number;
}

export interface SovereignProfile {
  schema: "anima.sovereign.profile.v1";
  profileId: string;
  createdAt: string;
  updatedAt: string;
  stage: SovereignStage;
  stageHistory: StageEvent[];
  setup: {
    mode: SetupMode;
    riskTemplate: RiskTemplate;
    codexLinked: boolean;
  };
  wallet: {
    address: string;
    source: WalletSource;
  };
  network: {
    veil: {
      rpcUrl: string;
      chainId: number;
      reachable: boolean;
      height: number | null;
      error: string | null;
    };
    companion: {
      rpcUrl: string | null;
      expectedChainId: number | null;
      observedChainId: number | null;
      reachable: boolean;
      matchesExpected: boolean | null;
      error: string | null;
    };
  };
  staking: {
    requested: boolean;
    amount: string | null;
    status: "skipped" | "submitted" | "failed";
    txHash: string | null;
    error: string | null;
  };
  risk: {
    mode: string;
    overrideEnabled: boolean;
    acknowledged: boolean;
    developerMode: {
      enabled: boolean;
      acknowledged: boolean;
      acknowledgedAt: string | null;
      walletAddress: string | null;
      messageHash: string | null;
      signaturePreview: string | null;
    };
  };
  capabilities: {
    tradingReady: boolean;
    active: boolean;
  };
  lastError: string | null;
}

export interface SovereignBootstrapResult {
  profile: SovereignProfile;
  profilePath: string;
}

export interface SovereignBootstrapDeps {
  walletExists: () => boolean;
  createWallet: (passphrase?: string) => Promise<VeilWallet>;
  loadWallet: (passphrase?: string) => Promise<VeilWallet>;
  createChain: (config: { rpcUrl: string; chainId: number }) => ChainClient;
  createStaking: (chain: ChainClient) => StakingClient;
  fetchCompanionChainId: (rpcUrl: string) => Promise<number>;
  now: () => Date;
}

type SovereignPolicyInput = {
  setupMode: SetupMode;
  riskTemplate: RiskTemplate;
  arbRiskMode: string;
  arbRiskOverrideEnabled: boolean;
  arbRiskAcknowledged: boolean;
  developerMode: {
    enabled: boolean;
    acknowledged: boolean;
    acknowledgedAt: string | null;
    walletAddress: string | null;
    message: string | null;
    signature: string | null;
  };
};

const DEFAULT_PROFILE_ID = "default";

function parseSetupMode(value: SetupMode | string | undefined): SetupMode {
  if (!value) {
    return "standard";
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "standard" || normalized === "developer") {
    return normalized;
  }
  throw new Error(`Invalid setup mode: ${value} (expected standard|developer)`);
}

function parseRiskTemplate(value: RiskTemplate | string | undefined): RiskTemplate {
  if (!value) {
    return "low";
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "low" || normalized === "medium" || normalized === "high") {
    return normalized;
  }
  throw new Error(`Invalid risk template: ${value} (expected low|medium|high)`);
}

function normalizeRiskMode(value: string | undefined, fallback: string): string {
  const normalized = (value || fallback).trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._:-]{2,63}$/u.test(normalized)) {
    throw new Error(
      `Invalid risk mode: ${value ?? fallback} (expected 3-64 chars and [a-z0-9._:-])`,
    );
  }
  return normalized;
}

function isLikelyEvmAddress(value: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/u.test(value);
}

function isLikelyWalletSignature(value: string): boolean {
  return /^0x[a-fA-F0-9]{130,}$/u.test(value);
}

function normalizeProfileId(value: string | undefined): string {
  const profileId = (value || DEFAULT_PROFILE_ID).trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/u.test(profileId)) {
    throw new Error(
      `Invalid profile id: ${value ?? ""} (expected 2-64 chars and [a-z0-9._-])`,
    );
  }
  return profileId;
}

function hashMessage(message: string): string {
  return crypto.createHash("sha256").update(message).digest("hex");
}

function normalizeIsoDate(value: string | undefined): string | null {
  if (!value) {
    return null;
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw new Error(`Invalid ISO datetime: ${value}`);
  }
  return new Date(timestamp).toISOString();
}

function validateSovereignPolicy(input: SovereignPolicyInput): void {
  if (input.setupMode === "standard" && input.arbRiskMode !== "no-risk") {
    throw new Error("standard setup mode only supports --arb-risk-mode no-risk");
  }

  if (
    input.arbRiskMode !== "no-risk" &&
    (!input.arbRiskOverrideEnabled || !input.arbRiskAcknowledged)
  ) {
    throw new Error(
      "non-default risk mode requires both --arb-risk-override-enabled and --arb-risk-acknowledged",
    );
  }

  if (input.setupMode !== "developer") {
    return;
  }

  if (!input.developerMode.enabled) {
    throw new Error("developer setup mode requires developer mode to be enabled");
  }
  if (!input.developerMode.acknowledged) {
    throw new Error("developer setup mode requires explicit acknowledgement");
  }
  if (!input.developerMode.acknowledgedAt) {
    throw new Error("developer setup mode requires acknowledgedAt timestamp");
  }
  if (!input.developerMode.walletAddress || !isLikelyEvmAddress(input.developerMode.walletAddress)) {
    throw new Error("developer setup mode requires a valid wallet address");
  }
  if (!input.developerMode.message || input.developerMode.message.trim().length < 24) {
    throw new Error("developer setup mode requires an acknowledgement message");
  }
  if (!input.developerMode.signature || !isLikelyWalletSignature(input.developerMode.signature)) {
    throw new Error("developer setup mode requires a wallet signature");
  }

  const normalizedMessage = input.developerMode.message.toLowerCase();
  const normalizedWallet = input.developerMode.walletAddress.toLowerCase();
  if (!normalizedMessage.includes(`wallet:${normalizedWallet}`)) {
    throw new Error("developer acknowledgement message must include wallet:<address>");
  }
  if (!normalizedMessage.includes(`risk_template:${input.riskTemplate}`)) {
    throw new Error("developer acknowledgement message must include risk_template:<tier>");
  }
}

export function resolveSovereignRootDir(homeDir: string = os.homedir()): string {
  return path.join(homeDir, ".anima", "sovereign");
}

export function resolveSovereignProfilePath(
  profileId: string,
  rootDir: string = resolveSovereignRootDir(),
): string {
  return path.join(rootDir, "profiles", `${normalizeProfileId(profileId)}.json`);
}

function ensureSovereignDirs(rootDir: string): void {
  fs.mkdirSync(path.join(rootDir, "profiles"), { recursive: true });
}

function appendSovereignEvent(
  rootDir: string,
  payload: { profileId: string; stage: SovereignStage; tradingReady: boolean; active: boolean },
): void {
  const eventPath = path.join(rootDir, "events.jsonl");
  const record = {
    timestamp: new Date().toISOString(),
    ...payload,
  };
  fs.appendFileSync(eventPath, `${JSON.stringify(record)}\n`);
}

function readProfile(profilePath: string): SovereignProfile | null {
  if (!fs.existsSync(profilePath)) {
    return null;
  }
  const raw = fs.readFileSync(profilePath, "utf8");
  return JSON.parse(raw) as SovereignProfile;
}

export function loadSovereignProfile(
  profileId: string,
  rootDir: string = resolveSovereignRootDir(),
): SovereignProfile | null {
  const profilePath = resolveSovereignProfilePath(profileId, rootDir);
  return readProfile(profilePath);
}

async function fetchCompanionChainId(rpcUrl: string): Promise<number> {
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_chainId",
      params: [],
    }),
  });
  if (!response.ok) {
    throw new Error(`Companion RPC HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    result?: string | number;
    error?: { message?: string };
  };
  if (payload.error?.message) {
    throw new Error(payload.error.message);
  }
  if (typeof payload.result === "number" && Number.isFinite(payload.result)) {
    return payload.result;
  }
  if (typeof payload.result === "string") {
    if (payload.result.startsWith("0x")) {
      return Number.parseInt(payload.result.slice(2), 16);
    }
    return Number.parseInt(payload.result, 10);
  }
  throw new Error("Companion RPC returned no chain id");
}

const defaultDeps: SovereignBootstrapDeps = {
  walletExists,
  createWallet,
  loadWallet,
  createChain: (config) => new VeilChain(config),
  createStaking: (chain) => new VeilStaking(chain as VeilChain),
  fetchCompanionChainId,
  now: () => new Date(),
};

export async function bootstrapSovereignAgent(
  options: SovereignBootstrapOptions,
  depsOverride: Partial<SovereignBootstrapDeps> = {},
): Promise<SovereignBootstrapResult> {
  const deps: SovereignBootstrapDeps = {
    ...defaultDeps,
    ...depsOverride,
  };

  const profileId = normalizeProfileId(options.profileId);
  const rootDir = resolveSovereignRootDir();
  ensureSovereignDirs(rootDir);

  const setupMode = parseSetupMode(options.setupMode);
  const riskTemplate = parseRiskTemplate(options.riskTemplate);
  const codexLinked = options.codexLinked ?? true;

  const arbRiskMode = normalizeRiskMode(
    options.arbRiskMode,
    setupMode === "developer" ? "outside-template" : "no-risk",
  );
  const arbRiskOverrideEnabled = options.arbRiskOverrideEnabled ?? setupMode === "developer";
  const arbRiskAcknowledged = options.arbRiskAcknowledged ?? setupMode === "developer";

  const developerMode = {
    enabled: options.developerMode?.enabled ?? setupMode === "developer",
    acknowledged: options.developerMode?.acknowledged ?? setupMode === "developer",
    acknowledgedAt: normalizeIsoDate(options.developerMode?.acknowledgedAt),
    walletAddress: options.developerMode?.walletAddress ?? null,
    message: options.developerMode?.message ?? null,
    signature: options.developerMode?.signature ?? null,
  };

  validateSovereignPolicy({
    setupMode,
    riskTemplate,
    arbRiskMode,
    arbRiskOverrideEnabled,
    arbRiskAcknowledged,
    developerMode,
  });

  const existingProfile = loadSovereignProfile(profileId, rootDir);
  const startedAt = deps.now().toISOString();
  const stageHistory: StageEvent[] = existingProfile?.stageHistory
    ? [...existingProfile.stageHistory]
    : [];
  const pushStage = (stage: SovereignStage, details?: string) => {
    stageHistory.push({
      stage,
      timestamp: deps.now().toISOString(),
      ...(details ? { details } : {}),
    });
  };
  pushStage("requested", "bootstrap started");

  const shouldCreateWallet = options.createWalletIfMissing ?? true;
  let walletSource: WalletSource = "loaded";
  let wallet: VeilWallet;
  if (deps.walletExists()) {
    wallet = await deps.loadWallet(options.walletPassphrase);
  } else {
    if (!shouldCreateWallet) {
      throw new Error("wallet is missing and createWalletIfMissing is false");
    }
    wallet = await deps.createWallet(options.walletPassphrase);
    walletSource = "created";
  }
  pushStage("provisioning", walletSource === "created" ? "wallet created" : "wallet loaded");

  const veilRpcUrl = options.veilRpcUrl || process.env.ANIMA_VEIL_RPC || VEIL_CHAIN_CONFIG.rpc.local;
  const veilChainId = options.veilChainId || VEIL_CHAIN_CONFIG.chainId;
  const companionRpcUrl = options.companionRpcUrl || process.env.ANIMA_COMPANION_RPC || null;
  const companionChainId = options.companionChainId ?? null;
  const activate = options.activate ?? true;

  const chainClient = deps.createChain({ rpcUrl: veilRpcUrl, chainId: veilChainId });
  const stakingClient = deps.createStaking(chainClient);

  const stakeAmount = options.stakeAmount?.trim() || null;
  let stakeStatus: "skipped" | "submitted" | "failed" = "skipped";
  let stakeTxHash: string | null = null;
  let stakeError: string | null = null;
  if (stakeAmount) {
    const result = await stakingClient.stake(stakeAmount, wallet.privateKey);
    if (result.success) {
      stakeStatus = "submitted";
      stakeTxHash = result.txHash || null;
      pushStage("staking", stakeTxHash ? `stake submitted ${stakeTxHash}` : "stake submitted");
    } else {
      stakeStatus = "failed";
      stakeError = result.error || "stake transaction failed";
    }
  }

  let veilReachable = false;
  let veilHeight: number | null = null;
  let veilError: string | null = null;
  try {
    veilHeight = await chainClient.getHeight();
    veilReachable = true;
  } catch (error) {
    veilError = error instanceof Error ? error.message : String(error);
  }

  let companionReachable = false;
  let companionObservedChainId: number | null = null;
  let companionMatchesExpected: boolean | null = null;
  let companionError: string | null = null;
  if (!companionRpcUrl) {
    companionError = "Companion RPC is not configured";
  } else {
    try {
      companionObservedChainId = await deps.fetchCompanionChainId(companionRpcUrl);
      companionReachable = true;
      if (companionChainId == null) {
        companionMatchesExpected = null;
      } else {
        companionMatchesExpected = companionObservedChainId === companionChainId;
      }
    } catch (error) {
      companionError = error instanceof Error ? error.message : String(error);
    }
  }

  pushStage(
    "validating",
    [
      `veil:${veilReachable ? "ok" : "down"}`,
      `companion:${companionReachable ? "ok" : "down"}`,
      `risk:${arbRiskMode}`,
    ].join(" "),
  );

  const companionGatePassed =
    companionReachable &&
    (companionChainId == null ||
      (companionObservedChainId != null && companionObservedChainId === companionChainId));
  const stakeGatePassed = stakeStatus !== "failed";
  const tradingReady = veilReachable && companionGatePassed && codexLinked && stakeGatePassed;

  if (tradingReady) {
    pushStage("trading_ready", "all launch gates passed");
  }

  const active = activate && tradingReady;
  if (active) {
    pushStage("active", "agent activated");
  }

  let stage: SovereignStage = "validating";
  if (active) {
    stage = "active";
  } else if (tradingReady) {
    stage = "trading_ready";
  } else if (stakeStatus === "failed") {
    stage = "failed";
  }

  const profile: SovereignProfile = {
    schema: "anima.sovereign.profile.v1",
    profileId,
    createdAt: existingProfile?.createdAt || startedAt,
    updatedAt: deps.now().toISOString(),
    stage,
    stageHistory,
    setup: {
      mode: setupMode,
      riskTemplate,
      codexLinked,
    },
    wallet: {
      address: wallet.address,
      source: walletSource,
    },
    network: {
      veil: {
        rpcUrl: veilRpcUrl,
        chainId: veilChainId,
        reachable: veilReachable,
        height: veilHeight,
        error: veilError,
      },
      companion: {
        rpcUrl: companionRpcUrl,
        expectedChainId: companionChainId,
        observedChainId: companionObservedChainId,
        reachable: companionReachable,
        matchesExpected: companionMatchesExpected,
        error: companionError,
      },
    },
    staking: {
      requested: stakeAmount != null,
      amount: stakeAmount,
      status: stakeStatus,
      txHash: stakeTxHash,
      error: stakeError,
    },
    risk: {
      mode: arbRiskMode,
      overrideEnabled: arbRiskOverrideEnabled,
      acknowledged: arbRiskAcknowledged,
      developerMode: {
        enabled: developerMode.enabled,
        acknowledged: developerMode.acknowledged,
        acknowledgedAt: developerMode.acknowledgedAt,
        walletAddress: developerMode.walletAddress,
        messageHash: developerMode.message ? hashMessage(developerMode.message) : null,
        signaturePreview: developerMode.signature ? developerMode.signature.slice(0, 18) : null,
      },
    },
    capabilities: {
      tradingReady,
      active,
    },
    lastError: stakeError || veilError || companionError,
  };

  const profilePath = resolveSovereignProfilePath(profileId, rootDir);
  fs.writeFileSync(profilePath, JSON.stringify(profile, null, 2), "utf8");
  appendSovereignEvent(rootDir, {
    profileId,
    stage: profile.stage,
    tradingReady: profile.capabilities.tradingReady,
    active: profile.capabilities.active,
  });

  return {
    profile,
    profilePath,
  };
}
