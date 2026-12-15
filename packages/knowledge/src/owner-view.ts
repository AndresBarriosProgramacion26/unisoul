import { ensureSoulKnowledgeReference } from '@unisoul-ai/persona-spec';

/**
 * Insert the soul Knowledge section when the caller's merged index is non-empty.
 * A null index (another person's persona) leaves the published soul unchanged.
 */
export function applyOwnerKnowledgeView(
  soulMd: string,
  index: { markdown: string; entries: number } | null,
): {
  soul_md: string;
  knowledge_index?: string;
  knowledge_entries?: number;
} {
  if (!index || index.entries <= 0) {
    return { soul_md: soulMd };
  }
  return {
    soul_md: ensureSoulKnowledgeReference(soulMd, {
      index: 'KNOWLEDGE.md',
      entries: index.entries,
    }),
    knowledge_index: index.markdown,
    knowledge_entries: index.entries,
  };
}
