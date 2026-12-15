import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePersonaSoulMarkdown } from '@unisoul-ai/persona-spec';
import {
  createPersonaFolder,
  hashLocalPersona,
  personaFolderContents,
  readPersonaFolder,
  updatePersonaFolder,
  validatePersonaFolder,
  writePersonaFolder,
} from '../src/index.js';
import { ANDI_FIXTURE, tempDir, text } from './helpers.js';

const errorsOf = (issues: Array<{ severity: string; code: string }>) =>
  issues.filter((issue) => issue.severity === 'error').map((issue) => issue.code);

describe('Andi fixture on local files', () => {
  it('validates with no errors and reports the checklist gap as a warning', async () => {
    const result = await validatePersonaFolder(ANDI_FIXTURE);
    expect(errorsOf(result.issues)).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.complete).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain('missing_skills');
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(result.persona?.knowledgeFiles).toHaveLength(4);
    expect(result.persona?.soulFile).toBe('SOUL.md');
  });

  it('round-trips byte for byte through read and write', async () => {
    const original = await readPersonaFolder(ANDI_FIXTURE);
    const dir = join(await tempDir(), 'andi-seo-aeo-cmo');
    await writePersonaFolder(dir, personaFolderContents(original));
    const copy = await readPersonaFolder(dir);

    expect(copy.soulMarkdown).toBe(original.soulMarkdown);
    expect(copy.soul).toEqual(original.soul);
    expect(copy.knowledgeIndexMarkdown).toBe(original.knowledgeIndexMarkdown);
    expect(copy.knowledgeFiles).toEqual(original.knowledgeFiles);
    expect(hashLocalPersona(copy)).toBe(hashLocalPersona(original));
    for (const file of original.knowledgeFiles) {
      expect(await text(join(dir, file.path))).toBe(await text(join(ANDI_FIXTURE, file.path)));
    }
    const result = await validatePersonaFolder(dir);
    expect(result.ok).toBe(true);
    expect(result.issues.map((issue) => issue.code)).not.toContain('folder_name_differs');
  });

  it('keeps meaning when the engine re-renders SOUL.md', async () => {
    const original = await readPersonaFolder(ANDI_FIXTURE);
    const dir = join(await tempDir(), 'andi-seo-aeo-cmo');
    await writePersonaFolder(dir, personaFolderContents(original));

    const first = await updatePersonaFolder(dir, {});
    expect(first.soul.revision).toBe(1);
    expect(first.soul.mission).toEqual(original.soul.mission);
    expect(first.soul.soul).toEqual(original.soul.soul);
    expect(first.soul.skills).toEqual(original.soul.skills);
    expect(first.soul.apps).toEqual(original.soul.apps);
    expect(first.soul.knowledge).toEqual({ index: 'KNOWLEDGE.md', entries: 4 });
    expect(first.soul.sha256).toBe(hashLocalPersona(first));
    expect(first.soulMarkdown).toContain('## Knowledge');

    const second = await updatePersonaFolder(dir, {});
    expect(second.soul.revision).toBe(2);
    expect(second.soulMarkdown.replace('revision: 2', 'revision: 1')).toBe(first.soulMarkdown);
    expect((await validatePersonaFolder(dir)).ok).toBe(true);
  });

  it('refuses to write over a folder that already has files', async () => {
    const original = await readPersonaFolder(ANDI_FIXTURE);
    const dir = await tempDir();
    await writeFile(join(dir, 'notes.md'), 'mine', 'utf8');
    await expect(writePersonaFolder(dir, personaFolderContents(original))).rejects.toMatchObject({
      code: 'folder_not_empty',
    });
    await writePersonaFolder(dir, personaFolderContents(original), { overwrite: true });
    expect(await text(join(dir, 'notes.md'))).toBe('mine');
    expect((await readPersonaFolder(dir)).soul.slug).toBe('andi-seo-aeo-cmo');
  });

  it('refuses knowledge paths outside knowledge/', async () => {
    const dir = await tempDir();
    await expect(
      writePersonaFolder(dir, {
        soulMarkdown: '---\nname: A\nslug: a\n---\n# A\n',
        knowledgeFiles: [{ path: 'knowledge/../../escape.md', markdown: 'x' }],
      }),
    ).rejects.toMatchObject({ code: 'unsafe_path' });
  });
});

describe('create and update', () => {
  const input = {
    name: 'Launch Desk',
    description: 'Plans and runs small product launches.',
    mission: {
      goal: 'Ship each launch with a clear story and a measured result.',
      audience: 'A solo founder',
    },
    soul: {
      summary: 'A calm launch lead.',
      instructions: 'Agree the date first, then the story, then the channels.',
      guardrails: ['Never announce a date the founder has not confirmed.'],
    },
    skills: [
      'launch-plan',
      { slug: 'changelog-writer', reason: 'Turns merged work into release notes.' },
    ],
    apps: [
      { slug: 'notion', relation: 'works_with' as const, note: 'Launch checklist lives here.' },
    ],
  };

  it('creates a complete persona at revision 1', async () => {
    const dir = join(await tempDir(), 'launch-desk');
    const persona = await createPersonaFolder(dir, input);
    expect(persona.soul.slug).toBe('launch-desk');
    expect(persona.soul.revision).toBe(1);
    expect(persona.soul.status).toBe('private');
    expect(persona.soul.spec_version).toBe('0.1');
    expect(persona.soul.sha256).toBe(hashLocalPersona(persona));
    expect(persona.soul.skills.map((skill) => skill.skill_slug)).toEqual([
      'launch-plan',
      'changelog-writer',
    ]);
    expect(persona.soul.skills[1]?.reason).toBe('Turns merged work into release notes.');
    expect(persona.soul.apps).toEqual([
      {
        app_slug: 'notion',
        relation: 'works_with',
        connectable: false,
        note: 'Launch checklist lives here.',
      },
    ]);
    expect(persona.soul.knowledge).toBeUndefined();
    expect(persona.soulMarkdown).not.toContain('## Knowledge');

    const result = await validatePersonaFolder(dir);
    expect(result.ok).toBe(true);
    expect(result.complete).toBe(true);
    expect(result.issues.filter((issue) => issue.severity !== 'info')).toEqual([]);
    expect(parsePersonaSoulMarkdown(await text(join(dir, 'SOUL.md'))).soul).toEqual(
      persona.soul.soul,
    );
  });

  it('rejects bad input before writing anything', async () => {
    const root = await tempDir();
    await expect(
      createPersonaFolder(join(root, 'a'), { ...input, slug: 'Bad Slug' }),
    ).rejects.toMatchObject({
      code: 'invalid_slug',
    });
    await expect(
      createPersonaFolder(join(root, 'b'), { ...input, mission: '  ' }),
    ).rejects.toMatchObject({
      code: 'missing_mission',
    });
    await expect(
      createPersonaFolder(join(root, 'c'), { ...input, skills: ['one', 'one'] }),
    ).rejects.toMatchObject({ code: 'duplicate_skill' });
    await expect(
      createPersonaFolder(join(root, 'd'), { ...input, soul: '[object Object]' }),
    ).rejects.toMatchObject({ code: 'invalid_soul' });
    await expect(
      createPersonaFolder(join(root, 'e'), { ...input, name: ' ' }),
    ).rejects.toMatchObject({
      code: 'missing_name',
    });
  });

  it('updates fields, bumps the revision and restamps the hash', async () => {
    const dir = join(await tempDir(), 'launch-desk');
    const created = await createPersonaFolder(dir, input);
    const updated = await updatePersonaFolder(dir, {
      mission: 'Ship launches that move signups.',
      skills: ['launch-plan'],
      apps: [],
    });
    expect(updated.soul.revision).toBe(2);
    expect(updated.soul.mission).toEqual({ goal: 'Ship launches that move signups.' });
    expect(updated.soul.skills.map((skill) => skill.skill_slug)).toEqual(['launch-plan']);
    expect(updated.soul.apps).toEqual([]);
    expect(updated.soul.name).toBe(created.soul.name);
    expect(updated.soul.sha256).not.toBe(created.soul.sha256);
    expect(updated.soul.sha256).toBe(hashLocalPersona(updated));
  });

  it('renames soul.md to SOUL.md on the first engine write', async () => {
    const dir = join(await tempDir(), 'launch-desk');
    await createPersonaFolder(dir, input);
    const markdown = await text(join(dir, 'SOUL.md'));
    await rm(join(dir, 'SOUL.md'));
    await writeFile(join(dir, 'soul.md'), markdown, 'utf8');
    const read = await readPersonaFolder(dir);
    expect(['soul.md', 'SOUL.md']).toContain(read.soulFile);
    const updated = await updatePersonaFolder(dir, { name: 'Launch Desk Two' });
    expect(updated.soulFile).toBe('SOUL.md');
    expect(updated.soul.name).toBe('Launch Desk Two');
  });
});

describe('validation errors', () => {
  it('reports a folder with no SOUL.md', async () => {
    const result = await validatePersonaFolder(await tempDir());
    expect(result.ok).toBe(false);
    expect(errorsOf(result.issues)).toEqual(['soul_missing']);
  });

  it('reports a SOUL.md with no slug', async () => {
    const dir = await tempDir();
    await writeFile(join(dir, 'SOUL.md'), '---\nname: Nameless\n---\n\n# Nameless\n', 'utf8');
    const result = await validatePersonaFolder(dir);
    expect(errorsOf(result.issues)).toEqual(['invalid_soul_md']);
    expect(result.issues[0]?.path).toBe('SOUL.md');
  });

  it('reports knowledge that does not match its index', async () => {
    const original = await readPersonaFolder(ANDI_FIXTURE);
    const dir = join(await tempDir(), 'andi-seo-aeo-cmo');
    await writePersonaFolder(dir, personaFolderContents(original));
    await rm(join(dir, 'knowledge', 'measurement'), { recursive: true });
    const result = await validatePersonaFolder(dir);
    expect(result.ok).toBe(false);
    expect(errorsOf(result.issues).length).toBeGreaterThan(0);
  });

  it('warns about entries with no index, and an index SOUL.md does not reference', async () => {
    const original = await readPersonaFolder(ANDI_FIXTURE);
    const dir = join(await tempDir(), 'andi-seo-aeo-cmo');
    await writePersonaFolder(dir, personaFolderContents(original));
    await rm(join(dir, 'KNOWLEDGE.md'));
    const noIndex = await validatePersonaFolder(dir);
    expect(noIndex.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(['knowledge_unindexed', 'knowledge_link_dangling']),
    );

    const plain = join(await tempDir(), 'plain');
    await createPersonaFolder(plain, {
      name: 'Plain',
      mission: 'Do one thing well.',
      soul: 'Be brief.',
    });
    await mkdir(join(plain, 'knowledge'), { recursive: true });
    await writeFile(
      join(plain, 'KNOWLEDGE.md'),
      await readFile(join(ANDI_FIXTURE, 'KNOWLEDGE.md'), 'utf8'),
      'utf8',
    );
    const unlinked = await validatePersonaFolder(plain);
    expect(unlinked.issues.map((issue) => issue.code)).toContain('knowledge_unlinked');
  });
});
