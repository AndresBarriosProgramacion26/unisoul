import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import {
  hashKnowledgeEntry,
  parseKnowledgeEntry,
  parseKnowledgeIndex,
  renderKnowledgeEntry,
  renderKnowledgeIndex,
  type KnowledgeEntry,
  type KnowledgeEvidence,
  type KnowledgeIndex,
  type KnowledgeStatus,
} from '@unisoul-ai/persona-spec';
import { KnowledgeServiceError } from './errors.js';
import { buildKnowledgeIndex, preferOverlayHits } from './index-merge.js';
import type {
  KnowledgeBundle,
  KnowledgeEvidenceRecord,
  KnowledgeHit,
  KnowledgeLayer,
  KnowledgeQuery,
  KnowledgeStore,
  PersonaRef,
  StoredKnowledgeEntry,
} from './types.js';

const ENTRY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/;

function safeSegment(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new KnowledgeServiceError('invalid_persona', `${label} is not a safe path segment.`);
  }
  return trimmed;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function entryPath(id: string): string {
  if (!ENTRY_ID.test(id)) {
    throw new KnowledgeServiceError('invalid_knowledge_id', `Knowledge id "${id}" is not valid.`);
  }
  return `knowledge/${id}.md`;
}

function isStale(reviewBy: string | undefined): boolean {
  return Boolean(reviewBy && reviewBy < today());
}

async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

async function walkMarkdown(dir: string): Promise<string[]> {
  let entries: Array<{ name: string; isDirectory: () => boolean }> = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        entry.name === '.history' ||
        entry.name === '.obsidian' ||
        entry.name === '_attachments'
      ) {
        continue;
      }
      files.push(...(await walkMarkdown(path)));
    } else if (entry.name.endsWith('.md') && entry.name !== 'KNOWLEDGE.md') {
      files.push(path);
    }
  }
  return files;
}

export class FilesKnowledgeStore implements KnowledgeStore {
  constructor(private readonly root: string) {}

  private personaDir(persona: PersonaRef): string {
    return join(
      this.root,
      'workspaces',
      safeSegment(persona.workspaceId, 'workspaceId'),
      'personas',
      safeSegment(persona.slug, 'slug'),
    );
  }

  private privateDir(persona: PersonaRef): string {
    return join(
      this.root,
      'workspaces',
      safeSegment(persona.workspaceId, 'workspaceId'),
      'private',
      safeSegment(persona.slug, 'slug'),
    );
  }

  private layerRoot(persona: PersonaRef, layer: KnowledgeLayer): string {
    return layer === 'published'
      ? this.personaDir(persona)
      : join(this.privateDir(persona), 'knowledge-overlay');
  }

  private async readLayer(
    persona: PersonaRef,
    layer: KnowledgeLayer,
  ): Promise<StoredKnowledgeEntry[]> {
    const root = this.layerRoot(persona, layer);
    // Entries are always written under `knowledge/` (see entryPath). The published root is
    // the persona folder itself, which also holds SOUL.md and skills/, so only walk there.
    const files = await walkMarkdown(join(root, 'knowledge'));
    const stored: StoredKnowledgeEntry[] = [];
    for (const file of files) {
      const markdown = await readFile(file, 'utf8');
      const entry = parseKnowledgeEntry(markdown);
      const rel = relative(root, file).replace(/\\/g, '/');
      stored.push({
        entry,
        layer,
        path: rel,
        contentSha256: hashKnowledgeEntry(entry),
        revision: entry.version,
      });
    }
    return stored;
  }

  private async writeEntry(
    persona: PersonaRef,
    entry: KnowledgeEntry,
    layer: KnowledgeLayer,
    reason?: string,
  ): Promise<StoredKnowledgeEntry> {
    const root = this.layerRoot(persona, layer);
    const rel = entryPath(entry.id);
    const absolute = resolve(root, rel);
    if (!absolute.startsWith(resolve(root))) {
      throw new KnowledgeServiceError(
        'invalid_knowledge_id',
        'Knowledge path escapes the persona folder.',
      );
    }
    const markdown = renderKnowledgeEntry(entry);
    await ensureDir(dirname(absolute));
    await writeFile(absolute, markdown, 'utf8');
    const historyDir = join(this.privateDir(persona), '.history', layer, entry.id);
    await ensureDir(historyDir);
    await writeFile(join(historyDir, `${entry.version}.md`), markdown, 'utf8');
    await writeFile(
      join(historyDir, `${entry.version}.json`),
      JSON.stringify({ reason: reason ?? null, sha256: hashKnowledgeEntry(entry) }),
      'utf8',
    );
    if (layer === 'published') {
      await this.rebuildIndex(persona);
    }
    return {
      entry,
      layer,
      path: rel,
      contentSha256: hashKnowledgeEntry(entry),
      revision: entry.version,
    };
  }

  private async rebuildIndex(persona: PersonaRef): Promise<void> {
    const published = await this.readLayer(persona, 'published');
    const items = published
      .filter((row) => row.entry.visibility === 'public')
      .sort((left, right) => left.entry.id.localeCompare(right.entry.id))
      .map((row) => ({
        title: row.entry.title,
        path: row.path,
        id: row.entry.id,
        status: row.entry.status,
        category: row.entry.category,
        summary: row.entry.summary,
        ...(row.entry.review_by ? { review_by: row.entry.review_by } : {}),
      }));
    const index: KnowledgeIndex = {
      knowledge_spec: '0.1',
      persona: persona.slug,
      title: `${persona.slug} knowledge`,
      updated: today(),
      entries: items.length,
      items,
      extras: {},
      source: '',
    };
    const markdown = renderKnowledgeIndex(index);
    await ensureDir(this.personaDir(persona));
    await writeFile(join(this.personaDir(persona), 'KNOWLEDGE.md'), markdown, 'utf8');
  }

  async getIndex(
    persona: PersonaRef,
    opts?: { layer?: 'published' | 'overlay' | 'merged' },
  ): Promise<KnowledgeIndex> {
    if (opts?.layer === 'overlay') {
      return buildKnowledgeIndex({
        persona: persona.slug,
        published: [],
        overlay: await this.readLayer(persona, 'overlay'),
      });
    }
    const raw = await readOptional(join(this.personaDir(persona), 'KNOWLEDGE.md'));
    if (!raw) {
      if (opts?.layer === 'merged') {
        return buildKnowledgeIndex({
          persona: persona.slug,
          published: await this.readLayer(persona, 'published'),
          overlay: await this.readLayer(persona, 'overlay'),
        });
      }
      const empty: KnowledgeIndex = {
        knowledge_spec: '0.1',
        persona: persona.slug,
        title: `${persona.slug} knowledge`,
        updated: today(),
        entries: 0,
        items: [],
        extras: {},
        source: '',
      };
      empty.source = renderKnowledgeIndex(empty);
      return empty;
    }
    if (opts?.layer !== 'merged') {
      return parseKnowledgeIndex(raw);
    }
    return buildKnowledgeIndex({
      persona: persona.slug,
      published: await this.readLayer(persona, 'published'),
      overlay: await this.readLayer(persona, 'overlay'),
    });
  }

  async search(persona: PersonaRef, query: KnowledgeQuery): Promise<KnowledgeHit[]> {
    const layers: KnowledgeLayer[] =
      query.layer === 'published' || query.layer === 'overlay'
        ? [query.layer]
        : ['published', 'overlay'];
    const rows = (await Promise.all(layers.map((layer) => this.readLayer(persona, layer)))).flat();
    const tokens = (query.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const hits: KnowledgeHit[] = [];
    for (const row of rows) {
      if (query.category && row.entry.category !== query.category) {
        continue;
      }
      if (query.status && row.entry.status !== query.status) {
        continue;
      }
      if (query.skill && !(row.entry.skills ?? []).includes(query.skill)) {
        continue;
      }
      if (query.tags && !query.tags.every((tag) => (row.entry.tags ?? []).includes(tag))) {
        continue;
      }
      if (query.dueForReview && !isStale(row.entry.review_by)) {
        continue;
      }
      const hay =
        `${row.entry.title}\n${row.entry.summary}\n${row.entry.body}\n${(row.entry.tags ?? []).join(' ')}`.toLowerCase();
      let score = tokens.length === 0 ? 1 : 0;
      for (const token of tokens) {
        if (row.entry.title.toLowerCase().includes(token)) {
          score += 3;
        }
        if (row.entry.summary.toLowerCase().includes(token)) {
          score += 2;
        }
        if (hay.includes(token)) {
          score += 1;
        }
      }
      if (score === 0) {
        continue;
      }
      hits.push({
        id: row.entry.id,
        title: row.entry.title,
        summary: row.entry.summary,
        status: row.entry.status,
        confidence: row.entry.confidence,
        path: row.path,
        score,
        layer: row.layer,
        stale: isStale(row.entry.review_by),
        visibility: row.entry.visibility,
      });
    }
    const chosen =
      query.layer === 'published' || query.layer === 'overlay' ? hits : preferOverlayHits(hits);
    chosen.sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
    return chosen.slice(0, query.limit ?? 20);
  }

  async get(
    persona: PersonaRef,
    id: string,
    opts?: { includeEvidence?: 'public' | 'private'; layer?: 'published' | 'overlay' },
  ): Promise<StoredKnowledgeEntry | null> {
    const overlay = (await this.readLayer(persona, 'overlay')).find((row) => row.entry.id === id);
    const published = (await this.readLayer(persona, 'published')).find(
      (row) => row.entry.id === id,
    );
    if (opts?.layer === 'published') {
      return published ?? null;
    }
    if (opts?.layer === 'overlay') {
      return overlay ?? null;
    }
    return overlay ?? published ?? null;
  }

  async put(
    persona: PersonaRef,
    entry: KnowledgeEntry,
    opts: { layer: KnowledgeLayer; baseVersion?: number; reason?: string },
  ): Promise<StoredKnowledgeEntry> {
    const current = (await this.readLayer(persona, opts.layer)).find(
      (row) => row.entry.id === entry.id,
    );
    if (opts.baseVersion !== undefined && current && current.revision !== opts.baseVersion) {
      throw new KnowledgeServiceError(
        'knowledge_version_conflict',
        `Knowledge ${entry.id} is at version ${current.revision}.`,
        409,
      );
    }
    if (opts.baseVersion !== undefined && !current) {
      throw new KnowledgeServiceError('not_found', `Knowledge ${entry.id} was not found.`, 404);
    }
    if (current && opts.baseVersion === undefined && opts.layer === 'overlay') {
      throw new KnowledgeServiceError(
        'knowledge_version_conflict',
        `Pass base_version ${current.revision} to refine ${entry.id}.`,
        409,
      );
    }
    return this.writeEntry(persona, entry, opts.layer, opts.reason);
  }

  async appendEvidence(
    persona: PersonaRef,
    id: string,
    evidence: KnowledgeEvidence,
  ): Promise<KnowledgeEvidenceRecord> {
    const dir = join(this.privateDir(persona), 'observations');
    await ensureDir(dir);
    const record: KnowledgeEvidenceRecord = {
      ...evidence,
      id: `${evidence.date}-${id.replace(/\//g, '-')}-${Date.now()}`,
      entry_key: id,
      visibility: 'private',
    };
    const markdown = `---
knowledge_spec: "0.1"
type: observation
entry: ${id}
visibility: private
date: ${evidence.date}
kind: ${evidence.kind ?? 'observation'}
outcome: ${evidence.outcome}
---

${evidence.summary}
`;
    await writeFile(join(dir, `${record.id}.md`), markdown, 'utf8');
    return record;
  }

  async listEvidence(persona: PersonaRef, id: string): Promise<KnowledgeEvidenceRecord[]> {
    const dir = join(this.privateDir(persona), 'observations');
    const files = await walkMarkdown(dir);
    const records: KnowledgeEvidenceRecord[] = [];
    for (const file of files) {
      const markdown = await readFile(file, 'utf8');
      if (!markdown.includes(`entry: ${id}`)) {
        continue;
      }
      const summary = markdown.split('\n---\n').pop()?.trim() ?? '';
      records.push({
        id: file.split('/').pop()?.replace(/\.md$/, '') ?? id,
        entry_key: id,
        visibility: 'private',
        date: today(),
        outcome: 'inconclusive',
        summary,
      });
    }
    return records;
  }

  async history(persona: PersonaRef, id: string): Promise<StoredKnowledgeEntry[]> {
    const rows: StoredKnowledgeEntry[] = [];
    for (const layer of ['published', 'overlay'] as const) {
      const dir = join(this.privateDir(persona), '.history', layer, id);
      let names: string[] = [];
      try {
        names = await readdir(dir);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw error;
        }
      }
      for (const name of names.filter((item) => item.endsWith('.md')).sort()) {
        const markdown = await readFile(join(dir, name), 'utf8');
        const entry = parseKnowledgeEntry(markdown);
        rows.push({
          entry,
          layer,
          path: entryPath(entry.id),
          contentSha256: hashKnowledgeEntry(entry),
          revision: entry.version,
        });
      }
    }
    return rows;
  }

  async exportBundle(persona: PersonaRef, ids?: string[]): Promise<KnowledgeBundle> {
    const index = await this.getIndex(persona, { layer: 'published' });
    const wanted = new Set(ids ?? index.items.map((item) => item.id));
    const published = await this.readLayer(persona, 'published');
    const files = published
      .filter((row) => row.entry.visibility === 'public' && wanted.has(row.entry.id))
      .map((row) => ({ path: row.path, markdown: renderKnowledgeEntry(row.entry) }));
    const indexMarkdown = await readOptional(join(this.personaDir(persona), 'KNOWLEDGE.md'));
    return {
      indexMarkdown: indexMarkdown ?? index.source,
      files,
    };
  }

  async copyPublished(from: PersonaRef, to: PersonaRef): Promise<{ copied: string[] }> {
    const bundle = await this.exportBundle(from);
    const copied: string[] = [];
    for (const file of bundle.files) {
      const entry = parseKnowledgeEntry(file.markdown);
      entry.forked_from = `${from.slug}#${entry.id}@${entry.version}`;
      await this.writeEntry(to, entry, 'published');
      copied.push(entry.id);
    }
    return { copied };
  }
}

export function knowledgeStatusValues(): readonly KnowledgeStatus[] {
  return ['untested', 'testing', 'supported', 'mixed', 'refuted', 'superseded'];
}
