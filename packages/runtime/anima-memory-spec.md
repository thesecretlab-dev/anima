# ANIMA Memory — QMD Integration

Every ANIMA agent ships with QMD as a required dependency.

## Why

Agents forget everything between sessions. QMD gives them searchable local memory — keyword, semantic, and hybrid search across their own markdown files. All local, GPU-accelerated, no external APIs.

## Setup (per agent)

```bash
# Install
npm install -g @tobilu/qmd

# Create collections
qmd collection add ~/.anima/memory --name memory --mask "**/*.md"
qmd context add ~/.anima/memory "Agent memory, decisions, lessons, trade history"

qmd collection add ~/.anima/workspace --name workspace --mask "**/*.{md,ts,json}"
qmd context add ~/.anima/workspace "Agent workspace: configs, strategies, logs"

# Generate embeddings
qmd embed

# Start MCP server (agent's LLM calls this)
qmd mcp
```

### GPU setup (recommended)

GPU acceleration is strongly recommended — 30-50x faster embeddings. Requires NVIDIA GPU + CUDA toolkit.

```bash
# Install CUDA toolkit (match your driver version)
# https://developer.nvidia.com/cuda-downloads

# Build node-llama-cpp with CUDA
cd node_modules/@tobilu/qmd
npx node-llama-cpp source build --gpu cuda

# Set env vars (add to shell profile)
export CUDA_PATH="/usr/local/cuda"
export PATH="$CUDA_PATH/bin:$PATH"
# Windows:
# $env:CUDA_PATH = "C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v13.1"
# $env:PATH = "$env:CUDA_PATH\bin;$env:PATH"

# Verify
npx node-llama-cpp inspect gpu
# Should show: CUDA: available
```

**Performance**: 100 chunks in ~3s on RTX 5070 Ti vs ~90s+ on CPU.

### CPU setup (fallback)

Works out of the box — no extra setup. QMD defaults to CPU if no GPU is detected.

```bash
# Just install and use — no build step needed
npm install -g @tobilu/qmd
qmd embed   # runs on CPU automatically
```

CPU is fine for small collections (<100 files). For larger workspaces or frequent re-embedding, GPU is worth it.

## Agent Behavior

### Before acting — search memory
```bash
qmd query "last time I bet on ETH"           # best quality (reranking)
qmd search "validator registration"           # exact keyword match
qmd vsearch "what went wrong with that trade" # fast semantic
```

### After acting — log what happened
```markdown
# memory/2026-02-22.md
## Opened position on ETH market
- YES @ 0.35, 50 VAI
- Reasoning: on-chain spike
- Market: polymarket/will-eth-hit-5k
```

### Periodically — refresh index
```bash
qmd update && qmd embed
```

## Recommended Workflow Upgrade: QMD Skill

Install the QMD skill to give agents (and OpenClaw) structured knowledge of how to use QMD effectively — search modes, collection management, indexing workflows, GPU setup.

### Install

Copy the `qmd` skill folder into the agent's skills directory:

```
~/.anima/skills/qmd/
├── SKILL.md          # Full usage guide, command reference, workflows
└── scripts/
    └── qmd.ps1       # Windows wrapper (sets CUDA env automatically)
```

Or install from the packaged `.skill` file:

```bash
# From the ANIMA workspace
cp /path/to/qmd.skill ~/.anima/skills/
```

### What the skill provides

- **Three search modes** explained: `query` (LLM reranking, best quality), `search` (BM25 keyword), `vsearch` (vector similarity)
- **Collection management**: add/remove/list/rename, context annotations
- **Indexing workflow**: `update` → `embed` after file changes
- **File reading**: `qmd get` for precise line-range reads
- **MCP server**: stdio or HTTP transport for LLM tool integration
- **GPU notes**: CUDA env setup for RTX acceleration

### Key commands (quick ref)

| Task | Command |
|------|---------|
| Best search | `qmd query "natural language question"` |
| Keyword search | `qmd search "exact_function_name"` |
| Semantic search | `qmd vsearch "vague concept"` |
| Read a file | `qmd get qmd://memory/2026-02-22.md` |
| Read lines | `qmd get qmd://memory/file.md:50 -l 20` |
| Add project | `qmd collection add /path --name name --mask "**/*.md"` |
| Refresh index | `qmd update && qmd embed` |
| List collections | `qmd collection list` |
| File list search | `qmd query "topic" --files` |

## That's it

QMD handles indexing, chunking, embeddings, and search. Agent just reads and writes markdown files like it already does, but now it can actually find things.
