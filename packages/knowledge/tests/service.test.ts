import { mkdir, mkdtemp, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runKnowledgeContract } from '../src/contract.js';
import { KnowledgeContentError } from '../src/errors.js';
import {
  applyOwnerKnowledgeView,
  FilesKnowledgeStore,
  KnowledgeService,
  knowledgeToolCatalog,
} from '../src/index.js';
import { renderPersonaSoulMarkdown } from '@unisoul-ai/persona-spec';

const publicEntry = `---
knowledge_spec: "0.1"
id: content/demand-check
title: Demand check first
type: heuristic
category: content
summary: Check demand before writing a new page.
status: untested
confidence: low
created: 2026-12-02
updated: 2026-12-02
version: 1
visibility: public
---

# Demand check first

## Claim

Check search demand before writing a new page.
`;

describe('knowledge service file store', () => {
  it('imports Andi, forks, searches, and rejects sensitive writes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aa-knowledge-'));
    await runKnowledgeContract(new FilesKnowledgeStore(root));
  });

  it('records fork lineage against the origin slug', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aa-knowledge-'));
    await runKnowledgeContract(new FilesKnowledgeStore(root), {
      origin: { workspaceId: 'ws-contract', personaId: 'persona-origin', slug: 'origin-slug' },
      fork: { workspaceId: 'ws-contract', personaId: 'persona-fork', slug: 'fork-slug' },
    });
  });

  it('rejects a complete private entry that contains a secret or a client figure', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aa-knowledge-'));
    const service = new KnowledgeService(new FilesKnowledgeStore(root));
    const persona = { workspaceId: 'ws', personaId: 'persona', slug: 'persona' };
    const secret = `---
knowledge_spec: "0.1"
id: content/leaked-secret
title: Do not store
type: heuristic
category: content
summary: A private note.
status: untested
confidence: low
created: 2026-12-02
updated: 2026-12-02
version: 1
visibility: private
---

The key is api_key: "sk-live-abcdefghijklmnop".
`;
    const figure = `---
knowledge_spec: "0.1"
id: content/client-figure
title: Client result
type: observation
category: content
summary: A private note.
status: supported
confidence: medium
created: 2026-12-02
updated: 2026-12-02
version: 1
visibility: private
---

Client Braiv revenue was 12000 last month.
`;
    await expect(service.create(persona, secret)).rejects.toBeInstanceOf(KnowledgeContentError);
    await expect(service.create(persona, secret)).rejects.toMatchObject({
      code: 'knowledge_sensitive_blocked',
    });
    await expect(service.create(persona, figure)).rejects.toMatchObject({
      code: 'knowledge_needs_review',
    });
  });

  it('exports split and compact tool catalogues', () => {
    expect(knowledgeToolCatalog('split').map((tool) => tool.name)).toEqual([
      'aa__knowledge_search',
      'aa__knowledge_get',
      'aa__knowledge_create',
      'aa__knowledge_refine',
      'aa__knowledge_record_evidence',
      'aa__knowledge_propose_publish',
    ]);
    expect(knowledgeToolCatalog('compact').map((tool) => tool.name)).toEqual([
      'aa__knowledge',
      'aa__knowledge_write',
    ]);
  });

  it('merges the caller overlay into index and apply, and keeps it out of export', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aa-knowledge-'));
    const service = new KnowledgeService(new FilesKnowledgeStore(root));
    const persona = { workspaceId: 'ws', personaId: 'persona', slug: 'persona' };
    const published = entryMarkdown({
      id: 'content/shared-play',
      title: 'Published title',
      visibility: 'public',
      body: 'Write the page after a demand check, and keep the notes in general terms.',
    });
    await service.importEntries(persona, [published]);
    await service.refine(persona, {
      id: 'content/shared-play',
      baseVersion: 1,
      reason: 'Owner overlay replaces the published row.',
      markdown: entryMarkdown({
        id: 'content/shared-play',
        title: 'Overlay title',
        visibility: 'private',
        body: 'Write the page after a demand check, and keep the notes in general terms.',
      }),
    });
    await service.create(
      persona,
      entryMarkdown({
        id: 'content/generic-phrases',
        title: 'Generic phrases',
        visibility: 'private',
        body: 'Talk about client figures and the customer problem in general terms.',
      }),
    );

    const index = await service.index(persona);
    expect(index.markdown).toContain('Overlay title');
    expect(index.markdown).not.toContain('Published title');
    expect(index.markdown).toContain('content/generic-phrases');
    expect(index.entries).toBe(2);

    const soul = renderPersonaSoulMarkdown({
      slug: 'persona',
      name: 'Persona',
      mission: { goal: 'Grow organic search' },
      soul: { summary: 'Judgment before tactics.' },
      skills: [],
      apps: [],
    });
    const view = applyOwnerKnowledgeView(soul, index);
    expect(view.soul_md).toContain('## Knowledge');
    expect(view.knowledge_index).toContain('content/generic-phrases');
    expect(applyOwnerKnowledgeView(soul, null).soul_md).toBe(soul);
    expect(applyOwnerKnowledgeView(soul, { markdown: index.markdown, entries: 0 }).soul_md).toBe(
      soul,
    );

    const bundle = await service.exportBundle(persona);
    expect(bundle.indexMarkdown).toContain('Published title');
    expect(bundle.indexMarkdown).not.toContain('Overlay title');
    expect(bundle.indexMarkdown).not.toContain('content/generic-phrases');
    expect(bundle.files.some((file) => file.markdown.includes('content/generic-phrases'))).toBe(
      false,
    );
  });

  it('reimports an existing private set in place and still conflicts without base_version', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aa-knowledge-'));
    const store = new FilesKnowledgeStore(root);
    const service = new KnowledgeService(store);
    const persona = { workspaceId: 'ws', personaId: 'persona', slug: 'persona' };
    const existing = [1, 2, 3, 4, 5].map((index) =>
      entryMarkdown({
        id: `content/existing-${index}`,
        title: `Existing ${index}`,
        visibility: 'private',
        body: `Keep note ${index} in general terms.`,
      }),
    );
    await service.importEntries(persona, existing);
    const unchangedPath = join(
      root,
      'workspaces',
      'ws',
      'private',
      'persona',
      'knowledge-overlay',
      'knowledge',
      'content',
      'existing-1.md',
    );
    const past = new Date('2020-01-01T00:00:00.000Z');
    await utimes(unchangedPath, past, past);
    const edited = existing[4]!.replace(
      'Keep note 5 in general terms.',
      'Revise note 5 in general terms.',
    );
    const added = [1, 2, 3].map((index) =>
      entryMarkdown({
        id: `content/added-${index}`,
        title: `Added ${index}`,
        visibility: 'private',
        body: `Add note ${index} in general terms.`,
      }),
    );
    const imported = await service.importEntries(persona, [
      ...existing.slice(0, 4),
      edited,
      ...added,
    ]);
    expect(imported).toHaveLength(8);
    expect((await service.index(persona)).entries).toBe(8);
    expect((await stat(unchangedPath)).mtimeMs).toBe(past.getTime());
    const revised = await service.get(persona, 'content/existing-5');
    expect(revised.entry.body).toContain('Revise note 5');
    await expect(store.put(persona, revised.entry, { layer: 'overlay' })).rejects.toMatchObject({
      code: 'knowledge_version_conflict',
      status: 409,
    });
    expect((await service.get(persona, 'content/existing-5')).entry.body).toContain(
      'Revise note 5',
    );
  });

  it('does not flag generic phrases and still flags a client MRR figure', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aa-knowledge-'));
    const service = new KnowledgeService(new FilesKnowledgeStore(root));
    const persona = { workspaceId: 'ws', personaId: 'persona', slug: 'persona' };
    const created = await service.create(
      persona,
      entryMarkdown({
        id: 'content/generic-phrases',
        title: 'Generic phrases',
        visibility: 'private',
        body: 'Talk about client figures and the customer problem in general terms.',
      }),
    );
    expect(created.entry.entry.id).toBe('content/generic-phrases');
    await expect(
      service.create(
        persona,
        entryMarkdown({
          id: 'content/client-mrr',
          title: 'Client MRR',
          visibility: 'private',
          body: "The client's MRR is $48,000.",
        }),
      ),
    ).rejects.toMatchObject({ code: 'knowledge_needs_review' });
  });
  it('ignores SOUL.md and vendored skills that sit beside knowledge in the persona folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aa-knowledge-'));
    const persona = { workspaceId: 'local', personaId: 'local:andi', slug: 'andi' };
    const personaDir = join(root, 'workspaces', 'local', 'personas', 'andi');
    await mkdir(join(personaDir, 'skills', 'seo-site-audit'), { recursive: true });
    await writeFile(
      join(personaDir, 'SOUL.md'),
      '---\nname: Andi\nslug: andi\n---\n\n# Andi\n',
      'utf8',
    );
    await writeFile(
      join(personaDir, 'skills', 'seo-site-audit', 'SKILL.md'),
      '---\nname: Site audit\ndescription: Audit a site.\n---\n',
      'utf8',
    );
    const service = new KnowledgeService(new FilesKnowledgeStore(root));
    await service.importEntries(persona, [publicEntry]);
    const hits = await service.search(persona, { text: 'demand' });
    expect(hits.map((hit) => hit.id)).toEqual(['content/demand-check']);
    const index = await service.index(persona);
    expect(index.markdown).toContain('content/demand-check');
  });
});

function entryMarkdown(input: {
  id: string;
  title: string;
  visibility: 'public' | 'private';
  body: string;
}): string {
  return `---
knowledge_spec: "0.1"
id: ${input.id}
title: ${input.title}
type: heuristic
category: content
summary: A reusable note.
status: untested
confidence: low
created: 2026-12-02
updated: 2026-12-02
version: 1
visibility: ${input.visibility}
---

${input.body}
`;
}
