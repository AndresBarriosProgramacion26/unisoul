import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FilesKnowledgeStore } from '../src/files-store.js';
import { KnowledgeService } from '../src/service.js';
import type { PersonaRef } from '../src/types.js';

const ref: PersonaRef = {
  workspaceId: 'ws',
  personaId: 'persona',
  slug: 'andi',
};

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function entry(summary: string): string {
  return `---
knowledge_spec: "0.1"
id: content/demand-before-draft
title: Check demand before drafting
type: heuristic
category: content
summary: ${summary}
status: untested
confidence: low
created: 2026-12-02
updated: 2026-12-02
version: 1
visibility: private
---

Look up demand, then draft.
`;
}

describe('knowledge publish commit', () => {
  it('commits the same entry twice without failing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'knowledge-commit-'));
    roots.push(root);
    const service = new KnowledgeService(new FilesKnowledgeStore(root));
    const created = await service.create(ref, entry('Confirm demand before a new URL.'));
    const first = await service.commitPublished(ref, [created.entry.entry.id]);
    const second = await service.commitPublished(ref, [created.entry.entry.id]);
    expect(first.map((row) => row.entry.id)).toEqual(['content/demand-before-draft']);
    expect(second.map((row) => row.entry.visibility)).toEqual(['public']);
    const index = await service.index(ref);
    expect(index.index_near_token_cap).toBe(false);
    expect(index.entries).toBe(1);
  });

  it('flags an index at 80% or more of the 1500-token cap', async () => {
    const root = await mkdtemp(join(tmpdir(), 'knowledge-cap-'));
    roots.push(root);
    const service = new KnowledgeService(new FilesKnowledgeStore(root));
    await service.create(ref, entry(`${'practice '.repeat(800)}before drafting.`));
    const index = await service.index(ref);
    expect(index.index_near_token_cap).toBe(true);
  });
});
