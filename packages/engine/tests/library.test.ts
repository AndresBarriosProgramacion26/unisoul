import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PersonaLibrary, readPersonaFolder, validatePersonaFolder } from '../src/index.js';
import { ANDI_FIXTURE, tempDir, text } from './helpers.js';

async function andiEntries(): Promise<string[]> {
  const persona = await readPersonaFolder(ANDI_FIXTURE);
  return persona.knowledgeFiles.map((file) => file.markdown);
}

const privateNote = `---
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

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

describe('PersonaLibrary', () => {
  it('imports a persona folder verbatim and lists it', async () => {
    const library = new PersonaLibrary({ root: await tempDir() });
    const imported = await library.importFolder(ANDI_FIXTURE);
    expect(imported.dir).toBe(
      join(library.root, 'workspaces', 'local', 'personas', 'andi-seo-aeo-cmo'),
    );
    expect(imported.soulMarkdown).toBe(await text(join(ANDI_FIXTURE, 'SOUL.md')));
    expect((await library.validate('andi-seo-aeo-cmo')).ok).toBe(true);
    expect(await library.list()).toEqual([
      expect.objectContaining({
        slug: 'andi-seo-aeo-cmo',
        name: 'Andi',
        has_knowledge: true,
        skill_count: 0,
      }),
    ]);
    await expect(library.importFolder(ANDI_FIXTURE)).rejects.toMatchObject({
      code: 'persona_exists',
    });
    await library.importFolder(ANDI_FIXTURE, { overwrite: true });
  });

  it('refuses to import a folder that does not validate', async () => {
    const library = new PersonaLibrary({ root: await tempDir() });
    await expect(library.importFolder(await tempDir())).rejects.toMatchObject({
      code: 'persona_invalid',
    });
  });

  it('creates a persona with knowledge through FilesKnowledgeStore and links it from SOUL.md', async () => {
    const library = new PersonaLibrary({ root: await tempDir() });
    const created = await library.create({
      name: 'Andi Local',
      mission: 'Grow organic search and AI-answer visibility without inventing client figures.',
      soul: 'Use the knowledge index before choosing a play.',
      skills: ['seo-site-audit'],
      knowledge: await andiEntries(),
    });
    expect(created.soul.slug).toBe('andi-local');
    expect(created.soul.revision).toBe(2);
    expect(created.soul.knowledge).toEqual({ index: 'KNOWLEDGE.md', entries: 4 });
    expect(created.knowledgeFiles).toHaveLength(4);
    expect(created.knowledgeIndexMarkdown).toContain('content/visible-faqs-no-faq-schema');
    const result = await validatePersonaFolder(created.dir);
    expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(result.complete).toBe(true);

    const { service, ref } = library.knowledge('andi-local');
    const hits = await service.search(ref, { text: 'FAQ schema' });
    expect(hits.map((hit) => hit.id)).toContain('content/visible-faqs-no-faq-schema');
  });

  it('creates a persona whose only knowledge is private, without a KNOWLEDGE.md link', async () => {
    const library = new PersonaLibrary({ root: await tempDir() });
    const created = await library.create({
      name: 'Notes Only',
      mission: 'Keep working notes.',
      knowledge: [privateNote],
    });
    expect(created.knowledgeIndexMarkdown).toBeNull();
    expect(created.soul.knowledge).toBeUndefined();
    const { service, ref } = library.knowledge('notes-only');
    expect((await service.search(ref, {})).map((hit) => hit.id)).toEqual([
      'content/draft-from-notes',
    ]);
  });

  it('creates nothing when a knowledge entry is refused', async () => {
    const library = new PersonaLibrary({ root: await tempDir() });
    await expect(
      library.create({
        name: 'Leaky',
        mission: 'M',
        knowledge: [
          privateNote,
          privateNote
            .replace('content/draft-from-notes', 'content/leak')
            .replace('keep the notes in general terms', 'use password: hunter2hunter2'),
        ],
      }),
    ).rejects.toMatchObject({ code: 'knowledge_sensitive_blocked' });
    expect(await library.list()).toEqual([]);
    expect(await exists(join(library.root, 'workspaces', 'local', 'private', 'leaky'))).toBe(false);
  });

  it('keeps private knowledge outside the persona folder and out of exports', async () => {
    const library = new PersonaLibrary({ root: await tempDir() });
    await library.importFolder(ANDI_FIXTURE);
    const { service, ref } = library.knowledge('andi-seo-aeo-cmo');
    await service.create(ref, privateNote);

    const personaDir = library.personaDir('andi-seo-aeo-cmo');
    expect(await exists(join(personaDir, 'knowledge', 'content', 'draft-from-notes.md'))).toBe(
      false,
    );
    expect(
      await exists(
        join(
          library.root,
          'workspaces',
          'local',
          'private',
          'andi-seo-aeo-cmo',
          'knowledge-overlay',
          'knowledge',
          'content',
          'draft-from-notes.md',
        ),
      ),
    ).toBe(true);

    const out = join(await tempDir(), 'export');
    await library.exportFolder('andi-seo-aeo-cmo', out);
    const exported = await readPersonaFolder(out);
    expect(exported.knowledgeFiles.map((file) => file.path)).not.toContain(
      'knowledge/content/draft-from-notes.md',
    );
    expect(exported.knowledgeFiles).toHaveLength(4);
    expect(await readdir(out)).toEqual(['KNOWLEDGE.md', 'SOUL.md', 'knowledge']);
    expect(await readFile(join(out, 'SOUL.md'), 'utf8')).toBe(
      await text(join(ANDI_FIXTURE, 'SOUL.md')),
    );
  });

  it('updates, pins and reports missing personas', async () => {
    const library = new PersonaLibrary({ root: await tempDir(), workspace: 'vault' });
    await library.create({
      name: 'Launch Desk',
      mission: 'Ship launches.',
      soul: 'Be calm.',
      skills: ['launch-plan'],
    });
    const updated = await library.update('launch-desk', { description: 'Small launches.' });
    expect(updated.soul.description).toBe('Small launches.');
    expect(updated.dir).toContain(join('workspaces', 'vault', 'personas'));
    await expect(library.get('nobody')).rejects.toMatchObject({ code: 'persona_not_found' });
    await expect(library.create({ name: 'Launch Desk', mission: 'Again.' })).rejects.toMatchObject({
      code: 'persona_exists',
    });
    expect(() => library.personaDir('../escape')).toThrow('Persona slug');
    expect(() => new PersonaLibrary({ root: '/tmp', workspace: '../x' })).toThrow('Workspace');
  });

  describe('search', () => {
    const relayNote = privateNote
      .replace('content/draft-from-notes', 'distribution/shorts-follow-a-trend')
      .replace('category: content', 'category: distribution')
      .replace('title: Draft from notes', 'title: Publish a Short while the trend is live')
      .replace('visibility: private', 'visibility: public')
      .replace(
        'version: 1',
        'version: 1\nsources:\n  - title: How Postiz grew with short video\n    publisher: Postiz blog\n    use: summarised',
      );

    async function library(): Promise<PersonaLibrary> {
      const lib = new PersonaLibrary({ root: await tempDir() });
      await lib.importFolder(ANDI_FIXTURE);
      // Nothing in the name, description or mission says where this persona came from.
      await lib.create({
        name: 'Relay · Trend-Led Distribution Desk',
        slug: 'relay',
        description: 'Turns a live trend into a short video and a place to send viewers.',
        mission: 'Get each launch in front of people while they are already looking.',
        skills: ['postiz-shorts-playbook', 'trend-watch'],
        knowledge: [relayNote],
      });
      await lib.create({
        name: 'Launch Desk',
        description: 'Plans a product launch.',
        mission: 'Ship each launch with a clear story.',
        skills: ['launch-plan'],
      });
      return lib;
    }

    it('finds a persona from a skill name and a knowledge source, and says why', async () => {
      const lib = await library();
      const result = await lib.search("the persona based on Postiz's go-to-market");
      expect(result.terms).toEqual(['postiz', 'go', 'market']);
      expect(result.confidence).toBe('strong');
      expect(result.matches[0]).toMatchObject({
        slug: 'relay',
        library: 'local',
        matched_terms: ['postiz'],
        missed_terms: ['go', 'market'],
        matched_because: 'skill "postiz-shorts-playbook"',
      });
      // Andi mentions a "marketing lead", which is a weaker reason than a name.
      expect(result.matches.map((match) => match.slug)).toEqual(['relay', 'andi-seo-aeo-cmo']);
      expect(result.matches[1]?.matched_because).toContain('marketing lead');
    });

    it('matches knowledge titles, and private notes in the overlay', async () => {
      const lib = await library();
      const title = await lib.search('faq schema');
      expect(title.matches[0]).toMatchObject({ slug: 'andi-seo-aeo-cmo', missed_terms: [] });
      expect(title.matches[0]?.matched_because).toContain('knowledge entry');
      expect(title.confidence).toBe('strong');

      const { service, ref } = lib.knowledge('launch-desk');
      await service.create(ref, privateNote.replace('Draft from notes', 'Embargo checklist'));
      const overlay = await lib.search('embargo');
      expect(overlay.matches.map((match) => match.slug)).toEqual(['launch-desk']);
    });

    it('is weak when two personas match equally, and none when nothing matches', async () => {
      const lib = await library();
      const shared = await lib.search('launch');
      expect(shared.matches.map((match) => match.slug).sort()).toEqual(['launch-desk', 'relay']);
      expect(shared.matches[0]?.slug).toBe('launch-desk');
      const tie = await lib.search('each');
      expect(tie.confidence).toBe('weak');

      const nothing = await lib.search('quarterly tax filing');
      expect(nothing).toMatchObject({ confidence: 'none', matches: [] });
      // "go" must not match "google".
      expect((await lib.search('go')).matches).toEqual([]);
    });
  });
});
