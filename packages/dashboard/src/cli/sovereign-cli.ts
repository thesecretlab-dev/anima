import type { Command } from "commander";
import {
  sovereignBootstrapCommand,
  sovereignPackageCommand,
  sovereignQuickstartCommand,
  sovereignStatusCommand,
  type SovereignBootstrapCliOptions,
  type SovereignPackageCliOptions,
  type SovereignQuickstartCliOptions,
  type SovereignStatusCliOptions,
} from "../commands/sovereign.js";
import { defaultRuntime } from "../runtime.js";
import { formatDocsLink } from "../terminal/links.js";
import { theme } from "../terminal/theme.js";

export function registerSovereignCli(program: Command) {
  const sovereign = program
    .command("sovereign")
    .description("Bootstrap and manage sovereign-capable VEIL agents")
    .addHelpText(
      "after",
      () =>
        `\n${theme.muted("Docs:")} ${formatDocsLink("/cli/sovereign", "docs.anima.ai/cli/sovereign")}\n`,
    );

  sovereign
    .command("bootstrap")
    .description("One-time setup for a sovereign-capable VEIL agent profile")
    .option("--profile <id>", "Profile id (default: default)")
    .option("--setup-mode <mode>", "standard|developer", "standard")
    .option("--risk-template <tier>", "low|medium|high", "low")
    .option("--codex-linked <boolean>", "Whether Codex is linked to this agent", "true")
    .option("--arb-risk-mode <mode>", "Strategy risk mode (default: no-risk for standard)")
    .option("--arb-risk-override-enabled <boolean>", "Set true for non-default risk mode", "false")
    .option("--arb-risk-acknowledged <boolean>", "Set true for non-default risk mode", "false")
    .option("--developer-mode-enabled <boolean>", "Required in developer setup mode", "false")
    .option("--developer-mode-acknowledged <boolean>", "Required in developer setup mode", "false")
    .option("--developer-mode-acknowledged-at <iso>", "Developer-mode acknowledgement timestamp")
    .option("--developer-mode-wallet <address>", "Developer-mode wallet address")
    .option("--developer-mode-message <text>", "Developer-mode acknowledgement message")
    .option("--developer-mode-signature <hex>", "Developer-mode wallet signature")
    .option(
      "--wallet-passphrase <text>",
      "Passphrase for local encrypted ANIMA VEIL wallet (~/.anima/wallet.json)",
    )
    .option("--create-wallet-if-missing <boolean>", "Auto-create wallet if missing", "true")
    .option("--stake-amount <amount>", "Optional VEIL stake amount to submit during bootstrap")
    .option("--activate <boolean>", "Try to activate when launch gates pass", "true")
    .option("--veil-rpc-url <url>", "VEIL RPC endpoint")
    .option("--veil-chain-id <number>", "Expected VEIL chain id")
    .option("--companion-rpc-url <url>", "Companion EVM RPC endpoint")
    .option("--companion-chain-id <number>", "Expected companion EVM chain id")
    .option("--json", "Print JSON result", false)
    .action(async (opts: SovereignBootstrapCliOptions) => {
      await sovereignBootstrapCommand(opts, defaultRuntime);
    });

  sovereign
    .command("quickstart")
    .description("Noob-safe one-command launch with standard no-risk defaults (ANIMA-managed wallet)")
    .option("--profile <id>", "Profile id (default: default)")
    .option("--companion-rpc-url <url>", "Companion EVM RPC endpoint")
    .option("--companion-chain-id <number>", "Expected companion EVM chain id")
    .option("--stake-amount <amount>", "Optional VEIL stake amount to submit during setup")
    .option("--activate <boolean>", "Try to activate when launch gates pass", "true")
    .option("--codex-linked <boolean>", "Whether Codex is linked to this agent", "true")
    .option("--json", "Print JSON result", false)
    .action(async (opts: SovereignQuickstartCliOptions) => {
      await sovereignQuickstartCommand(opts, defaultRuntime);
    });

  sovereign
    .command("status")
    .description("Show sovereign profile status")
    .option("--profile <id>", "Profile id (default: default)")
    .option("--json", "Print JSON result", false)
    .action(async (opts: SovereignStatusCliOptions) => {
      await sovereignStatusCommand(opts, defaultRuntime);
    });

  sovereign
    .command("package")
    .description("Generate a release-grade sovereign launch bundle for a profile")
    .option("--profile <id>", "Profile id (default: default)")
    .option("--out-dir <dir>", "Output directory (default: ~/.anima/sovereign/packages)")
    .option("--json", "Print JSON result", false)
    .action(async (opts: SovereignPackageCliOptions) => {
      await sovereignPackageCommand(opts, defaultRuntime);
    });
}
