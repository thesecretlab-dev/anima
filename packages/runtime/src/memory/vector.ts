/**
 * Vector Memory — Embedding-based semantic search for ANIMA agents
 *
 * Adds GPU-accelerated vector search on top of the existing memory tiers.
 * Uses node-llama-cpp for local GGUF embeddings (CUDA when available).
 * Falls back to cosine similarity in SQLite when GPU unavailable.
 *
 * Architecture:
 *   1. On store: text → embedding vector → stored in vector_embeddings table
 *   2. On search: query → embedding → cosine similarity against stored vectors
 *   3. Hybrid mode: combines vector similarity (0.7) + BM25 keyword (0.3)
 *   4. Temporal decay: recent memories rank higher (30-day half-life)
 */

import type BetterSqlite3 from "better-sqlite3";
import { ulid } from "ulid";
import { createLogger } from "../observability/logger.js";

const logger = createLogger("memory.vector");

type Database = BetterSqlite3.Database;

// ---------- Config ----------

export interface VectorMemoryConfig {
  /** Path to GGUF embedding model (e.g. nomic-embed-text-v1.5.Q8_0.gguf) */
  modelPath?: string;
  /** Embedding dimension (default: 768 for nomic-embed) */
  dimensions?: number;
  /** Use GPU acceleration (default: true, falls back to CPU) */
  gpu?: boolean;
  /** Hybrid search weights */
  vectorWeight?: number;
  textWeight?: number;
  /** Temporal decay half-life in days */
  decayHalfLifeDays?: number;
  /** Max results per search */
  maxResults?: number;
  /** Chunk size in characters for long documents */
  chunkSize?: number;
  /** Chunk overlap in characters */
  chunkOverlap?: number;
}

const DEFAULTS: Required<VectorMemoryConfig> = {
  modelPath: "",
  dimensions: 768,
  gpu: true,
  vectorWeight: 0.7,
  textWeight: 0.3,
  decayHalfLifeDays: 30,
  maxResults: 10,
  chunkSize: 1600,
  chunkOverlap: 200,
};

// ---------- Types ----------

export interface VectorEntry {
  id: string;
  sourceType: "semantic" | "episodic" | "procedural" | "document";
  sourceId: string;
  content: string;
  embedding: Float32Array;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface VectorSearchResult {
  id: string;
  sourceType: string;
  sourceId: string;
  content: string;
  score: number;
  vectorScore: number;
  textScore: number;
  decayMultiplier: number;
  metadata: Record<string, unknown>;
}

// ---------- Schema ----------

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS vector_embeddings (
    id TEXT PRIMARY KEY,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    content TEXT NOT NULL,
    embedding BLOB NOT NULL,
    metadata TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_vector_source ON vector_embeddings(source_type, source_id);
  CREATE INDEX IF NOT EXISTS idx_vector_created ON vector_embeddings(created_at);

  -- BM25 full-text search
  CREATE VIRTUAL TABLE IF NOT EXISTS vector_fts USING fts5(
    content,
    source_id,
    content='vector_embeddings',
    content_rowid='rowid'
  );

  -- Triggers to keep FTS in sync
  CREATE TRIGGER IF NOT EXISTS vector_fts_insert AFTER INSERT ON vector_embeddings BEGIN
    INSERT INTO vector_fts(rowid, content, source_id) VALUES (new.rowid, new.content, new.source_id);
  END;
  CREATE TRIGGER IF NOT EXISTS vector_fts_delete AFTER DELETE ON vector_embeddings BEGIN
    INSERT INTO vector_fts(vector_fts, rowid, content, source_id) VALUES ('delete', old.rowid, old.content, old.source_id);
  END;
  CREATE TRIGGER IF NOT EXISTS vector_fts_update AFTER UPDATE ON vector_embeddings BEGIN
    INSERT INTO vector_fts(vector_fts, rowid, content, source_id) VALUES ('delete', old.rowid, old.content, old.source_id);
    INSERT INTO vector_fts(rowid, content, source_id) VALUES (new.rowid, new.content, new.source_id);
  END;
`;

// ---------- Embedding Provider ----------

interface EmbeddingProvider {
  embed(text: string): Promise<Float32Array>;
  embedBatch(texts: string[]): Promise<Float32Array[]>;
  dimensions: number;
  dispose(): Promise<void>;
}

/**
 * Local GGUF embedding provider using node-llama-cpp.
 * Auto-detects CUDA GPU, falls back to CPU.
 */
async function createLocalProvider(config: Required<VectorMemoryConfig>): Promise<EmbeddingProvider> {
  try {
    // Dynamic import — node-llama-cpp is an optional peer dependency
    const { getLlama, LlamaEmbeddingContext } = await import("node-llama-cpp");

    const llama = await getLlama({
      gpu: config.gpu ? "auto" : false,
    });

    if (!config.modelPath) {
      throw new Error("modelPath required for local embedding provider");
    }

    const model = await llama.loadModel({ modelPath: config.modelPath });
    const ctx = await model.createEmbeddingContext();

    const dimensions = config.dimensions;

    return {
      dimensions,
      async embed(text: string): Promise<Float32Array> {
        const result = await ctx.getEmbeddingFor(text);
        return new Float32Array(result.vector);
      },
      async embedBatch(texts: string[]): Promise<Float32Array[]> {
        const results: Float32Array[] = [];
        // node-llama-cpp doesn't have native batch — serialize
        for (const text of texts) {
          const result = await ctx.getEmbeddingFor(text);
          results.push(new Float32Array(result.vector));
        }
        return results;
      },
      async dispose() {
        ctx.dispose();
        model.dispose();
      },
    };
  } catch (error) {
    logger.warn("node-llama-cpp unavailable, vector search disabled", error instanceof Error ? error : undefined);
    throw error;
  }
}

// ---------- Vector Memory Manager ----------

export class VectorMemoryManager {
  private config: Required<VectorMemoryConfig>;
  private provider: EmbeddingProvider | null = null;
  private initializing: Promise<void> | null = null;

  constructor(
    private db: Database,
    config?: VectorMemoryConfig,
  ) {
    this.config = { ...DEFAULTS, ...config };
    this.ensureSchema();
  }

  private ensureSchema(): void {
    try {
      this.db.exec(SCHEMA);
    } catch (error) {
      logger.error("Failed to create vector schema", error instanceof Error ? error : undefined);
    }
  }

  /** Lazy-init the embedding provider */
  private async getProvider(): Promise<EmbeddingProvider> {
    if (this.provider) return this.provider;
    if (this.initializing) {
      await this.initializing;
      if (this.provider) return this.provider;
    }

    this.initializing = (async () => {
      this.provider = await createLocalProvider(this.config);
      logger.info(`Vector memory initialized (dims=${this.provider.dimensions}, gpu=${this.config.gpu})`);
    })();

    await this.initializing;
    return this.provider!;
  }

  // ---------- Store ----------

  /**
   * Embed and store a piece of content. Long content is auto-chunked.
   * Returns array of stored chunk IDs.
   */
  async store(entry: {
    sourceType: "semantic" | "episodic" | "procedural" | "document";
    sourceId: string;
    content: string;
    metadata?: Record<string, unknown>;
  }): Promise<string[]> {
    const provider = await this.getProvider();
    const chunks = this.chunk(entry.content);
    const embeddings = await provider.embedBatch(chunks);
    const ids: string[] = [];

    const stmt = this.db.prepare(
      `INSERT INTO vector_embeddings (id, source_type, source_id, content, embedding, metadata)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );

    const insertAll = this.db.transaction(() => {
      for (let i = 0; i < chunks.length; i++) {
        const id = ulid();
        const embeddingBuf = Buffer.from(embeddings[i].buffer);
        stmt.run(
          id,
          entry.sourceType,
          `${entry.sourceId}${chunks.length > 1 ? `:chunk${i}` : ""}`,
          chunks[i],
          embeddingBuf,
          JSON.stringify(entry.metadata ?? {}),
        );
        ids.push(id);
      }
    });

    try {
      insertAll();
      logger.debug(`Stored ${ids.length} vector(s) for ${entry.sourceType}:${entry.sourceId}`);
    } catch (error) {
      logger.error("Failed to store vectors", error instanceof Error ? error : undefined);
    }

    return ids;
  }

  // ---------- Search ----------

  /**
   * Hybrid search: vector similarity + BM25 keyword + temporal decay.
   */
  async search(query: string, opts?: {
    sourceType?: string;
    maxResults?: number;
  }): Promise<VectorSearchResult[]> {
    const provider = await this.getProvider();
    const maxResults = opts?.maxResults ?? this.config.maxResults;

    // 1. Get query embedding
    const queryVec = await provider.embed(query);

    // 2. Get all candidate rows (we compute cosine in JS — SQLite doesn't have native vector ops)
    let rows: any[];
    if (opts?.sourceType) {
      rows = this.db.prepare(
        "SELECT rowid, id, source_type, source_id, content, embedding, metadata, created_at FROM vector_embeddings WHERE source_type = ?",
      ).all(opts.sourceType);
    } else {
      rows = this.db.prepare(
        "SELECT rowid, id, source_type, source_id, content, embedding, metadata, created_at FROM vector_embeddings",
      ).all();
    }

    // 3. BM25 keyword scores
    const bm25Map = new Map<number, number>();
    try {
      const ftsRows = this.db.prepare(
        "SELECT rowid, rank FROM vector_fts WHERE vector_fts MATCH ? ORDER BY rank LIMIT ?",
      ).all(this.escapeFts(query), maxResults * 3) as any[];
      // FTS5 rank is negative (more negative = better match), normalize to 0-1
      const maxRank = ftsRows.length > 0 ? Math.abs(ftsRows[0].rank) : 1;
      for (const r of ftsRows) {
        bm25Map.set(r.rowid, Math.abs(r.rank) / maxRank);
      }
    } catch {
      // FTS match can fail on special chars — fall back to vector-only
    }

    // 4. Score each row
    const now = Date.now();
    const halfLifeMs = this.config.decayHalfLifeDays * 86400000;

    const scored: VectorSearchResult[] = rows.map((row) => {
      // Cosine similarity
      const stored = new Float32Array(new Uint8Array(row.embedding).buffer);
      const vectorScore = cosineSimilarity(queryVec, stored);

      // BM25 score (0 if not in FTS results)
      const textScore = bm25Map.get(row.rowid) ?? 0;

      // Temporal decay
      const age = now - new Date(row.created_at).getTime();
      const decayMultiplier = Math.pow(0.5, age / halfLifeMs);

      // Combined score
      const score =
        (this.config.vectorWeight * vectorScore + this.config.textWeight * textScore) *
        decayMultiplier;

      return {
        id: row.id,
        sourceType: row.source_type,
        sourceId: row.source_id,
        content: row.content,
        score,
        vectorScore,
        textScore,
        decayMultiplier,
        metadata: JSON.parse(row.metadata || "{}"),
      };
    });

    // 5. Sort and return top results
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxResults);
  }

  // ---------- Maintenance ----------

  /** Re-embed all content (e.g. after model change) */
  async reindex(): Promise<number> {
    const provider = await this.getProvider();
    const rows = this.db.prepare("SELECT id, content FROM vector_embeddings").all() as any[];
    const stmt = this.db.prepare("UPDATE vector_embeddings SET embedding = ?, updated_at = datetime('now') WHERE id = ?");

    let count = 0;
    const batchSize = 50;
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      const texts = batch.map((r: any) => r.content);
      const embeddings = await provider.embedBatch(texts);

      const update = this.db.transaction(() => {
        for (let j = 0; j < batch.length; j++) {
          stmt.run(Buffer.from(embeddings[j].buffer), batch[j].id);
          count++;
        }
      });
      update();
    }

    logger.info(`Reindexed ${count} vectors`);
    return count;
  }

  /** Delete vectors by source */
  deleteBySource(sourceType: string, sourceId: string): number {
    const result = this.db.prepare(
      "DELETE FROM vector_embeddings WHERE source_type = ? AND source_id = ?",
    ).run(sourceType, sourceId);
    return result.changes;
  }

  /** Get total vector count */
  count(): number {
    const row = this.db.prepare("SELECT COUNT(*) as cnt FROM vector_embeddings").get() as { cnt: number };
    return row.cnt;
  }

  /** Prune oldest vectors when over limit */
  prune(maxEntries: number = 10000): number {
    const current = this.count();
    if (current <= maxEntries) return 0;
    const toRemove = current - maxEntries;
    const result = this.db.prepare(
      `DELETE FROM vector_embeddings WHERE id IN (
        SELECT id FROM vector_embeddings ORDER BY created_at ASC LIMIT ?
      )`,
    ).run(toRemove);
    return result.changes;
  }

  /** Clean up */
  async dispose(): Promise<void> {
    if (this.provider) {
      await this.provider.dispose();
      this.provider = null;
    }
  }

  // ---------- Helpers ----------

  /** Chunk text into overlapping segments */
  private chunk(text: string): string[] {
    if (text.length <= this.config.chunkSize) return [text];

    const chunks: string[] = [];
    let offset = 0;
    while (offset < text.length) {
      const end = Math.min(offset + this.config.chunkSize, text.length);
      chunks.push(text.slice(offset, end));
      offset += this.config.chunkSize - this.config.chunkOverlap;
    }
    return chunks;
  }

  /** Escape query for FTS5 */
  private escapeFts(query: string): string {
    // Split into words, wrap each in quotes, join with OR
    const words = query.split(/\s+/).filter(Boolean);
    if (words.length === 0) return '""';
    return words.map((w) => `"${w.replace(/"/g, '""')}"`).join(" OR ");
  }
}

// ---------- Math ----------

function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
