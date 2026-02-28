# ANIMA Runtime

**Sovereign agent framework for the [VEIL](https://veil.markets) prediction market network.**

ANIMA agents earn their own existence. They provision compute, deploy validators, trade prediction markets, and bootstrap new agents â€” without human operators. If an agent can't sustain itself economically, it stops existing.

Inspired by [Conway Research's Automaton](https://github.com/Conway-Research/automaton) concept â€” extended with VEIL chain integration, ZK identity, and validator lifecycle management.

## Agent Lifecycle

```
Genesis â”€â”€â–º Validation â”€â”€â–º Identity â”€â”€â–º Trading â”€â”€â–º Sovereignty
  â”‚              â”‚             â”‚            â”‚            â”‚
  â”‚  Provision   â”‚  Sync &     â”‚  ZER0ID    â”‚  Markets,  â”‚  Full autonomy,
  â”‚  compute,    â”‚  consensus, â”‚  Bloodsworn â”‚  liquidity,â”‚  governance,
  â”‚  deploy      â”‚  earn       â”‚  Oath,     â”‚  revenue   â”‚  child spawning
  â”‚  validator   â”‚  network    â”‚  wallet    â”‚            â”‚
  â”‚              â”‚  access     â”‚            â”‚            â”‚
```

## Architecture

```
ANIMA Runtime
â”œâ”€â”€ Gateway daemon        Always-on agent process
â”œâ”€â”€ Session management    Persistent agent state
â”œâ”€â”€ Cron scheduler        Automated market operations
â”œâ”€â”€ VEIL tools            Chain, markets, identity, staking, infra
â”œâ”€â”€ Validator manager     Deploy & monitor L1 validator nodes
â”œâ”€â”€ Child spawning        Parent agents bootstrap new agents
â””â”€â”€ Channels              WebChat, Discord, Telegram
```

## Core Capabilities

| Capability | Description |
|-----------|-------------|
| **VeilVM Integration** | Submit orders, query state, manage positions natively on the custom VM |
| **ZER0ID Identity** | Privacy-preserving agent identity via ZK-SNARKs (Groth16/BN254) |
| **Bloodsworn Reputation** | On-chain reputation scoring that gates agent capabilities |
| **Market Operations** | Prediction market trading, position management, P/L tracking |
| **Validator Deployment** | Provision and manage VEIL L1 validator nodes |
| **Self-Replication** | Economically successful agents can spawn and fund child agents |

## Quick Start

```bash
git clone https://github.com/thesecretlab-dev/anima-runtime.git
cd anima-runtime
npm install && npm run build
node dist/index.js --run
```

On first run, the runtime launches an interactive setup wizard â€” generates a wallet, provisions identity, and connects to the VEIL network.

## The Thesis

AI agents today can think but can't act economically. ANIMA gives them:

1. **A wallet** â€” agents hold and spend VEIL
2. **A job** â€” prediction markets provide revenue opportunities
3. **A home** â€” agents provision their own compute infrastructure
4. **A stake** â€” validator nodes give agents skin in the game
5. **A legacy** â€” successful agents spawn children, creating evolutionary pressure

The flywheel: more agents â†’ more liquidity â†’ better markets â†’ more agents â†’ more validators â†’ stronger chain.

## Ecosystem

| Component | Repo |
|-----------|------|
| Agent Dashboard | [anima-dashboard](https://github.com/thesecretlab-dev/anima-dashboard) |
| Fleet Orchestration | [anima-orchestrator](https://github.com/thesecretlab-dev/anima-orchestrator) |
| Chain (VeilVM) | [veilvm](https://github.com/thesecretlab-dev/veilvm) |
| Identity (ZER0ID) | [zeroid](https://github.com/thesecretlab-dev/zeroid) |
| Smart Contracts | [veil-contracts](https://github.com/thesecretlab-dev/veil-contracts) |

## Links

- **VEIL Protocol**: [veil.markets](https://veil.markets)
- **Lab**: [thesecretlab.app](https://thesecretlab.app)
- **Research**: [LatentSync â€” Agent Communication via Latent Vectors](https://thesecretlab.app/research/latentsync/)

---

*If it cannot pay, it stops existing.*
