/**
 * Memory Retriever
 *
 * Retrieves relevant memories across all tiers within a token budget.
 * Priority order: working > episodic > semantic > procedural > relationships.
 * Unused budget from one tier rolls to the next.
 */

import type BetterSqlite3 from "better-sqlite3";
import type { MemoryBudget, MemoryRetrievalResult } from "../types.js";
import { DEFAULT_MEMORY_BUDGET } from "../types.js";
import { WorkingMemoryManager } from "./working.js";
import { EpisodicMemoryManager } from "./episodic.js";
import { SemanticMemoryManager } from "./semantic.js";
import { ProceduralMemoryManager } from "./procedural.js";
import { RelationshipMemoryManager } from "./relationship.js";
import { VectorMemoryManager, type VectorMemoryConfig } from "./vector.js";
import { MemoryBudgetManager } from "./budget.js";
import { estimateTokens } from "../agent/context.js";
import { createLogger } from "../observability/logger.js";
const logger = createLogger("memory.retrieval");

type Database = BetterSqlite3.Database;

export class MemoryRetriever {
  private working: WorkingMemoryManager;
  private episodic: EpisodicMemoryManager;
  private semantic: SemanticMemoryManager;
  private procedural: ProceduralMemoryManager;
  private relationships: RelationshipMemoryManager;
  private budgetManager: MemoryBudgetManager;
  public vector: VectorMemoryManager;

  constructor(db: Database, budget?: MemoryBudget, vectorConfig?: VectorMemoryConfig) {
    this.working = new WorkingMemoryManager(db);
    this.episodic = new EpisodicMemoryManager(db);
    this.semantic = new SemanticMemoryManager(db);
    this.procedural = new ProceduralMemoryManager(db);
    this.relationships = new RelationshipMemoryManager(db);
    this.vector = new VectorMemoryManager(db, vectorConfig);
    this.budgetManager = new MemoryBudgetManager(budget ?? DEFAULT_MEMORY_BUDGET);
  }

  /**
   * Retrieve relevant memories for a session, within token budget.
   * Priority: working > episodic > semantic > procedural > relationships.
   * Unused tokens from a tier roll to the next tier.
   */
  async retrieve(sessionId: string, currentInput?: string): Promise<MemoryRetrievalResult> {
    try {
      // Fetch raw memories from each tier
      const workingEntries = this.working.getBySession(sessionId);

      const episodicEntries = this.episodic.getRecent(sessionId, 20);

      // For semantic, try vector search first (GPU-accelerated), fall back to keyword
      let semanticEntries;
      if (currentInput) {
        try {
          const vectorResults = await this.vector.search(currentInput, { maxResults: 10 });
          if (vectorResults.length > 0) {
            // Convert vector results back to semantic format for budget allocation
            semanticEntries = vectorResults.map((vr) => ({
              id: vr.id,
              category: (vr.sourceType || "self") as any,
              key: vr.sourceId,
              value: vr.content,
              confidence: vr.score,
              source: "vector-search",
              embeddingKey: null,
              lastVerifiedAt: null,
              createdAt: "",
              updatedAt: "",
            }));
            logger.debug(`Vector search returned ${vectorResults.length} results (top score: ${vectorResults[0]?.score.toFixed(3)})`);
          } else {
            semanticEntries = this.semantic.search(currentInput);
          }
        } catch {
          // Vector provider not initialized — fall back to keyword search
          semanticEntries = this.semantic.search(currentInput);
        }
      } else {
        semanticEntries = this.semantic.getByCategory("self");
      }

      const proceduralEntries = currentInput
        ? this.procedural.search(currentInput)
        : [];

      const relationshipEntries = this.relationships.getTrusted(0.3);

      // Build raw result
      const raw: MemoryRetrievalResult = {
        workingMemory: workingEntries,
        episodicMemory: episodicEntries,
        semanticMemory: semanticEntries,
        proceduralMemory: proceduralEntries,
        relationships: relationshipEntries,
        totalTokens: 0,
      };

      // Apply budget allocation
      return this.budgetManager.allocate(raw);
    } catch (error) {
      logger.error("Retrieval failed", error instanceof Error ? error : undefined);
      return {
        workingMemory: [],
        episodicMemory: [],
        semanticMemory: [],
        proceduralMemory: [],
        relationships: [],
        totalTokens: 0,
      };
    }
  }
}
