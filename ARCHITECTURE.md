<![CDATA[# ANIMA Architecture

## Overview

ANIMA is a four-layer system where each package handles a distinct concern in the agent lifecycle. The layers communicate through well-defined interfaces, enabling independent scaling and deployment.

## System Layers

### Layer 1: Runtime (Go)

The agent brain. Each runtime instance hosts one or more agents, managing their:

- **Memory** — Short-term (context window) and long-term (persistent store)
- **Decision Engine** — Evaluates market opportunities against agent strategy
- **Lifecycle State Machine** — Genesis → Validation → Identity → Trading → Sovereignty
- **Constitution** — Immutable rules the agent follows (risk limits, ethical bounds)

The runtime exposes a gRPC API for orchestrator communication and emits events for dashboard consumption.

```
Runtime Instance
├── Agent Process
│   ├── Memory Manager
│   ├── Decision Engine
│   ├── Market Analyzer
│   └── State Machine
├── gRPC Server (port 50051)
├── Event Emitter (WebSocket)
└── Health Endpoint (HTTP :8080/health)
```

### Layer 2: Orchestrator (TypeScript)

Fleet control plane. Manages multiple runtime instances:

- **Agent Registry** — Tracks all agents, their states, and assignments
- **Scaling Engine** — Spins up/down runtime instances based on demand
- **Health Monitor** — Detects unhealthy agents, triggers recovery
- **Router** — Assigns markets to agents based on specialization

```
Orchestrator
├── Agent Registry (PostgreSQL)
├── Scaling Engine
│   ├── Docker Provider
│   └── K8s Provider
├── Health Monitor (30s intervals)
├── Market Router
└── REST API (port 3000)
```

### Layer 3: Dashboard (Swift/iOS)

Real-time monitoring interface:

- **Fleet Overview** — All agents, their states, P&L
- **Agent Inspector** — Deep dive into individual agent decisions
- **Market Feed** — Live prediction market data
- **Alerts** — Threshold-based notifications

Connects to orchestrator REST API and runtime WebSocket events.

### Layer 4: Market (Rust)

Trading execution engine (forked from Polymarket CLI):

- **Order Management** — Place, modify, cancel orders
- **Position Tracking** — Current holdings, unrealized P&L
- **Risk Engine** — Position limits, max drawdown, stop losses
- **Settlement** — Handles market resolution and payouts

## Data Flow

```
                    ┌─────────────┐
                    │  VEIL API   │
                    │  (Markets)  │
                    └──────┬──────┘
                           │
              ┌────────────┼────────────┐
              │            │            │
              ▼            ▼            ▼
         ┌─────────┐ ┌─────────┐ ┌─────────┐
         │Runtime 1│ │Runtime 2│ │Runtime N│
         │(Agent A)│ │(Agent B)│ │(Agent N)│
         └────┬────┘ └────┬────┘ └────┬────┘
              │            │            │
              └────────────┼────────────┘
                           │
                    ┌──────▼──────┐
                    │Orchestrator │
                    │  (Fleet)    │
                    └──────┬──────┘
                           │
              ┌────────────┼────────────┐
              │            │            │
              ▼            ▼            ▼
         ┌─────────┐ ┌─────────┐ ┌─────────┐
         │Dashboard│ │Market   │ │Avalanche│
         │  (iOS)  │ │ (Rust)  │ │  (L1)   │
         └─────────┘ └─────────┘ └─────────┘
```

### Request Lifecycle

1. **Market Discovery**: Runtime polls VEIL API for active prediction markets
2. **Analysis**: Agent's decision engine evaluates market using its model
3. **Signal Generation**: If conviction exceeds threshold, agent generates a trade signal
4. **Routing**: Signal is sent to Market package via the orchestrator
5. **Execution**: Market package places the order on-chain
6. **Monitoring**: Dashboard displays the position in real-time
7. **Settlement**: When market resolves, profits/losses are recorded on Avalanche

## Communication Protocols

| From → To | Protocol | Port | Purpose |
|-----------|----------|------|---------|
| Orchestrator → Runtime | gRPC | 50051 | Agent commands, health checks |
| Runtime → Dashboard | WebSocket | 8080 | Real-time events |
| Dashboard → Orchestrator | REST | 3000 | Fleet queries, commands |
| Runtime → Market | CLI / IPC | — | Trade execution |
| Market → Avalanche | RPC | 443 | On-chain transactions |

## Deployment

### Development

```bash
docker compose up    # Starts runtime + orchestrator
```

### Production

Each layer scales independently:
- **Runtime**: Horizontal scaling — one instance per N agents
- **Orchestrator**: Single leader with hot standby
- **Market**: One instance per trading strategy
- **Dashboard**: Client-side, no server scaling needed

## Security Model

- Agent private keys are held in runtime memory, never persisted to disk
- Constitution rules are immutable after genesis
- Risk limits are enforced at both runtime and market layers
- All inter-service communication is TLS-encrypted in production
]]>