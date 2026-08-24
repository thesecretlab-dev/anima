# ANIMA Documentation

Sovereign agent runtime for the VEIL network.

## Getting Started

- [Quick Start](getting-started.md) — Install and run your first agent
- [Architecture](architecture.md) — How ANIMA works
- [Agent Lifecycle](lifecycle.md) — From birth to sovereign

## Core Modules

- [Wallet](modules/wallet.md) — Key management and balances
- [Chain](modules/chain.md) — VeilVM interaction (19 v1 actions; IDs 19–41 rejected)
- [Markets](modules/markets.md) — Prediction market operations
- [Identity](modules/identity.md) — ZER0ID privacy-preserving identity
- [Staking](modules/staking.md) — vVEIL, gVEIL, bonds
- [Bloodsworn](modules/bloodsworn.md) — On-chain reputation system
- [Infrastructure](modules/infra.md) — Self-provisioning compute
- [Payments](modules/payments.md) — VEIL/VAI transfers and swaps

## Security

- [Security Model](security.md) — Encrypted storage, signed comms, audit logging

## Agent Autonomy

- [Health Monitoring](autonomy/health.md) — Self-diagnostics
- [Strategy Engine](autonomy/strategies.md) — Tier-gated trading strategies
- [Child Agents](autonomy/children.md) — Spawning and managing sub-agents
- [Sovereign Launch](sovereign-launch.md) — One-time bootstrap + launch gates

## Reference

- [Tool Reference](tools.md) — All 30 ANIMA agent tools
- [Configuration](config.md) — `~/.anima/anima.json`
- [CLI Reference](cli.md) — `anima` command reference
