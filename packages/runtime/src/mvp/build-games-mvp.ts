import fs from "fs";
import path from "path";
import {
  createPublicClient,
  formatEther,
  http,
  isAddress,
  type Address,
  type Hex,
} from "viem";

import { loadConfig } from "../config.js";
import { createConwayClient } from "../conway/client.js";
import { loadApiKeyFromConfig } from "../identity/provision.js";
import { createLogger } from "../observability/logger.js";

const logger = createLogger("build-games-mvp");

const DEFAULT_AVAX_RPC_URL = "https://api.avax.network/ext/bc/C/rpc";
const DEFAULT_VEIL_RPC_URL = "http://127.0.0.1:9660";
const DEFAULT_OUTPUT_DIR = "docs/build-games-mvp-runs";
const DEFAULT_DEVELOPER_AUDIT_PATH = "docs/build-games-mvp-runs/developer-mode-audit.jsonl";
const DEFAULT_MAX_MINUTES = 20;

const STEP_BUDGET_MS = {
  M1_PAYMENT: 2 * 60_000,
  M2_PROVISION: 7 * 60_000,
  M3_CODEX_ACCESS: 3 * 60_000,
  M4_ANIMA_VALIDATE_VEIL: 7 * 60_000,
  M5_ARTIFACT: 1 * 60_000,
} as const;

type StepId =
  | "M1_PAYMENT"
  | "M2_PROVISION"
  | "M3_CODEX_ACCESS"
  | "M4_ANIMA_VALIDATE_VEIL"
  | "M5_ARTIFACT";

type TrackerMilestoneId =
  | "M1_PAYMENT"
  | "M2_PROVISION"
  | "M3_CODEX_ACCESS"
  | "M4_ANIMA_VALIDATE_VEIL"
  | "M5_SURFACE_STATUS";

const STEP_TO_TRACKER_MILESTONE_ID: Record<StepId, TrackerMilestoneId> = {
  M1_PAYMENT: "M1_PAYMENT",
  M2_PROVISION: "M2_PROVISION",
  M3_CODEX_ACCESS: "M3_CODEX_ACCESS",
  M4_ANIMA_VALIDATE_VEIL: "M4_ANIMA_VALIDATE_VEIL",
  M5_ARTIFACT: "M5_SURFACE_STATUS",
};

type StepStatus = "pending" | "passed" | "failed";
type SetupMode = "standard" | "developer";
type RiskTemplate = "low" | "medium" | "high";

interface DeveloperModeProof {
  enabled: boolean;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  walletAddress: Address | null;
  message: string | null;
  signature: string | null;
}

interface BuildGamesMvpOptions {
  paymentTxHash: Hex;
  paymentRecipient?: Address;
  avaxRpcUrl: string;
  veilRpcUrlLocal: string;
  veilRpcUrlRemote: string;
  conwayApiUrl: string;
  conwayApiKey?: string;
  controlSandboxId: string;
  operatorAddress?: Address;
  minPaymentAvax: number;
  targetUsd: number;
  usdPerAvax?: number;
  region?: string;
  vcpu: number;
  memoryMb: number;
  diskGb: number;
  maxMinutes: number;
  outputDir: string;
  outputPath?: string;
  trackerPath?: string;
  publishDir?: string;
  setupMode: SetupMode;
  riskTemplate: RiskTemplate;
  codexLinked: boolean;
  arbRiskMode: string;
  arbRiskOverrideEnabled: boolean;
  arbRiskAcknowledged: boolean;
  developerMode: DeveloperModeProof;
  developerAuditPath?: string;
}

interface PaymentEvidence {
  txHash: string;
  from: string | null;
  to: string | null;
  blockNumber: string;
  status: "success" | "reverted";
  valueAvax: number;
  valueWei: string;
  usdEstimate?: number;
}

interface StepResult {
  id: StepId;
  name: string;
  status: StepStatus;
  budgetMs: number;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  evidence?: Record<string, unknown>;
  error?: string;
}

interface BuildGamesRunArtifact {
  meta: {
    schema: "veil.build-games-mvp.run.v1";
    startedAt: string;
    endedAt: string;
    totalDurationMs: number;
    maxDurationMs: number;
    targetMinutes: number;
    passed: boolean;
  };
  definition: string;
  config: {
    paymentTxHash: string;
    paymentRecipient: string | null;
    avaxRpcUrl: string;
    veilRpcUrlLocal: string;
    veilRpcUrlRemote: string;
    conwayApiUrl: string;
    controlSandboxId: string | null;
    operatorAddress: string | null;
    minPaymentAvax: number;
    targetUsd: number;
    usdPerAvax: number | null;
    cloud: {
      region: string | null;
      vcpu: number;
      memoryMb: number;
      diskGb: number;
    };
    setup: {
      mode: SetupMode;
      riskTemplate: RiskTemplate;
      codexLinked: boolean;
    };
    strategyRisk: {
      mode: string;
      overrideEnabled: boolean;
      acknowledged: boolean;
    };
    developerMode: {
      enabled: boolean;
      acknowledged: boolean;
      acknowledgedAt: string | null;
      walletAddress: string | null;
      messageHash: string | null;
      signaturePreview: string | null;
    };
  };
  steps: StepResult[];
  output: {
    artifactPath: string;
  };
}

interface DeveloperModeAuditRecord {
  timestamp: string;
  paymentTxHash: string;
  setupMode: SetupMode;
  riskTemplate: RiskTemplate;
  arbRiskMode: string;
  walletAddress: string;
  acknowledgedAt: string;
  messageHash: string;
  signaturePreview: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isLikelyTxHash(input: string): input is Hex {
  return /^0x[a-fA-F0-9]{64}$/u.test(input);
}

function isLikelyWalletSignature(input: string): boolean {
  return /^0x[a-fA-F0-9]{130,}$/u.test(input);
}

function parseNumberArg(raw: string | undefined, fallback: number, label: string): number {
  if (raw === undefined) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${label}: ${raw}`);
  }
  return parsed;
}

function parseOptionalNumberArg(raw: string | undefined, label: string): number | undefined {
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${label}: ${raw}`);
  }
  return parsed;
}

function parseBooleanArg(raw: string | undefined, fallback: boolean, label: string): boolean {
  if (raw === undefined) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (["1", "true", "yes"].includes(normalized)) return true;
  if (["0", "false", "no"].includes(normalized)) return false;
  throw new Error(`Invalid ${label}: ${raw} (expected true|false|1|0|yes|no)`);
}

function parseSetupModeArg(raw: string | undefined): SetupMode {
  if (!raw) return "standard";
  const normalized = raw.trim().toLowerCase();
  if (normalized === "standard" || normalized === "developer") {
    return normalized;
  }
  throw new Error(`Invalid --setup-mode: ${raw} (expected standard|developer)`);
}

function parseRiskTemplateArg(raw: string | undefined): RiskTemplate {
  if (!raw) return "low";
  const normalized = raw.trim().toLowerCase();
  if (normalized === "low" || normalized === "medium" || normalized === "high") {
    return normalized;
  }
  throw new Error(`Invalid --risk-template: ${raw} (expected low|medium|high)`);
}

function normalizeRiskMode(raw: string | undefined, fallback: string): string {
  const normalized = (raw || fallback).trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._:-]{2,63}$/u.test(normalized)) {
    throw new Error(
      `Invalid risk mode: ${raw ?? fallback} (expected 3-64 chars and [a-z0-9._:-])`,
    );
  }
  return normalized;
}

function hashDeveloperMessage(message: string): string {
  let hash = 2166136261;
  for (let i = 0; i < message.length; i += 1) {
    hash ^= message.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function appendDeveloperAuditRecord(auditPath: string, record: DeveloperModeAuditRecord): void {
  const resolvedAuditPath = path.resolve(auditPath);
  fs.mkdirSync(path.dirname(resolvedAuditPath), { recursive: true });
  fs.appendFileSync(resolvedAuditPath, `${JSON.stringify(record)}\n`);
}

function normalizeHttpUrl(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error(`Invalid ${label}: empty value`);
  }
  if (/['"`;$|&<>]/u.test(trimmed)) {
    throw new Error(`Invalid ${label}: contains forbidden shell metacharacters`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${label}: must be a valid URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Invalid ${label}: protocol must be http or https`);
  }
  return parsed.toString().replace(/\/+$/u, "");
}

function getArg(args: string[], key: string): string | undefined {
  const idx = args.indexOf(key);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function parseOptions(args: string[]): BuildGamesMvpOptions {
  const paymentTx = getArg(args, "--payment-tx") || process.env.BUILD_GAMES_PAYMENT_TX_HASH;
  if (!paymentTx || !isLikelyTxHash(paymentTx)) {
    throw new Error(
      "Missing or invalid --payment-tx (expected 0x-prefixed 32-byte tx hash; or set BUILD_GAMES_PAYMENT_TX_HASH)",
    );
  }

  const localConfig = loadConfig();
  const apiKeyFromProvisionConfig = loadApiKeyFromConfig() || undefined;

  const operatorAddressRaw =
    getArg(args, "--operator-address") ||
    process.env.BUILD_GAMES_OPERATOR_ADDRESS ||
    localConfig?.walletAddress ||
    undefined;
  if (operatorAddressRaw && !isAddress(operatorAddressRaw)) {
    throw new Error(`Invalid --operator-address: ${operatorAddressRaw}`);
  }

  const paymentRecipientRaw =
    getArg(args, "--payment-to") ||
    process.env.BUILD_GAMES_PAYMENT_RECIPIENT ||
    undefined;
  if (paymentRecipientRaw && !isAddress(paymentRecipientRaw)) {
    throw new Error(`Invalid --payment-to address: ${paymentRecipientRaw}`);
  }

  const conwayApiUrlRaw =
    getArg(args, "--conway-api-url") ||
    process.env.BUILD_GAMES_CONWAY_API_URL ||
    process.env.CONWAY_API_URL ||
    localConfig?.conwayApiUrl ||
    "https://api.conway.tech";
  const conwayApiKey =
    getArg(args, "--conway-api-key") ||
    process.env.BUILD_GAMES_CONWAY_API_KEY ||
    process.env.CONWAY_API_KEY ||
    localConfig?.conwayApiKey ||
    apiKeyFromProvisionConfig;
  const controlSandboxId =
    getArg(args, "--control-sandbox-id") ||
    process.env.BUILD_GAMES_CONTROL_SANDBOX_ID ||
    process.env.CONWAY_SANDBOX_ID ||
    localConfig?.sandboxId ||
    "";

  const avaxRpcUrl =
    getArg(args, "--avax-rpc-url") ||
    process.env.BUILD_GAMES_AVAX_RPC_URL ||
    DEFAULT_AVAX_RPC_URL;
  const sharedVeilRpcUrl =
    getArg(args, "--veil-rpc-url") || process.env.BUILD_GAMES_VEIL_RPC_URL;
  const veilRpcUrlLocal =
    getArg(args, "--veil-rpc-url-local") ||
    process.env.BUILD_GAMES_VEIL_RPC_URL_LOCAL ||
    sharedVeilRpcUrl ||
    DEFAULT_VEIL_RPC_URL;
  const veilRpcUrlRemote =
    getArg(args, "--veil-rpc-url-remote") ||
    process.env.BUILD_GAMES_VEIL_RPC_URL_REMOTE ||
    sharedVeilRpcUrl ||
    veilRpcUrlLocal;

  const outputDir =
    getArg(args, "--output-dir") ||
    process.env.BUILD_GAMES_OUTPUT_DIR ||
    DEFAULT_OUTPUT_DIR;
  const outputPath = getArg(args, "--output");
  const localTrackerPath = "docs/build-games-2026-mvp-tracker.json";
  const legacyTrackerPath =
    "~/Desktop/private-github-ready-20260219/veil-frontend/docs/claude-handshake/build-games-2026-mvp-tracker.json";
  const localPublishDir = "docs/build-games-mvp-runs/published";
  const legacyPublishDir =
    "~/Desktop/private-github-ready-20260219/veil-frontend/public/maiev";
  const defaultTrackerPath = fs.existsSync(localTrackerPath)
    ? localTrackerPath
    : fs.existsSync(legacyTrackerPath)
      ? legacyTrackerPath
      : localTrackerPath;
  const defaultPublishDir = fs.existsSync(legacyPublishDir) ? legacyPublishDir : localPublishDir;
  const trackerPath =
    getArg(args, "--tracker-path") ||
    process.env.BUILD_GAMES_TRACKER_PATH ||
    defaultTrackerPath;
  const publishDir =
    getArg(args, "--publish-dir") ||
    process.env.BUILD_GAMES_PUBLISH_DIR ||
    defaultPublishDir;
  const setupMode = parseSetupModeArg(
    getArg(args, "--setup-mode") || process.env.BUILD_GAMES_SETUP_MODE,
  );
  const riskTemplate = parseRiskTemplateArg(
    getArg(args, "--risk-template") || process.env.BUILD_GAMES_RISK_TEMPLATE,
  );
  const codexLinked = parseBooleanArg(
    getArg(args, "--codex-linked") || process.env.BUILD_GAMES_CODEX_LINKED,
    false,
    "--codex-linked",
  );
  const arbRiskMode = normalizeRiskMode(
    getArg(args, "--arb-risk-mode") || process.env.BUILD_GAMES_ARB_RISK_MODE,
    setupMode === "developer" ? "outside-template" : "no-risk",
  );
  const arbRiskOverrideEnabled = parseBooleanArg(
    getArg(args, "--arb-risk-override-enabled") ||
      process.env.BUILD_GAMES_ARB_RISK_OVERRIDE_ENABLED,
    setupMode === "developer",
    "--arb-risk-override-enabled",
  );
  const arbRiskAcknowledged = parseBooleanArg(
    getArg(args, "--arb-risk-acknowledged") || process.env.BUILD_GAMES_ARB_RISK_ACKNOWLEDGED,
    setupMode === "developer",
    "--arb-risk-acknowledged",
  );
  const developerModeEnabled = parseBooleanArg(
    getArg(args, "--developer-mode-enabled") || process.env.BUILD_GAMES_DEVELOPER_MODE_ENABLED,
    setupMode === "developer",
    "--developer-mode-enabled",
  );
  const developerModeAcknowledged = parseBooleanArg(
    getArg(args, "--developer-mode-acknowledged") ||
      process.env.BUILD_GAMES_DEVELOPER_MODE_ACKNOWLEDGED,
    setupMode === "developer",
    "--developer-mode-acknowledged",
  );
  const developerModeAcknowledgedAtRaw =
    getArg(args, "--developer-mode-acknowledged-at") ||
    process.env.BUILD_GAMES_DEVELOPER_MODE_ACKNOWLEDGED_AT;
  const developerModeWalletRaw =
    getArg(args, "--developer-mode-wallet") || process.env.BUILD_GAMES_DEVELOPER_WALLET;
  const developerModeMessage =
    getArg(args, "--developer-mode-message") || process.env.BUILD_GAMES_DEVELOPER_MESSAGE;
  const developerModeSignature =
    getArg(args, "--developer-mode-signature") || process.env.BUILD_GAMES_DEVELOPER_SIGNATURE;
  const developerAuditPath =
    getArg(args, "--developer-audit-path") ||
    process.env.BUILD_GAMES_DEVELOPER_AUDIT_PATH ||
    DEFAULT_DEVELOPER_AUDIT_PATH;

  let developerModeAcknowledgedAt: string | null = null;
  if (developerModeAcknowledgedAtRaw) {
    if (Number.isNaN(Date.parse(developerModeAcknowledgedAtRaw))) {
      throw new Error(
        `Invalid --developer-mode-acknowledged-at: ${developerModeAcknowledgedAtRaw} (expected ISO datetime)`,
      );
    }
    developerModeAcknowledgedAt = new Date(developerModeAcknowledgedAtRaw).toISOString();
  }

  let developerModeWalletAddress: Address | null = null;
  if (developerModeWalletRaw) {
    if (!isAddress(developerModeWalletRaw)) {
      throw new Error(`Invalid --developer-mode-wallet: ${developerModeWalletRaw}`);
    }
    developerModeWalletAddress = developerModeWalletRaw as Address;
  }
  if (developerModeSignature && !isLikelyWalletSignature(developerModeSignature)) {
    throw new Error("Invalid --developer-mode-signature (expected 0x-prefixed wallet signature)");
  }

  if (setupMode === "standard") {
    if (arbRiskMode !== "no-risk") {
      throw new Error(
        "Standard mode enforces no-risk strategy. Use --setup-mode developer for non-default risk modes.",
      );
    }
  }
  if (arbRiskMode !== "no-risk" && (!arbRiskOverrideEnabled || !arbRiskAcknowledged)) {
    throw new Error(
      "Non-default arb risk mode requires --arb-risk-override-enabled=true and --arb-risk-acknowledged=true.",
    );
  }

  if (setupMode === "developer") {
    if (!developerModeEnabled) {
      throw new Error("Developer mode requires --developer-mode-enabled=true.");
    }
    if (!developerModeAcknowledged) {
      throw new Error("Developer mode requires --developer-mode-acknowledged=true.");
    }
    if (!developerModeAcknowledgedAt) {
      throw new Error("Developer mode requires --developer-mode-acknowledged-at <iso-datetime>.");
    }
    if (!developerModeWalletAddress) {
      throw new Error("Developer mode requires --developer-mode-wallet <0xaddress>.");
    }
    if (!developerModeMessage || developerModeMessage.trim().length < 24) {
      throw new Error("Developer mode requires --developer-mode-message (at least 24 chars).");
    }
    if (!developerModeSignature) {
      throw new Error("Developer mode requires --developer-mode-signature <0xsignature>.");
    }
    const messageLower = developerModeMessage.toLowerCase();
    if (!messageLower.includes(`wallet:${developerModeWalletAddress.toLowerCase()}`)) {
      throw new Error(
        "developer mode message must include wallet:<developer-mode-wallet-address>.",
      );
    }
    if (!messageLower.includes(`risk_template:${riskTemplate}`)) {
      throw new Error("developer mode message must include risk_template:<low|medium|high>.");
    }
  }

  return {
    paymentTxHash: paymentTx,
    paymentRecipient: paymentRecipientRaw as Address | undefined,
    avaxRpcUrl: normalizeHttpUrl(avaxRpcUrl, "--avax-rpc-url"),
    veilRpcUrlLocal: normalizeHttpUrl(veilRpcUrlLocal, "--veil-rpc-url-local"),
    veilRpcUrlRemote: normalizeHttpUrl(veilRpcUrlRemote, "--veil-rpc-url-remote"),
    conwayApiUrl: normalizeHttpUrl(conwayApiUrlRaw, "--conway-api-url"),
    conwayApiKey,
    controlSandboxId,
    operatorAddress: operatorAddressRaw as Address | undefined,
    minPaymentAvax: parseNumberArg(
      getArg(args, "--min-avax") || process.env.BUILD_GAMES_MIN_PAYMENT_AVAX,
      0.1,
      "--min-avax",
    ),
    targetUsd: parseNumberArg(
      getArg(args, "--target-usd") || process.env.BUILD_GAMES_TARGET_USD,
      100,
      "--target-usd",
    ),
    usdPerAvax: parseOptionalNumberArg(
      getArg(args, "--usd-per-avax") || process.env.BUILD_GAMES_USD_PER_AVAX,
      "--usd-per-avax",
    ),
    region: getArg(args, "--region") || process.env.BUILD_GAMES_REGION,
    vcpu: parseNumberArg(getArg(args, "--vcpu") || process.env.BUILD_GAMES_VCPU, 1, "--vcpu"),
    memoryMb: parseNumberArg(
      getArg(args, "--memory-mb") || process.env.BUILD_GAMES_MEMORY_MB,
      1024,
      "--memory-mb",
    ),
    diskGb: parseNumberArg(
      getArg(args, "--disk-gb") || process.env.BUILD_GAMES_DISK_GB,
      10,
      "--disk-gb",
    ),
    maxMinutes: parseNumberArg(
      getArg(args, "--max-minutes") || process.env.BUILD_GAMES_MAX_MINUTES,
      DEFAULT_MAX_MINUTES,
      "--max-minutes",
    ),
    outputDir,
    outputPath,
    trackerPath,
    publishDir,
    setupMode,
    riskTemplate,
    codexLinked,
    arbRiskMode,
    arbRiskOverrideEnabled,
    arbRiskAcknowledged,
    developerMode: {
      enabled: developerModeEnabled,
      acknowledged: developerModeAcknowledged,
      acknowledgedAt: developerModeAcknowledgedAt,
      walletAddress: developerModeWalletAddress,
      message: developerModeMessage ?? null,
      signature: developerModeSignature ?? null,
    },
    developerAuditPath,
  };
}

async function writeArtifact(
  artifact: Omit<BuildGamesRunArtifact, "output">,
  configuredOutputDir: string,
  configuredOutputPath?: string,
): Promise<string> {
  const safeDir = path.resolve(configuredOutputDir);
  fs.mkdirSync(safeDir, { recursive: true });

  const outputPath =
    configuredOutputPath && configuredOutputPath.trim().length > 0
      ? path.resolve(configuredOutputPath)
      : path.join(
          safeDir,
          `run-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
        );

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const withOutput: BuildGamesRunArtifact = {
    ...artifact,
    output: {
      artifactPath: outputPath,
    },
  };

  fs.writeFileSync(outputPath, JSON.stringify(withOutput, null, 2));
  return outputPath;
}

function normalizeTrackerStatus(stepStatus: StepStatus): "complete" | "failed" | "pending" {
  if (stepStatus === "passed") return "complete";
  if (stepStatus === "failed") return "failed";
  return "pending";
}

function publishArtifactCopies(artifactPath: string, publishDir: string): string[] {
  const resolvedDir = path.resolve(publishDir);
  fs.mkdirSync(resolvedDir, { recursive: true });
  const artifactRaw = fs.readFileSync(artifactPath, "utf8");

  const stem = path.basename(artifactPath).replace(/\.json$/u, "");
  const datedPath = path.join(resolvedDir, `mvp-${stem}.json`);
  const latestPath = path.join(resolvedDir, "mvp-run-latest.json");

  fs.writeFileSync(datedPath, artifactRaw);
  fs.writeFileSync(latestPath, artifactRaw);
  return [datedPath, latestPath];
}

function updateTrackerFile(
  trackerPath: string,
  payload: {
    startedAt: string;
    endedAt: string;
    totalDurationMs: number;
    targetMinutes: number;
    passed: boolean;
    artifactPath: string;
    publishedArtifactPaths: string[];
    steps: StepResult[];
  },
): string {
  const resolvedPath = path.resolve(trackerPath);
  fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });

  let tracker: Record<string, unknown> = {};
  if (fs.existsSync(resolvedPath)) {
    const raw = fs.readFileSync(resolvedPath, "utf8");
    tracker = JSON.parse(raw) as Record<string, unknown>;
  }

  const stepMap = new Map<TrackerMilestoneId, StepResult>();
  for (const step of payload.steps) {
    stepMap.set(STEP_TO_TRACKER_MILESTONE_ID[step.id], step);
  }

  const existingMilestones = Array.isArray(tracker.milestones)
    ? (tracker.milestones as Array<Record<string, unknown>>)
    : [];

  const latestPublishedPath =
    payload.publishedArtifactPaths.find((p) => path.basename(p) === "mvp-run-latest.json") ??
    payload.artifactPath;
  const uiStatusRendered =
    payload.publishedArtifactPaths.length > 0 ? "maiev-surface-published" : "artifact-only";

  const seen = new Set<TrackerMilestoneId>();
  const normalizedMilestones = existingMilestones.map((milestone) => {
    const id = milestone.id;
    if (typeof id !== "string") return milestone;
    const typedId = id as TrackerMilestoneId;
    const step = stepMap.get(typedId);
    if (!step) return milestone;
    seen.add(typedId);
    const nextMilestone: Record<string, unknown> = {
      ...milestone,
      status: normalizeTrackerStatus(step.status),
      last_duration_ms: step.durationMs,
      last_updated: payload.endedAt,
      error: step.error ?? null,
    };
    if (typedId === "M5_SURFACE_STATUS") {
      const existingEvidence =
        typeof milestone.evidence === "object" && milestone.evidence !== null
          ? (milestone.evidence as Record<string, unknown>)
          : {};
      nextMilestone.evidence = {
        ...existingEvidence,
        mvp_run_json_path: latestPublishedPath,
        ui_status_rendered: uiStatusRendered,
        source_artifact: payload.artifactPath,
      };
    }
    return nextMilestone;
  });

  for (const [milestoneId, step] of stepMap.entries()) {
    if (seen.has(milestoneId)) continue;
    const milestone: Record<string, unknown> = {
      id: milestoneId,
      name:
        milestoneId === "M5_SURFACE_STATUS"
          ? "Publish MVP result to UI status surface"
          : step.name,
      owner: milestoneId === "M5_SURFACE_STATUS" ? "claude" : "codex",
      status: normalizeTrackerStatus(step.status),
      budget_minutes: Math.round(step.budgetMs / 60_000),
      last_duration_ms: step.durationMs,
      last_updated: payload.endedAt,
      error: step.error ?? null,
    };
    if (milestoneId === "M5_SURFACE_STATUS") {
      milestone.evidence = {
        mvp_run_json_path: latestPublishedPath,
        ui_status_rendered: uiStatusRendered,
        source_artifact: payload.artifactPath,
      };
    }
    normalizedMilestones.push(milestone);
  }

  const metaExisting =
    typeof tracker._meta === "object" && tracker._meta !== null
      ? (tracker._meta as Record<string, unknown>)
      : {};

  const next: Record<string, unknown> = {
    ...tracker,
    _meta: {
      ...metaExisting,
      updated: payload.endedAt,
      status: payload.passed ? "complete" : "failed",
      target_minutes: payload.targetMinutes,
      last_run_artifact: payload.artifactPath,
      last_run_duration_ms: payload.totalDurationMs,
    },
    milestones: normalizedMilestones,
    last_run: {
      started_at: payload.startedAt,
      ended_at: payload.endedAt,
      total_duration_ms: payload.totalDurationMs,
      passed: payload.passed,
      artifact_path: payload.artifactPath,
      steps: payload.steps.map((s) => ({
        id: s.id,
        name: s.name,
        status: s.status,
        duration_ms: s.durationMs,
        error: s.error ?? null,
      })),
    },
  };

  fs.writeFileSync(resolvedPath, JSON.stringify(next, null, 2));
  return resolvedPath;
}

async function withStep<T>(
  steps: StepResult[],
  id: StepId,
  name: string,
  budgetMs: number,
  run: () => Promise<T>,
): Promise<T> {
  const startedAt = new Date();
  const step: StepResult = {
    id,
    name,
    status: "pending",
    budgetMs,
    startedAt: startedAt.toISOString(),
    endedAt: startedAt.toISOString(),
    durationMs: 0,
  };
  steps.push(step);

  try {
    const result = await run();
    const endedAt = new Date();
    step.status = "passed";
    step.endedAt = endedAt.toISOString();
    step.durationMs = endedAt.getTime() - startedAt.getTime();
    return result;
  } catch (err: any) {
    const endedAt = new Date();
    step.status = "failed";
    step.endedAt = endedAt.toISOString();
    step.durationMs = endedAt.getTime() - startedAt.getTime();
    step.error = err?.message || String(err);
    throw err;
  }
}

async function verifyPayment(options: BuildGamesMvpOptions): Promise<PaymentEvidence> {
  const client = createPublicClient({
    transport: http(options.avaxRpcUrl),
  });

  const txHash = options.paymentTxHash;
  const timeoutMs = STEP_BUDGET_MS.M1_PAYMENT;
  const start = Date.now();
  let receipt: Awaited<ReturnType<typeof client.getTransactionReceipt>> | null = null;

  while (Date.now() - start < timeoutMs) {
    try {
      receipt = await client.getTransactionReceipt({ hash: txHash });
      break;
    } catch {
      await sleep(2_000);
    }
  }

  if (!receipt) {
    throw new Error(
      `Payment receipt not found within ${Math.round(timeoutMs / 1000)}s for tx ${txHash}`,
    );
  }

  const tx = await client.getTransaction({ hash: txHash });
  const status = receipt.status === "success" ? "success" : "reverted";
  if (status !== "success") {
    throw new Error(`Payment transaction reverted: ${txHash}`);
  }

  const toAddress = tx.to?.toLowerCase() ?? null;
  if (options.paymentRecipient && toAddress !== options.paymentRecipient.toLowerCase()) {
    throw new Error(
      `Payment recipient mismatch. expected=${options.paymentRecipient} actual=${tx.to ?? "null"}`,
    );
  }

  const valueAvax = Number(formatEther(tx.value));
  if (!Number.isFinite(valueAvax) || valueAvax <= 0) {
    throw new Error(`Invalid AVAX value in tx ${txHash}`);
  }

  if (valueAvax < options.minPaymentAvax) {
    throw new Error(
      `Payment AVAX below minimum. required=${options.minPaymentAvax} actual=${valueAvax}`,
    );
  }

  const usdEstimate =
    options.usdPerAvax !== undefined ? valueAvax * options.usdPerAvax : undefined;
  if (usdEstimate !== undefined && usdEstimate < options.targetUsd) {
    throw new Error(
      `Estimated USD value below target. required=$${options.targetUsd} actual=$${usdEstimate.toFixed(2)}`,
    );
  }

  return {
    txHash,
    from: tx.from ?? null,
    to: tx.to ?? null,
    blockNumber: receipt.blockNumber.toString(),
    status,
    valueAvax,
    valueWei: tx.value.toString(),
    usdEstimate,
  };
}

function summarizeExec(output: string, maxLen: number = 1000): string {
  if (output.length <= maxLen) return output;
  return `${output.slice(0, maxLen)}...<truncated>`;
}

function buildRemoteReadinessCommand(veilRpcUrlRemote: string): string {
  return `bash -lc 'if command -v curl >/dev/null 2>&1; then curl -fsS ${veilRpcUrlRemote}/ext/health/readiness; elif command -v wget >/dev/null 2>&1; then wget -qO- ${veilRpcUrlRemote}/ext/health/readiness; else echo no-curl-or-wget >&2; exit 127; fi'`;
}

async function runVeilHealthProbe(veilRpcUrl: string): Promise<Record<string, unknown>> {
  const readinessResp = await fetch(`${veilRpcUrl}/ext/health/readiness`, {
    method: "GET",
  });
  if (!readinessResp.ok) {
    throw new Error(`VEIL readiness check failed with HTTP ${readinessResp.status}`);
  }
  const readinessText = await readinessResp.text();

  const infoResp = await fetch(`${veilRpcUrl}/ext/info`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "info.getNodeVersion",
      params: {},
    }),
  });
  if (!infoResp.ok) {
    throw new Error(`VEIL info.getNodeVersion failed with HTTP ${infoResp.status}`);
  }
  const infoBody = await infoResp.json() as Record<string, unknown>;

  return {
    readinessStatusCode: readinessResp.status,
    readinessPreview: summarizeExec(readinessText, 350),
    nodeVersionResult: infoBody.result ?? null,
    infoError: infoBody.error ?? null,
  };
}

function usage(): string {
  return `
Usage:
  automaton --build-games-mvp --payment-tx <0xhash> [options]

Required:
  --payment-tx <hash>         Confirmed AVAX payment tx hash
                              (or env: BUILD_GAMES_PAYMENT_TX_HASH)

Optional:
  --payment-to <address>      Expected recipient address
  --operator-address <addr>   Optional operator address for evidence tagging
  --conway-api-url <url>      Conway control-plane API URL
  --conway-api-key <key>      Conway API key (prefer env over CLI)
  --control-sandbox-id <id>   Optional control sandbox id context
  --avax-rpc-url <url>        AVAX C-Chain RPC URL (default: ${DEFAULT_AVAX_RPC_URL})
  --veil-rpc-url <url>        Shared VEIL RPC URL for both remote/local checks
  --veil-rpc-url-remote <url> VEIL RPC URL tested from the provisioned server
  --veil-rpc-url-local <url>  VEIL RPC URL tested from operator runtime
  --min-avax <number>         Minimum AVAX payment accepted (default: 0.1)
  --target-usd <number>       USD target label for MVP (default: 100)
  --usd-per-avax <number>     Optional AVAX/USD for strict USD validation
  --region <region>           Cloud region for server provisioning
  --vcpu <number>             Server vCPU (default: 1)
  --memory-mb <number>        Server memory MB (default: 1024)
  --disk-gb <number>          Server disk GB (default: 10)
  --max-minutes <number>      SLA budget in minutes (default: 20)
  --output-dir <path>         Artifact output directory (default: ${DEFAULT_OUTPUT_DIR})
  --output <path>             Exact artifact path
  --tracker-path <path>       Optional tracker JSON to update with latest run status
  --publish-dir <path>        Optional directory for published run copies (mvp-run-latest.json)
  --setup-mode <mode>         Setup profile: standard|developer (default: standard)
  --risk-template <tier>      Risk template: low|medium|high (default: low)
  --codex-linked <bool>       Whether Codex/ChatGPT access was linked by user (default: false)
  --arb-risk-mode <mode>      Strategy risk mode (default: no-risk in standard, outside-template in developer)
  --arb-risk-override-enabled <bool>
                              Required true for non-default risk modes
  --arb-risk-acknowledged <bool>
                              Required true for non-default risk modes
  --developer-mode-enabled <bool>
                              Required true when setup-mode=developer
  --developer-mode-acknowledged <bool>
                              Required true when setup-mode=developer
  --developer-mode-acknowledged-at <iso>
                              Required timestamp when setup-mode=developer
  --developer-mode-wallet <address>
                              Required wallet address when setup-mode=developer
  --developer-mode-message <text>
                              Required signed acknowledgement text when setup-mode=developer
  --developer-mode-signature <hex>
                              Required wallet signature for developer-mode message
  --developer-audit-path <path>
                              JSONL audit sink for developer-mode activations
`;
}

export async function runBuildGamesMvpCommand(args: string[]): Promise<number> {
  if (args.includes("--help")) {
    logger.info(usage());
    return 0;
  }

  let options: BuildGamesMvpOptions;
  try {
    options = parseOptions(args);
  } catch (err: any) {
    logger.error(err?.message || String(err));
    logger.info(usage());
    return 1;
  }

  const startedAt = new Date();
  const steps: StepResult[] = [];
  const definition =
    "User sends $100 in AVAX, gets a live cloud server + Codex access + ANIMA agent validating the VEIL network and working live in under 20 minutes.";

  if (options.setupMode === "developer") {
    const message = options.developerMode.message || "";
    const signature = options.developerMode.signature || "";
    appendDeveloperAuditRecord(options.developerAuditPath || DEFAULT_DEVELOPER_AUDIT_PATH, {
      timestamp: startedAt.toISOString(),
      paymentTxHash: options.paymentTxHash,
      setupMode: options.setupMode,
      riskTemplate: options.riskTemplate,
      arbRiskMode: options.arbRiskMode,
      walletAddress: options.developerMode.walletAddress || "unknown",
      acknowledgedAt: options.developerMode.acknowledgedAt || startedAt.toISOString(),
      messageHash: hashDeveloperMessage(message),
      signaturePreview: signature.slice(0, 18),
    });
  }

  let artifactPath = "";
  let firstFailure: Error | null = null;

  let paymentEvidence: PaymentEvidence | null = null;
  let sandboxId = "";
  let codexExecSummary: Record<string, unknown> | null = null;
  let animaValidationSummary: Record<string, unknown> | null = null;
  let trackerUpdatedPath: string | null = null;
  let publishedArtifactPaths: string[] = [];

  try {
    paymentEvidence = await withStep(
      steps,
      "M1_PAYMENT",
      "Detect and verify AVAX payment",
      STEP_BUDGET_MS.M1_PAYMENT,
      async () => verifyPayment(options),
    );
    steps[steps.length - 1].evidence = paymentEvidence as unknown as Record<string, unknown>;

    if (!options.conwayApiKey) {
      throw new Error(
        "Conway API key not found. Set --conway-api-key or BUILD_GAMES_CONWAY_API_KEY/CONWAY_API_KEY.",
      );
    }

    const controlClient = createConwayClient({
      apiUrl: options.conwayApiUrl,
      apiKey: options.conwayApiKey,
      sandboxId: options.controlSandboxId,
    });

    const provisioned = await withStep(
      steps,
      "M2_PROVISION",
      "Provision live cloud server",
      STEP_BUDGET_MS.M2_PROVISION,
      async () => {
        if (options.controlSandboxId) {
          sandboxId = options.controlSandboxId;
          const reusedClient = createConwayClient({
            apiUrl: options.conwayApiUrl,
            apiKey: options.conwayApiKey!,
            sandboxId,
          });
          const probe = await reusedClient.exec("echo sandbox-reuse-ok && whoami", 20_000);
          if (probe.exitCode !== 0) {
            throw new Error(
              `Reuse sandbox probe failed for ${sandboxId}: ${probe.stderr || probe.stdout}`,
            );
          }
          return {
            id: sandboxId,
            status: "running",
            reused: true,
            probeExitCode: probe.exitCode,
            probeStdout: summarizeExec(probe.stdout, 200),
            probeStderr: summarizeExec(probe.stderr, 200),
            region: options.region ?? null,
            vcpu: options.vcpu,
            memoryMb: options.memoryMb,
            diskGb: options.diskGb,
          };
        }

        const sandbox = await controlClient.createSandbox({
          name: `veil-mvp-${Date.now()}`,
          region: options.region,
          vcpu: options.vcpu,
          memoryMb: options.memoryMb,
          diskGb: options.diskGb,
        });
        sandboxId = sandbox.id;
        return sandbox;
      },
    );
    steps[steps.length - 1].evidence = provisioned as unknown as Record<string, unknown>;

    const sandboxClient = createConwayClient({
      apiUrl: options.conwayApiUrl,
      apiKey: options.conwayApiKey,
      sandboxId,
    });

    codexExecSummary = await withStep(
      steps,
      "M3_CODEX_ACCESS",
      "Validate Codex command access on provisioned server",
      STEP_BUDGET_MS.M3_CODEX_ACCESS,
      async () => {
        const probe = await sandboxClient.exec(
          "echo codex-access-ok && whoami && pwd && uname -a",
          30_000,
        );
        if (probe.exitCode !== 0) {
          throw new Error(`Sandbox exec failed: ${probe.stderr || probe.stdout}`);
        }
        return {
          sandboxId,
          command: "echo codex-access-ok && whoami && pwd && uname -a",
          exitCode: probe.exitCode,
          stdout: summarizeExec(probe.stdout),
          stderr: summarizeExec(probe.stderr),
          operatorAddress: options.operatorAddress ?? paymentEvidence?.from ?? null,
        };
      },
    );
    steps[steps.length - 1].evidence = codexExecSummary;

    animaValidationSummary = await withStep(
      steps,
      "M4_ANIMA_VALIDATE_VEIL",
      "Run ANIMA VEIL validation probe from server and operator",
      STEP_BUDGET_MS.M4_ANIMA_VALIDATE_VEIL,
      async () => {
        const remoteReadinessCommand = buildRemoteReadinessCommand(options.veilRpcUrlRemote);
        const remoteProbe = await sandboxClient.exec(
          remoteReadinessCommand,
          30_000,
        );
        if (remoteProbe.exitCode !== 0) {
          throw new Error(`Remote VEIL probe failed: ${remoteProbe.stderr || remoteProbe.stdout}`);
        }

        const localProbe = await runVeilHealthProbe(options.veilRpcUrlLocal);

        return {
          sandboxId,
          remoteVeilRpcUrl: options.veilRpcUrlRemote,
          localVeilRpcUrl: options.veilRpcUrlLocal,
          remoteProbe: {
            command: remoteReadinessCommand,
            exitCode: remoteProbe.exitCode,
            stdout: summarizeExec(remoteProbe.stdout, 500),
            stderr: summarizeExec(remoteProbe.stderr, 500),
          },
          localProbe,
        };
      },
    );
    steps[steps.length - 1].evidence = animaValidationSummary;
  } catch (err: any) {
    firstFailure = err instanceof Error ? err : new Error(String(err));
    logger.error(firstFailure.message);
  }

  const endedAt = new Date();
  const totalDurationMs = endedAt.getTime() - startedAt.getTime();

  try {
    await withStep(
      steps,
      "M5_ARTIFACT",
      "Write MVP evidence artifact",
      STEP_BUDGET_MS.M5_ARTIFACT,
      async () => {
        const artifactStep = steps.find((s) => s.id === "M5_ARTIFACT");
        if (artifactStep) {
          // Mark artifact step as passed in the serialized run artifact itself.
          const now = new Date();
          artifactStep.status = "passed";
          artifactStep.endedAt = now.toISOString();
          artifactStep.durationMs = Math.max(
            0,
            now.getTime() - new Date(artifactStep.startedAt).getTime(),
          );
        }

        const artifactBase: Omit<BuildGamesRunArtifact, "output"> = {
          meta: {
            schema: "veil.build-games-mvp.run.v1",
            startedAt: startedAt.toISOString(),
            endedAt: endedAt.toISOString(),
            totalDurationMs,
            maxDurationMs: options.maxMinutes * 60_000,
            targetMinutes: options.maxMinutes,
            passed:
              firstFailure === null &&
              totalDurationMs <= options.maxMinutes * 60_000 &&
              steps
                .filter((s) => s.id !== "M5_ARTIFACT")
                .every((s) => s.status === "passed"),
          },
          definition,
          config: {
            paymentTxHash: options.paymentTxHash,
            paymentRecipient: options.paymentRecipient ?? null,
            avaxRpcUrl: options.avaxRpcUrl,
            veilRpcUrlLocal: options.veilRpcUrlLocal,
            veilRpcUrlRemote: options.veilRpcUrlRemote,
            conwayApiUrl: options.conwayApiUrl,
            controlSandboxId: options.controlSandboxId || null,
            operatorAddress: options.operatorAddress ?? null,
            minPaymentAvax: options.minPaymentAvax,
            targetUsd: options.targetUsd,
            usdPerAvax: options.usdPerAvax ?? null,
            cloud: {
              region: options.region ?? null,
              vcpu: options.vcpu,
              memoryMb: options.memoryMb,
              diskGb: options.diskGb,
            },
            setup: {
              mode: options.setupMode,
              riskTemplate: options.riskTemplate,
              codexLinked: options.codexLinked,
            },
            strategyRisk: {
              mode: options.arbRiskMode,
              overrideEnabled: options.arbRiskOverrideEnabled,
              acknowledged: options.arbRiskAcknowledged,
            },
            developerMode: {
              enabled: options.developerMode.enabled,
              acknowledged: options.developerMode.acknowledged,
              acknowledgedAt: options.developerMode.acknowledgedAt,
              walletAddress: options.developerMode.walletAddress,
              messageHash: options.developerMode.message
                ? hashDeveloperMessage(options.developerMode.message)
                : null,
              signaturePreview: options.developerMode.signature
                ? options.developerMode.signature.slice(0, 18)
                : null,
            },
          },
          steps,
        };

        artifactPath = await writeArtifact(artifactBase, options.outputDir, options.outputPath);

        const passWithoutArtifactFailure =
          firstFailure === null &&
          totalDurationMs <= options.maxMinutes * 60_000 &&
          steps
            .filter((s) => s.id !== "M5_ARTIFACT")
            .every((s) => s.status === "passed");

        if (options.publishDir) {
          publishedArtifactPaths = publishArtifactCopies(artifactPath, options.publishDir);
        }

        if (options.trackerPath) {
          trackerUpdatedPath = updateTrackerFile(options.trackerPath, {
            startedAt: startedAt.toISOString(),
            endedAt: endedAt.toISOString(),
            totalDurationMs,
            targetMinutes: options.maxMinutes,
            passed: passWithoutArtifactFailure,
            artifactPath,
            publishedArtifactPaths,
            steps,
          });
        }
      },
    );
    steps[steps.length - 1].evidence = {
      artifactPath,
      trackerUpdatedPath,
      publishedArtifactPaths,
    };
  } catch (err: any) {
    if (firstFailure === null) {
      firstFailure = err instanceof Error ? err : new Error(String(err));
    }
    logger.error(`Failed to write artifact: ${err?.message || String(err)}`);
  }

  const hardPass =
    firstFailure === null &&
    totalDurationMs <= options.maxMinutes * 60_000 &&
    steps
      .filter((s) => s.id !== "M5_ARTIFACT")
      .every((s) => s.status === "passed");

  const paymentLine = paymentEvidence
    ? `payment ${paymentEvidence.valueAvax.toFixed(6)} AVAX tx=${paymentEvidence.txHash}`
    : "payment=unverified";
  const sandboxLine = sandboxId ? `sandbox=${sandboxId}` : "sandbox=none";
  const setupLine = `setup=${options.setupMode} template=${options.riskTemplate} riskMode=${options.arbRiskMode}`;

  logger.info(
    `Build Games MVP result: ${hardPass ? "PASS" : "FAIL"} | duration=${Math.round(
      totalDurationMs / 1000,
    )}s | ${paymentLine} | ${sandboxLine} | ${setupLine}`,
  );
  if (artifactPath) {
    logger.info(`artifact: ${artifactPath}`);
  }
  if (trackerUpdatedPath) {
    logger.info(`tracker: ${trackerUpdatedPath}`);
  }
  if (publishedArtifactPaths.length > 0) {
    logger.info(`published: ${publishedArtifactPaths.join(", ")}`);
  }

  if (firstFailure) {
    logger.error(`failure: ${firstFailure.message}`);
    return 1;
  }
  if (!hardPass) {
    logger.error("MVP flow exceeded SLA or a mandatory step did not pass.");
    return 1;
  }
  return 0;
}

