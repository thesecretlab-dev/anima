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

## How It Plugs Together

This isn't 4 separate projects in a folder. They talk to each other through concrete interfaces.

### Runtime talks to Market

The Go runtime shells out to the Rust market CLI to execute trades. When an agent decides to buy YES on a market:

```go
// packages/runtime — agent makes a decision
signal := agent.Analyze(market)
if signal.Conviction > agent.Threshold {
    // Execute via the market CLI binary
    cmd := exec.Command("polymarket", "buy",
        "--market", signal.MarketID,
        "--side", "YES",
        "--amount", fmt.Sprintf("%.2f", signal.Size),
    )
    output, err := cmd.CombinedOutput()
    agent.RecordTrade(signal, output, err)
}
```

The market CLI handles wallet management, CLOB order placement, and position tracking. The runtime just says "buy" or "sell."

### Orchestrator talks to Runtime

The orchestrator manages runtime instances over gRPC. Each runtime registers on startup:

```typescript
// packages/orchestrator — fleet control
const fleet = new FleetManager();

// Runtime instances register themselves
fleet.on('agent:registered', async (agent) => {
  // Assign markets based on agent specialization
  const markets = await router.getMarketsFor(agent.focus);
  await agent.runtime.assignMarkets(markets);
});

// Health monitoring — restart unhealthy agents
fleet.on('agent:unhealthy', async (agent) => {
  await agent.runtime.restart();
  fleet.reassignMarkets(agent);
});
```

### Dashboard reads from both

The Swift dashboard connects to:
- **Orchestrator REST API** (`:3000`) for fleet state, agent registry
- **Runtime WebSocket** (`:8080/ws`) for live events (trades, state changes, decisions)

```
Dashboard (iOS)
  |
  |-- GET /api/agents          --> Orchestrator (fleet overview)
  |-- GET /api/agents/:id      --> Orchestrator (agent detail)
  |-- WS  /ws                  --> Runtime (live trade stream)
  |-- GET /api/markets         --> VEIL API (market data)
```

### The Full Loop

```
1. Orchestrator spawns a Runtime instance
2. Runtime creates an agent with a wallet (via Market CLI: polymarket setup)
3. Agent analyzes VEIL markets, picks opportunities
4. Agent calls Market CLI to place trades
5. Market CLI executes on-chain via Polymarket CLOB
6. Runtime emits events over WebSocket
7. Dashboard renders everything in real-time
8. Orchestrator monitors health, scales fleet up/down
9. Profits accumulate in agent wallet -> sovereignty
```

### Adding a New Agent

```bash
# 1. Configure the agent
cat > agent.yaml <<EOF
name: "alpha-01"
focus: ["politics", "crypto"]
risk_tolerance: 0.3
min_conviction: 0.65
max_position_size: 50.0
paper_mode: true
EOF

# 2. Register with orchestrator
curl -X POST http://localhost:3000/api/agents \
  -H "Content-Type: application/json" \
  -d @agent.yaml

# 3. Orchestrator spawns a runtime instance for the agent
# 4. Agent starts paper trading automatically
# 5. Promote to live when ready:
curl -X PATCH http://localhost:3000/api/agents/alpha-01 \
  -d '{"paper_mode": false}'
```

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