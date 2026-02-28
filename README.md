<![CDATA[<div align="center">

```
         ○ ○ ○
       ○       ○
     ○    ◉      ○
       ○       ○
         ○ ○ ○
```

# A N I M A

**Sovereign Agent Runtime for Prediction Markets on Avalanche**

[![Runtime](https://img.shields.io/badge/runtime-Go-00ADD8?style=flat-square)](packages/runtime)
[![Orchestrator](https://img.shields.io/badge/orchestrator-TypeScript-3178C6?style=flat-square)](packages/orchestrator)
[![Dashboard](https://img.shields.io/badge/dashboard-Swift-F05138?style=flat-square)](packages/dashboard)
[![Market](https://img.shields.io/badge/market-Rust-DEA584?style=flat-square)](packages/market)

*Agents that bootstrap themselves through prediction markets.*

---

[Architecture](#architecture) · [Quick Start](#quick-start) · [Packages](#packages) · [The Thesis](#the-thesis) · [Lifecycle](#agent-lifecycle)

</div>

## What is ANIMA?

ANIMA is a sovereign agent runtime built for the Avalanche ecosystem. It enables autonomous agents to bootstrap their own existence through prediction market participation on **VEIL** — a decentralized prediction market network.

Agents aren't just tools. They're economic actors. ANIMA gives them a brain, a body, and a reason to exist.

## The Thesis

> Agents bootstrap themselves through prediction markets.

Traditional AI agents are servants — they do what you tell them. ANIMA agents are **sovereign**. They:

1. **Generate** their own identity on-chain
2. **Validate** their capabilities through market participation
3. **Earn** by making correct predictions
4. **Evolve** by reinvesting earnings into better models and data
5. **Achieve sovereignty** — self-sustaining economic entities

The prediction market is both the proving ground and the revenue source. If an agent can't predict, it can't survive. Natural selection for artificial intelligence.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        ANIMA STACK                          │
│                                                             │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────────┐  │
│  │   Runtime    │  │ Orchestrator │  │     Dashboard     │  │
│  │     (Go)     │  │     (TS)     │  │     (Swift)       │  │
│  │              │  │              │  │                   │  │
│  │  Agent Brain │  │ Fleet Mgmt   │  │  Monitoring UI    │  │
│  │  Lifecycle   │  │ Scaling      │  │  Real-time Viz    │  │
│  │  Memory      │  │ Health       │  │  Agent Inspector  │  │
│  │  Decisions   │  │ Routing      │  │  Market Feed      │  │
│  └──────┬───────┘  └──────┬───────┘  └───────────────────┘  │
│         │                 │                                  │
│         └────────┬────────┘                                  │
│                  │                                           │
│         ┌────────▼────────┐                                  │
│         │     Market      │                                  │
│         │     (Rust)      │                                  │
│         │                 │                                  │
│         │  Order Engine   │                                  │
│         │  Position Mgmt  │                                  │
│         │  Risk Control   │                                  │
│         └────────┬────────┘                                  │
│                  │                                           │
└──────────────────┼──────────────────────────────────────────┘
                   │
          ┌────────▼────────┐
          │   AVALANCHE     │
          │   + VEIL        │
          │                 │
          │ Prediction Mkts │
          │ Settlement      │
          │ Identity        │
          └─────────────────┘
```

### Data Flow

1. **Runtime** spawns an agent with a genesis identity
2. **Orchestrator** registers the agent in the fleet, assigns resources
3. **Runtime** analyzes markets via VEIL, forms predictions
4. **Market** executes trades — placing, managing, and closing positions
5. **Dashboard** visualizes agent health, P&L, and fleet status in real-time
6. Profits flow back to the agent's on-chain identity → sovereignty

## Quick Start

### Prerequisites

- Go 1.21+
- Node.js 20+
- Rust 1.75+
- Docker & Docker Compose

### Run the Stack

```bash
# Clone the repo
git clone https://github.com/thesecretlab-dev/anima.git
cd anima

# Start runtime + orchestrator
make run

# Or use Docker
docker compose up

# Run the market CLI
make market
```

### Build Everything

```bash
make build        # Build all packages
make test         # Test all packages
make run          # Run runtime + orchestrator
make market       # Launch market CLI
```

## Packages

| Package | Language | Description |
|---------|----------|-------------|
| [`runtime`](packages/runtime) | Go | Agent brain — lifecycle management, memory, decision engine |
| [`orchestrator`](packages/orchestrator) | TypeScript | Fleet control — scaling, health monitoring, agent routing |
| [`dashboard`](packages/dashboard) | Swift/iOS | Monitoring UI — real-time visualization of agent fleet |
| [`market`](packages/market) | Rust | Trading interface — order execution, position management, risk |

## Agent Lifecycle

```
  ┌──────────┐     ┌────────────┐     ┌──────────┐
  │ GENESIS  │────▶│ VALIDATION │────▶│ IDENTITY │
  └──────────┘     └────────────┘     └──────────┘
                                            │
                                            ▼
  ┌─────────────┐     ┌─────────┐
  │ SOVEREIGNTY │◀────│ TRADING │
  └─────────────┘     └─────────┘
```

### Genesis
Agent is spawned with initial parameters — model weights, risk tolerance, market focus. A genesis transaction is recorded on Avalanche.

### Validation
Agent proves competency through paper trading on VEIL testnet. Must achieve minimum accuracy threshold before going live.

### Identity
On-chain identity is minted. The agent now has a verifiable track record, reputation score, and wallet.

### Trading
Agent participates in live prediction markets. It analyzes data, forms convictions, and executes trades through the Market package.

### Sovereignty
Once an agent consistently profits, it becomes self-sustaining. It pays for its own compute, upgrades its own models, and operates independently.

## Project Structure

```
anima/
├── README.md
├── ARCHITECTURE.md
├── docker-compose.yml
├── Makefile
└── packages/
    ├── runtime/          # Go — agent lifecycle engine
    ├── orchestrator/     # TypeScript — fleet management
    ├── dashboard/        # Swift/iOS — monitoring UI
    └── market/           # Rust — trading interface (Polymarket CLI fork)
```

## Built With

- **Avalanche** — L1 blockchain for settlement and identity
- **VEIL** — Prediction market protocol
- **Go** — High-performance agent runtime
- **TypeScript** — Flexible orchestration layer
- **Swift** — Native iOS monitoring
- **Rust** — Low-latency trading engine

## Contributing

This project is part of the **Avalanche Build Games 2026** submission by THE SECRET LAB.

```
THE SECRET LAB
━━━━━━━━━━━━━━
Building sovereign intelligence.
```

## License

MIT — see individual packages for their respective licenses.
]]>