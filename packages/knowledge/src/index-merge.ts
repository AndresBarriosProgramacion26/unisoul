import {
  renderKnowledgeIndex,
  type KnowledgeEntry,
  type KnowledgeIndex,
  type KnowledgeIndexItem,
} from '@unisoul-ai/persona-spec';
import type { StoredKnowledgeEntry } from './types.js';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function indexItem(entry: KnowledgeEntry, path: string): KnowledgeIndexItem {
  return {
    title: entry.title,
    path,
    id: entry.id,
    status: entry.status,
    category: entry.category,
    ...(entry.summary ? { summary: entry.summary } : {}),
    ...(entry.review_by ? { review_by: entry.review_by } : {}),
  };
}

/**
 * Published entries, plus the caller's overlay when supplied.
 * Overlay replaces a published row with the same id. Overlay-only rows are included.
 * Callers that must not see the overlay omit it.
 */
export function buildKnowledgeIndex(input: {
  persona: string;
  published: StoredKnowledgeEntry[];
  overlay?: StoredKnowledgeEntry[];
}): KnowledgeIndex {
  const overlay = input.overlay ?? [];
  const overlayById = new Map(overlay.map((row) => [row.entry.id, row]));
  const seen = new Set<string>();
  const items: KnowledgeIndexItem[] = [];
  const published = input.published
    .filter((row) => row.entry.visibility === 'public')
    .sort((left, right) => left.entry.id.localeCompare(right.entry.id));
  for (const row of published) {
    const local = overlayById.get(row.entry.id);
    const source = local ?? row;
    items.push(indexItem(source.entry, source.path));
    seen.add(row.entry.id);
  }
  const overlayOnly = overlay
    .filter((row) => !seen.has(row.entry.id))
    .sort((left, right) => left.entry.id.localeCompare(right.entry.id));
  for (const row of overlayOnly) {
    items.push(indexItem(row.entry, row.path));
  }
  items.sort((left, right) => left.id.localeCompare(right.id));
  const index: KnowledgeIndex = {
    knowledge_spec: '0.1',
    persona: input.persona,
    title: `${input.persona} knowledge`,
    updated: today(),
    entries: items.length,
    items,
    extras: {},
    source: '',
  };
  index.source = renderKnowledgeIndex(index);
  return index;
}

/** When both layers match an id, keep the overlay hit. */
export function preferOverlayHits<T extends { id: string; layer: string }>(hits: T[]): T[] {
  const best = new Map<string, T>();
  for (const hit of hits) {
    const current = best.get(hit.id);
    if (!current || (hit.layer === 'overlay' && current.layer !== 'overlay')) {
      best.set(hit.id, hit);
    }
  }
  return [...best.values()];
}
