import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ANDI_FIXTURE = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'persona-spec',
  'fixtures',
  'andi-seo-aeo-cmo',
);

export async function tempDir(prefix = 'unisoul-engine-'): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

export async function text(path: string): Promise<string> {
  return readFile(path, 'utf8');
}

export const SKILL_MD = `---
name: Competitor watch
description: Track what rival pages changed and when, then summarise the moves that matter.
---

# Competitor watch

1. List the rival pages to watch.
2. Compare each page with its last snapshot.
3. Summarise changes that affect our positioning.
`;
