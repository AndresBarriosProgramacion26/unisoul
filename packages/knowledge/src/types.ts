import type {
  KnowledgeConfidence,
  KnowledgeEntry,
  KnowledgeEvidence,
  KnowledgeIndex,
  KnowledgeStatus,
} from '@unisoul-ai/persona-spec';

export interface PersonaRef {
  workspaceId: string;
  personaId: string;
  slug: string;
}

export type KnowledgeLayer = 'published' | 'overlay';

export interface KnowledgeQuery {
  text?: string;
  category?: string;
  tags?: string[];
  status?: KnowledgeStatus;
  skill?: string;
  dueForReview?: boolean;
  layer?: 'published' | 'overlay' | 'merged';
  limit?: number;
}

export interface KnowledgeHit {
  id: string;
  title: string;
  summary: string;
  status: KnowledgeStatus;
  confidence: KnowledgeConfidence;
  path: string;
  score: number;
  layer: KnowledgeLayer;
  stale: boolean;
  visibility: KnowledgeEntry['visibility'];
}

export interface StoredKnowledgeEntry {
  entry: KnowledgeEntry;
  layer: KnowledgeLayer;
  path: string;
  contentSha256: string;
  revision: number;
}

export interface KnowledgeEvidenceRecord extends KnowledgeEvidence {
  id: string;
  entry_key: string;
  visibility: 'private';
}

export interface KnowledgeBundle {
  indexMarkdown: string;
  files: Array<{ path: string; markdown: string }>;
}

export interface KnowledgeStore {
  /**
   * `merged` (default for the service): published entries with the caller's
   * overlay on top. `published`: what the persona's public revision pins.
   * `overlay`: only the caller's own overlay entries. Omitted: every entry in
   * the published layer, which is what a new revision pins.
   */
  getIndex(
    persona: PersonaRef,
    opts?: { layer?: 'published' | 'overlay' | 'merged' },
  ): Promise<KnowledgeIndex>;
  search(persona: PersonaRef, query: KnowledgeQuery): Promise<KnowledgeHit[]>;
  get(
    persona: PersonaRef,
    id: string,
    opts?: { includeEvidence?: 'public' | 'private'; layer?: 'published' | 'overlay' },
  ): Promise<StoredKnowledgeEntry | null>;
  put(
    persona: PersonaRef,
    entry: KnowledgeEntry,
    opts: { layer: KnowledgeLayer; baseVersion?: number; reason?: string },
  ): Promise<StoredKnowledgeEntry>;
  appendEvidence(
    persona: PersonaRef,
    id: string,
    evidence: KnowledgeEvidence,
  ): Promise<KnowledgeEvidenceRecord>;
  listEvidence(persona: PersonaRef, id: string): Promise<KnowledgeEvidenceRecord[]>;
  history(persona: PersonaRef, id: string): Promise<StoredKnowledgeEntry[]>;
  exportBundle(persona: PersonaRef, ids?: string[]): Promise<KnowledgeBundle>;
  copyPublished(from: PersonaRef, to: PersonaRef): Promise<{ copied: string[] }>;
}

export interface KnowledgeChangeEvent {
  type: 'knowledge.entry.upserted' | 'knowledge.entry.archived' | 'knowledge.evidence.recorded';
  persona: PersonaRef;
  layer: KnowledgeLayer | 'evidence';
  entryKey: string;
  contentSha256?: string;
}

/** Optional Aura hook. Local and Cloud v1 use the no-op. */
export interface KnowledgeIntelligence {
  onChange(event: KnowledgeChangeEvent): Promise<void>;
  retrieve?(persona: PersonaRef, query: KnowledgeQuery): Promise<KnowledgeHit[] | null>;
  suggest?(persona: PersonaRef, id: string): Promise<unknown[]>;
}

export const nullKnowledgeIntelligence: KnowledgeIntelligence = {
  async onChange() {},
};
