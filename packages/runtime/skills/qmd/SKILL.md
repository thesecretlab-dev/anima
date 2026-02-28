---
name: qmd
description: Local semantic search over workspace files, project codebases, and memory using QMD (Query Markup Documents). Use when searching for code, docs, memory, prior work, project files, or any local file content. Use for semantic search, keyword search, vector search, finding files, reading indexed documents, managing collections, and embedding new content. Prefer QMD over grep/find for natural-language queries across indexed collections.
---

# QMD — Local Semantic Search

QMD indexes local files into collections and provides semantic search, keyword search, and vector search with GPU-accelerated embeddings (CUDA on RTX 5070 Ti).

## Setup

QMD requires CUDA env vars in every shell session:

```powershell
$env:CUDA_PATH = "C:\Program Files\NVIDIA GPU Computing Toolkit\CUDA\v13.1"
$env:PATH = "$env:CUDA_PATH\bin;$env:PATH"
```

**CLI entry point** (Windows — bash shebang doesn't work):
```
node "~\AppData\Roaming\npm\node_modules\@tobilu\qmd\dist\qmd.js" <command>
```

Alias this as `$QMD` for brevity in scripts.

## Commands

### Search (pick the right one)

| Command | Use when | Speed | Quality |
|---------|----------|-------|---------|
| `qmd query "<text>"` | Default — best results. Uses query expansion + reranking | Slow (~5s) | Best |
| `qmd search "<text>"` | Exact keyword/phrase match (BM25) | Fast | Good for exact terms |
| `qmd vsearch "<text>"` | Quick semantic similarity | Medium | Good |

**Common flags:**
- `-n 10` — number of results (default 5)
- `-c workspace` — filter to collection
- `--files` — compact output: docid, score, filepath
- `--json` — structured JSON output
- `--full` — return full document not snippet
- `--line-numbers` — add line numbers
- `--min-score 0.6` — filter low-relevance results

### Read files

```bash
qmd get qmd://workspace/path/to/file.md           # full file
qmd get qmd://workspace/file.md:50 -l 20           # from line 50, 20 lines
qmd multi-get "*.ts" -l 50 --max-bytes 10240       # multiple files by glob
```

### Manage collections

```bash
qmd collection list                                 # list all
qmd collection add /path/to/dir --name myproject --mask "**/*.{ts,md,json}"
qmd collection remove myproject
qmd ls workspace                                    # list files in collection
qmd ls workspace/memory                             # list files in subdirectory
```

### Index & embed

```bash
qmd update                    # re-index all collections (pick up new/changed files)
qmd update --pull             # git pull first, then re-index
qmd embed                     # generate/update vector embeddings (GPU)
qmd embed -f                  # force re-embed everything
```

Always run `update` then `embed` after adding new collections or when files change.

### Context annotations

Add descriptions to collections so search understands what they contain:

```bash
qmd context add /path/to/dir "Description of what these files are"
qmd context list
qmd context rm /path
```

### MCP server

```bash
qmd mcp                       # stdio transport
qmd mcp --http --port 8181    # HTTP transport
qmd mcp --http --daemon       # background daemon
qmd mcp stop                  # stop daemon
```

## Current Collections

| Name | Path | Pattern | Description |
|------|------|---------|-------------|
| workspace | `~//workspace-main` | `**/*.md` | Memory files, MEMORY.md, project docs, skills, notes |
| tsl | TSL live source | `**/*.md` | The Secret Lab live site source |
| veil2 | Avalanche react dapp | `**/*.md` | VEIL L1 blockchain, contracts, validators |

## Workflows

### "I need to find something in my workspace"
1. `qmd query "what I'm looking for" -c workspace`
2. Read the relevant file: `qmd get qmd://workspace/path/file.md`

### "Index a new project"
1. `qmd collection add /path/to/project --name project-name --mask "**/*.{ts,tsx,md,json}"`
2. `qmd context add /path/to/project "What this project is"`
3. `qmd update && qmd embed`

### "Files changed, need to refresh"
1. `qmd update && qmd embed`

### "Search across everything"
1. `qmd query "search terms"` (no `-c` flag searches all collections)

## Tips

- **Prefer `query` for general questions** — it rewrites your query and reranks results
- **Prefer `search` for exact code/identifiers** — BM25 keyword match is better for function names, variables
- **Use `--files` flag** when you just need file paths, not content
- **Add non-md files**: Change `--mask` to include `.ts`, `.tsx`, `.json`, `.sol`, etc.
- **Embedding is fast on GPU** — 100 chunks in 3 seconds, don't hesitate to re-embed
- **Exit code 1 on Windows** is normal — PowerShell treats stderr progress bars as errors; check actual output

