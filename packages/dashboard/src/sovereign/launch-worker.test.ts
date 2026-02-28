import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bootstrapSovereignAgent,
  loadSovereignProfile,
  resolveSovereignProfilePath,
  type SovereignBootstrapDeps,
} from "./launch-worker.js";

const MOCK_WALLET = {
  address: "0x1111111111111111111111111111111111111111",
  privateKey: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  chainId: 22207,
};

function createDeps(overrides: Partial<SovereignBootstrapDeps> = {}): SovereignBootstrapDeps {
  const base: SovereignBootstrapDeps = {
    walletExists: () => true,
    createWallet: async () => MOCK_WALLET,
    loadWallet: async () => MOCK_WALLET,
    createChain: () => ({
      getHeight: async () => 1234,
    }),
    createStaking: () => ({
      stake: async () => ({
        success: true,
        txHash: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      }),
    }),
    fetchCompanionChainId: async () => 43114,
    now: () => new Date("2026-02-28T12:00:00.000Z"),
  };
  return {
    ...base,
    ...overrides,
  };
}

describe("sovereign launch worker", () => {
  let tempHome = "";

  beforeEach(async () => {
    tempHome = await fs.mkdtemp(path.join(os.tmpdir(), "anima-sovereign-"));
    vi.stubEnv("HOME", tempHome);
    vi.stubEnv("USERPROFILE", tempHome);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (tempHome) {
      await fs.rm(tempHome, { recursive: true, force: true });
    }
  });

  it("creates an active profile when all launch gates pass", async () => {
    const result = await bootstrapSovereignAgent(
      {
        profileId: "alpha",
        setupMode: "standard",
        riskTemplate: "low",
        codexLinked: true,
        arbRiskMode: "no-risk",
        activate: true,
        stakeAmount: "25",
        companionRpcUrl: "http://127.0.0.1:8545",
        companionChainId: 43114,
      },
      createDeps(),
    );

    expect(result.profile.profileId).toBe("alpha");
    expect(result.profile.stage).toBe("active");
    expect(result.profile.capabilities.tradingReady).toBe(true);
    expect(result.profile.capabilities.active).toBe(true);
    expect(result.profile.staking.status).toBe("submitted");
    expect(result.profile.wallet.address).toBe(MOCK_WALLET.address);

    const saved = loadSovereignProfile("alpha");
    expect(saved).not.toBeNull();
    expect(saved?.stage).toBe("active");
  });

  it("fails closed when codex is not linked", async () => {
    const result = await bootstrapSovereignAgent(
      {
        profileId: "nocodex",
        setupMode: "standard",
        riskTemplate: "low",
        codexLinked: false,
        arbRiskMode: "no-risk",
        activate: true,
        companionRpcUrl: "http://127.0.0.1:8545",
      },
      createDeps(),
    );

    expect(result.profile.stage).toBe("validating");
    expect(result.profile.capabilities.tradingReady).toBe(false);
    expect(result.profile.capabilities.active).toBe(false);

    const profilePath = resolveSovereignProfilePath("nocodex");
    const stat = await fs.stat(profilePath);
    expect(stat.isFile()).toBe(true);
  });

  it("enforces developer-mode proof requirements", async () => {
    await expect(
      bootstrapSovereignAgent(
        {
          profileId: "devproof",
          setupMode: "developer",
          riskTemplate: "high",
          codexLinked: true,
          arbRiskMode: "outside-template",
          arbRiskOverrideEnabled: true,
          arbRiskAcknowledged: true,
          developerMode: {
            enabled: true,
            acknowledged: true,
            acknowledgedAt: "2026-02-28T12:00:00.000Z",
            walletAddress: MOCK_WALLET.address,
          },
          companionRpcUrl: "http://127.0.0.1:8545",
          companionChainId: 43114,
        },
        createDeps(),
      ),
    ).rejects.toThrow("acknowledgement message");
  });
});

