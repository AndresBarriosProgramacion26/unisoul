import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KnowledgeContentError } from './errors.js';
import { KnowledgeService } from './service.js';
import type { KnowledgeStore, PersonaRef } from './types.js';

function fixtureMarkdowns(): string[] {
  const root = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    'persona-spec',
    'fixtures',
    'andi-seo-aeo-cmo',
    'knowledge',
  );
  const files: string[] = [];
  for (const category of readdirSync(root)) {
    const dir = join(root, category);
    for (const name of readdirSync(dir)) {
      if (name.endsWith('.md')) {
        files.push(readFileSync(join(dir, name), 'utf8'));
      }
    }
  }
  return files;
}

const privatePlay = `---
knowledge_spec: "0.1"
id: content/draft-from-notes
title: Draft from notes
type: heuristic
category: content
summary: Turn a repeated question into one page only after a demand check.
status: untested
confidence: low
created: 2026-12-02
updated: 2026-12-02
version: 1
visibility: private
---

# Draft from notes

## Claim

Write the page after a demand check, and keep the notes in general terms.
`;

/**
 * Shared scenario for the file store and the Postgres store.
 * Creates Andi's public knowledge, forks it, then searches and reads an entry.
 */
export async function runKnowledgeContract(
  store: KnowledgeStore,
  refs?: { origin: PersonaRef; fork: PersonaRef },
): Promise<void> {
  const service = new KnowledgeService(store);
  const origin: PersonaRef = refs?.origin ?? {
    workspaceId: 'ws-contract',
    personaId: 'persona-andi',
    slug: 'andi-seo-aeo-cmo',
  };
  const fork: PersonaRef = refs?.fork ?? {
    workspaceId: 'ws-contract',
    personaId: 'persona-fork',
    slug: 'andi-fork',
  };
  const imported = await service.importEntries(origin, fixtureMarkdowns());
  if (imported.length < 4) {
    throw new Error(`expected Andi entries, got ${imported.length}`);
  }
  const index = await service.index(origin);
  if (!index.markdown.includes('content/visible-faqs-no-faq-schema')) {
    throw new Error('index missing Andi entry');
  }
  const hits = await service.search(origin, { text: 'FAQ schema' });
  if (!hits.some((hit) => hit.id === 'content/visible-faqs-no-faq-schema')) {
    throw new Error('search missed the FAQ entry');
  }
  const got = await service.get(origin, 'content/visible-faqs-no-faq-schema');
  if (got.entry.visibility !== 'public') {
    throw new Error('Andi fixture entry should stay public on import');
  }
  const copied = await service.forkPublished(origin, fork);
  if (!copied.copied.includes('content/visible-faqs-no-faq-schema')) {
    throw new Error('fork did not copy published knowledge');
  }
  const forked = await service.get(fork, 'content/visible-faqs-no-faq-schema');
  if (!forked.entry.forked_from?.includes(`${origin.slug}#`)) {
    throw new Error('fork lineage missing');
  }
  const overlayOnFork = await service.search(fork, { layer: 'overlay', text: 'FAQ' });
  if (overlayOnFork.length > 0) {
    throw new Error('fork copied the private overlay');
  }

  const created = await service.create(origin, privatePlay);
  if (created.entry.entry.visibility !== 'private' || created.entry.entry.licence) {
    throw new Error('new entries must be private and unlicensed');
  }
  const withOverlay = await service.index(origin);
  if (!withOverlay.markdown.includes('content/draft-from-notes')) {
    throw new Error('owner index omitted the private overlay entry');
  }
  const bundle = await service.exportBundle(origin);
  if (
    bundle.indexMarkdown.includes('content/draft-from-notes') ||
    bundle.files.some((file) => file.markdown.includes('content/draft-from-notes'))
  ) {
    throw new Error('export included a private overlay entry');
  }
  await expectReject(
    service.create(
      origin,
      privatePlay
        .replace('id: content/draft-from-notes', 'id: content/leaked-secret')
        .replace('## Claim', '## Claim\n\napi_key: "sk-live-abcdefghijklmnop"'),
    ),
    'blocked',
  );
  await expectReject(
    service.recordEvidence(origin, 'content/draft-from-notes', {
      date: '2026-12-02',
      kind: 'experiment',
      outcome: 'supports',
      summary: 'Client Braiv revenue was $12000 and traffic was 1,400 searches/month.',
    }),
    'review',
  );
  const evidence = await service.recordEvidence(origin, 'content/draft-from-notes', {
    date: '2026-12-02',
    kind: 'experiment',
    outcome: 'inconclusive',
    summary: 'A first test started. No ranking verdict yet. Details stay out of knowledge.',
  });
  if (evidence.visibility !== 'private') {
    throw new Error('evidence must stay private');
  }
  const preview = await service.proposePublish(origin, {
    id: 'content/draft-from-notes',
    targetPersonaId: origin.personaId,
  });
  if (
    preview.upstream_suggestion !== false ||
    !preview.preview_markdown.includes('visibility: public')
  ) {
    throw new Error('propose publish should preview a public copy on the same persona');
  }
  await expectCode(
    service.proposePublish(origin, {
      id: 'content/draft-from-notes',
      targetPersonaId: 'someone-else',
    }),
    'upstream_suggestion_not_supported',
  );
}

async function expectReject(
  promise: Promise<unknown>,
  disposition: 'blocked' | 'review',
): Promise<void> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof KnowledgeContentError && error.disposition === disposition) {
      return;
    }
    throw error;
  }
  throw new Error(`expected ${disposition} rejection`);
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error as { code: string }).code === code) {
      return;
    }
    throw error;
  }
  throw new Error(`expected ${code}`);
}
