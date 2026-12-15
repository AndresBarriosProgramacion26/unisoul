import {
  estimateKnowledgeTokens,
  hashKnowledgeEntry,
  knowledgeIndexForInjection,
  knowledgeIndexNearTokenCap,
  parseKnowledgeEntry,
  renderKnowledgeEntry,
  type KnowledgeEntry,
  type KnowledgeEvidence,
} from '@unisoul-ai/persona-spec';
import { KnowledgeContentError, KnowledgeServiceError } from './errors.js';
import { assertKnowledgeStorable, assertPublishableEntry, findingsForProse } from './policy.js';
import type {
  KnowledgeBundle,
  KnowledgeEvidenceRecord,
  KnowledgeHit,
  KnowledgeIntelligence,
  KnowledgeQuery,
  KnowledgeStore,
  PersonaRef,
  StoredKnowledgeEntry,
} from './types.js';
import { nullKnowledgeIntelligence } from './types.js';
import { zipStoredFiles } from './zip.js';

export interface KnowledgeWriteResult {
  entry: StoredKnowledgeEntry;
  content_sha256: string;
}

function forcePrivate(markdown: string): KnowledgeEntry {
  const entry = parseKnowledgeEntry(markdown);
  const authoredLicence = /^\s*licence\s*:/m.test(markdown);
  entry.visibility = 'private';
  if (!authoredLicence) {
    entry.licence = undefined;
  }
  return entry;
}

function touchUpdated(entry: KnowledgeEntry): void {
  entry.updated = new Date().toISOString().slice(0, 10);
}

export class KnowledgeService {
  constructor(
    private readonly store: KnowledgeStore,
    private readonly intelligence: KnowledgeIntelligence = nullKnowledgeIntelligence,
  ) {}

  async index(
    persona: PersonaRef,
    opts: { layer?: 'published' | 'overlay' | 'merged' } = {},
  ): Promise<{
    layer: 'published' | 'overlay' | 'merged';
    markdown: string;
    estimated_tokens: number;
    reduced: boolean;
    entries: number;
    index_near_token_cap: boolean;
    /** Set when the published layer has no public revision to read. */
    no_public_revision?: true;
  }> {
    const layer = opts.layer ?? 'merged';
    const index = await this.store.getIndex(persona, { layer });
    const injected = knowledgeIndexForInjection(index);
    const fullTokens = estimateKnowledgeTokens(index.source);
    return {
      layer,
      ...(index.extras.no_public_revision === true ? { no_public_revision: true as const } : {}),
      markdown: injected.markdown,
      estimated_tokens: injected.estimated_tokens,
      reduced: injected.reduced,
      entries: index.items.length,
      index_near_token_cap: knowledgeIndexNearTokenCap(fullTokens),
    };
  }

  async search(persona: PersonaRef, query: KnowledgeQuery): Promise<KnowledgeHit[]> {
    const retrieved = await this.intelligence.retrieve?.(persona, query);
    if (retrieved && retrieved.length > 0) {
      return retrieved;
    }
    return this.store.search(persona, query);
  }

  async get(
    persona: PersonaRef,
    id: string,
    opts?: { includeEvidence?: 'public' | 'private'; layer?: 'published' | 'overlay' },
  ): Promise<StoredKnowledgeEntry & { observations?: KnowledgeEvidenceRecord[] }> {
    const stored = await this.store.get(persona, id, opts);
    if (!stored) {
      throw new KnowledgeServiceError('not_found', `Knowledge "${id}" was not found.`, 404);
    }
    if (opts?.includeEvidence === 'private') {
      const observations = await this.store.listEvidence(persona, id);
      return { ...stored, observations };
    }
    return stored;
  }

  /** Agent-authored entries always land in the private overlay. */
  async create(persona: PersonaRef, markdown: string): Promise<KnowledgeWriteResult> {
    const entry = forcePrivate(markdown);
    const existing = await this.store.get(persona, entry.id).catch(() => null);
    if (existing) {
      throw new KnowledgeServiceError(
        'knowledge_exists',
        `Knowledge "${entry.id}" already exists. Refine it instead.`,
        409,
      );
    }
    assertKnowledgeStorable(entry);
    const stored = await this.store.put(persona, entry, { layer: 'overlay' });
    await this.intelligence.onChange({
      type: 'knowledge.entry.upserted',
      persona,
      layer: 'overlay',
      entryKey: entry.id,
      contentSha256: stored.contentSha256,
    });
    return { entry: stored, content_sha256: stored.contentSha256 };
  }

  /**
   * Import bundle entries. Public entries stay public when they pass the same
   * sensitive-content checks. Private entries stay private.
   *
   * Persona update and build resend the whole private set. An unchanged overlay
   * entry is left as stored. An edited one replaces that overlay row in place.
   * `refine` still requires `base_version` and is not this path.
   */
  async importEntries(persona: PersonaRef, markdowns: string[]): Promise<KnowledgeWriteResult[]> {
    const results: KnowledgeWriteResult[] = [];
    for (const markdown of markdowns) {
      const entry = parseKnowledgeEntry(markdown);
      assertKnowledgeStorable(entry, { publishing: entry.visibility === 'public' });
      const layer = entry.visibility === 'public' ? 'published' : 'overlay';
      if (layer === 'overlay') {
        const existing = await this.store.get(persona, entry.id, { layer: 'overlay' });
        const sha = hashKnowledgeEntry(entry);
        if (existing && existing.contentSha256 === sha) {
          results.push({ entry: existing, content_sha256: existing.contentSha256 });
          continue;
        }
        const stored = await this.store.put(persona, entry, {
          layer,
          ...(existing ? { baseVersion: existing.revision } : {}),
        });
        results.push({ entry: stored, content_sha256: stored.contentSha256 });
        continue;
      }
      const stored = await this.store.put(persona, entry, { layer });
      results.push({ entry: stored, content_sha256: stored.contentSha256 });
    }
    return results;
  }

  async refine(
    persona: PersonaRef,
    input: {
      id: string;
      baseVersion: number;
      reason: string;
      markdown?: string;
      patch?: Partial<
        Pick<KnowledgeEntry, 'title' | 'summary' | 'body' | 'status' | 'confidence' | 'review_by'>
      >;
    },
  ): Promise<KnowledgeWriteResult> {
    const reason = input.reason.trim();
    if (!reason) {
      throw new KnowledgeServiceError('reason_required', 'Refine requires a reason.');
    }
    const current = await this.get(persona, input.id, { includeEvidence: 'private' });
    const next: KnowledgeEntry = input.markdown
      ? parseKnowledgeEntry(input.markdown)
      : { ...current.entry, ...input.patch };
    next.id = current.entry.id;
    next.visibility = 'private';
    next.version = input.baseVersion + 1;
    if (!input.markdown || !/^\s*licence\s*:/m.test(input.markdown)) {
      next.licence = current.entry.licence;
    }
    touchUpdated(next);
    assertKnowledgeStorable(next);
    const stored = await this.store.put(persona, next, {
      layer: 'overlay',
      baseVersion: current.layer === 'overlay' ? input.baseVersion : undefined,
      reason,
    });
    await this.intelligence.onChange({
      type: 'knowledge.entry.upserted',
      persona,
      layer: 'overlay',
      entryKey: next.id,
      contentSha256: stored.contentSha256,
    });
    return { entry: stored, content_sha256: stored.contentSha256 };
  }

  async recordEvidence(
    persona: PersonaRef,
    id: string,
    evidence: KnowledgeEvidence,
  ): Promise<KnowledgeEvidenceRecord> {
    const prose = findingsForProse(evidence.summary);
    if (prose.length > 0) {
      const blocked = prose.filter((finding) => finding.severity === 'error');
      throw new KnowledgeContentError(blocked.length > 0 ? 'blocked' : 'review', prose);
    }
    await this.get(persona, id);
    const record = await this.store.appendEvidence(persona, id, evidence);
    await this.intelligence.onChange({
      type: 'knowledge.evidence.recorded',
      persona,
      layer: 'evidence',
      entryKey: id,
    });
    return record;
  }

  /**
   * Preview a public copy on this persona only. Never targets a different persona.
   */
  async proposePublish(
    persona: PersonaRef,
    input: { id: string; licence?: string; targetPersonaId?: string },
  ): Promise<{
    preview_markdown: string;
    entry_sha256: string;
    upstream_suggestion: false;
  }> {
    if (input.targetPersonaId && input.targetPersonaId !== persona.personaId) {
      throw new KnowledgeServiceError(
        'upstream_suggestion_not_supported',
        'Sanitised learnings publish only to your own persona. Suggest-back to the original persona is not available.',
      );
    }
    const current = await this.get(persona, input.id, { includeEvidence: 'public' });
    const next: KnowledgeEntry = {
      ...current.entry,
      visibility: 'public',
      licence: input.licence?.trim() || current.entry.licence,
    };
    assertPublishableEntry(next);
    const preview = renderKnowledgeEntry(next);
    return {
      preview_markdown: preview,
      entry_sha256: hashKnowledgeEntry(next),
      upstream_suggestion: false,
    };
  }

  async commitPublished(
    persona: PersonaRef,
    ids: string[],
    options?: { author?: string },
  ): Promise<StoredKnowledgeEntry[]> {
    const stored: StoredKnowledgeEntry[] = [];
    for (const id of ids) {
      const current = await this.get(persona, id);
      const next: KnowledgeEntry = { ...current.entry, visibility: 'public' };
      if (options?.author && (!next.authors || next.authors.length === 0)) {
        next.authors = [options.author];
      }
      assertPublishableEntry(next);
      stored.push(await this.store.put(persona, next, { layer: 'published' }));
    }
    return stored;
  }

  async forkPublished(from: PersonaRef, to: PersonaRef): Promise<{ copied: string[] }> {
    if (from.personaId === to.personaId) {
      return { copied: [] };
    }
    return this.store.copyPublished(from, to);
  }

  async exportBundle(persona: PersonaRef, ids?: string[]): Promise<KnowledgeBundle> {
    return this.store.exportBundle(persona, ids);
  }

  async exportZip(persona: PersonaRef, soulMarkdown: string): Promise<Buffer> {
    const bundle = await this.store.exportBundle(persona);
    return zipStoredFiles([
      { path: 'soul.md', body: soulMarkdown },
      { path: 'KNOWLEDGE.md', body: bundle.indexMarkdown },
      ...bundle.files.map((file) => ({ path: file.path, body: file.markdown })),
    ]);
  }
}
