import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootstrapSovereignAgent, type SovereignBootstrapDeps } from "./launch-worker.js";
import { packageSovereignProfile } from "./packaging.js";

const WALLET = {
  address: "0x2222222222222222222222222222222222222222",
  privateKey: "0xcccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  chainId: 22207,
};

function deps(): SovereignBootstrapDeps {
  return {
    walletExists: () => true,
    createWallet: async () => WALLET,
    loadWallet: async () => WALLET,
    createChain: () => ({
      getHeight: async () => 42,
    }),
    createStaking: () => ({
      stake: async () => ({
        success: true,
        txHash: "0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
      }),
    }),
    fetchCompanionChainId: async () => 43114,
    now: () => new Date("2026-02-28T13:00:00.000Z"),
  };
}

describe("sovereign packaging", () => {
  let tempHome = "";

  beforeEach(async () => {
    tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "anima-sovereign-package-"));
    vi.stubEnv("HOME", tempHome);
    vi.stubEnv("USERPROFILE", tempHome);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (tempHome) {
      await fs.rm(tempHome, { recursive: true, force: true });
    }
  });

  it("writes manifest, summary, and checksums for an existing profile", async () => {
    await bootstrapSovereignAgent(
      {
        profileId: "packme",
        setupMode: "standard",
        riskTemplate: "low",
        codexLinked: true,
        arbRiskMode: "no-risk",
        activate: true,
        companionRpcUrl: "http://127.0.0.1:8545",
        companionChainId: 43114,
      },
      deps(),
    );

    const packaged = packageSovereignProfile("packme", {
      now: new Date("2026-02-28T13:05:00.000Z"),
    });

    const manifestRaw = await fs.readFile(packaged.manifestPath, "utf8");
    const checksumsRaw = await fs.readFile(packaged.checksumsPath, "utf8");
    const summaryRaw = await fs.readFile(packaged.summaryPath, "utf8");
    const rapidPlanRaw = await fs.readFile(packaged.rapidLaunchPlanPath, "utf8");
    const rapidPs1Raw = await fs.readFile(packaged.rapidLaunchPs1Path, "utf8");
    const rapidShRaw = await fs.readFile(packaged.rapidLaunchShPath, "utf8");
    const pipelinePs1Raw = await fs.readFile(packaged.pipelinePs1Path, "utf8");
    const pipelineShRaw = await fs.readFile(packaged.pipelineShPath, "utf8");

    expect(manifestRaw).toContain("\"schema\": \"anima.sovereign.package.v1\"");
    expect(manifestRaw).toContain("\"profileId\": \"packme\"");
    expect(checksumsRaw).toContain("profile.json");
    expect(checksumsRaw).toContain("manifest.json");
    expect(checksumsRaw).toContain("summary.md");
    expect(checksumsRaw).toContain("rapidlaunch-plan.json");
    expect(checksumsRaw).toContain("rapidlaunch.ps1");
    expect(checksumsRaw).toContain("rapidlaunch.sh");
    expect(checksumsRaw).toContain("pipeline.ps1");
    expect(checksumsRaw).toContain("pipeline.sh");
    expect(summaryRaw).toContain("Sovereign Launch Bundle");
    expect(summaryRaw).toContain("Profile: packme");
    expect(rapidPlanRaw).toContain("\"schema\": \"anima.sovereign.rapidlaunch.v1\"");
    expect(rapidPs1Raw).toContain("ANIMA_VEIL_WALLET_PASSPHRASE");
    expect(rapidShRaw).toContain("ANIMA_VEIL_WALLET_PASSPHRASE");
    expect(pipelinePs1Raw).toContain("[1/4] Conway setup gate");
    expect(pipelinePs1Raw).toContain("Codex-driven ANIMA setup");
    expect(pipelineShRaw).toContain("[2/4] Codex install gate");
    expect(pipelineShRaw).toContain("exec --full-auto");
  });

  it("requires developer-mode proof env vars in rapidlaunch bundle", async () => {
    await bootstrapSovereignAgent(
      {
        profileId: "packdev",
        setupMode: "developer",
        riskTemplate: "high",
        codexLinked: true,
        arbRiskMode: "outside-template",
        arbRiskOverrideEnabled: true,
        arbRiskAcknowledged: true,
        developerMode: {
          enabled: true,
          acknowledged: true,
          acknowledgedAt: "2026-02-28T13:00:00.000Z",
          walletAddress: WALLET.address,
          message: `wallet:${WALLET.address.toLowerCase()} risk_template:high accepted`,
          signature:
            "0xdddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
        },
        activate: true,
        companionRpcUrl: "http://127.0.0.1:8545",
        companionChainId: 43114,
      },
      deps(),
    );

    const packaged = packageSovereignProfile("packdev", {
      now: new Date("2026-02-28T13:06:00.000Z"),
    });
    const rapidPlanRaw = await fs.readFile(packaged.rapidLaunchPlanPath, "utf8");
    const rapidPs1Raw = await fs.readFile(packaged.rapidLaunchPs1Path, "utf8");
    const rapidShRaw = await fs.readFile(packaged.rapidLaunchShPath, "utf8");

    expect(rapidPlanRaw).toContain("ANIMA_DEVELOPER_MODE_MESSAGE");
    expect(rapidPlanRaw).toContain("ANIMA_DEVELOPER_MODE_SIGNATURE");
    expect(rapidPs1Raw).toContain("$env:ANIMA_DEVELOPER_MODE_MESSAGE");
    expect(rapidPs1Raw).toContain("$env:ANIMA_DEVELOPER_MODE_SIGNATURE");
    expect(rapidShRaw).toContain("${ANIMA_DEVELOPER_MODE_MESSAGE}");
    expect(rapidShRaw).toContain("${ANIMA_DEVELOPER_MODE_SIGNATURE}");
  });
});
