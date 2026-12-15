import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createPersonaFolder,
  parseSkillsLock,
  pinSkillInFolder,
  prepareSkillPin,
  readPersonaFolder,
  renderSkillsLock,
  unpinSkillInFolder,
  updatePersonaFolder,
  validatePersonaFolder,
} from '../src/index.js';
import { SKILL_MD, tempDir, text } from './helpers.js';

const sha = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

async function persona(): Promise<string> {
  const dir = join(await tempDir(), 'launch-desk');
  await createPersonaFolder(dir, {
    name: 'Launch Desk',
    mission: 'Ship each launch with a clear story.',
    soul: 'Agree the date, then the story, then the channels.',
    skills: ['launch-plan'],
  });
  return dir;
}

const pin = {
  slug: 'competitor-watch',
  revision: 3,
  manifest_sha256: 'a'.repeat(64),
  source: 'https://api.unisoul.ai',
  licence: 'MIT',
  attribution: 'unisoul-ai/unisoul-persona-skills @ abc123 competitor-watch/SKILL.md (MIT)',
  files: [
    { path: 'SKILL.md', content: SKILL_MD, sha256: sha(SKILL_MD) },
    { path: 'references/checklist.md', content: '- Pricing page\n- Changelog\n' },
    {
      path: 'assets/icon.png',
      content: PNG.toString('base64'),
      encoding: 'base64' as const,
      sha256: sha(PNG),
    },
  ],
};

describe('pinning skills', () => {
  it('vendors files, writes the lock and lists the skill in SOUL.md', async () => {
    const dir = await persona();
    const pinned = await pinSkillInFolder(dir, pin);
    expect(pinned.soul.revision).toBe(2);
    expect(pinned.soul.skills.map((skill) => skill.skill_slug)).toEqual([
      'launch-plan',
      'competitor-watch',
    ]);
    expect(await text(join(dir, 'skills', 'competitor-watch', 'SKILL.md'))).toBe(SKILL_MD);
    expect(await readFile(join(dir, 'skills', 'competitor-watch', 'assets', 'icon.png'))).toEqual(
      PNG,
    );
    const entry = pinned.skillsLock?.skills['competitor-watch'];
    expect(entry).toMatchObject({ revision: 3, licence: 'MIT', source: 'https://api.unisoul.ai' });
    expect(Object.keys(entry?.files ?? {})).toEqual([
      'SKILL.md',
      'assets/icon.png',
      'references/checklist.md',
    ]);

    const result = await validatePersonaFolder(dir);
    expect(result.ok).toBe(true);
    const unpinned = result.issues
      .filter((issue) => issue.code === 'skill_unpinned')
      .map((issue) => issue.message);
    expect(unpinned).toHaveLength(1);
    expect(unpinned[0]).toContain('launch-plan');
  });

  it('re-pinning the same skill keeps the revision and replaces the files', async () => {
    const dir = await persona();
    await pinSkillInFolder(dir, pin);
    const again = await pinSkillInFolder(dir, {
      ...pin,
      revision: 4,
      files: [{ path: 'SKILL.md', content: SKILL_MD }],
    });
    expect(again.soul.revision).toBe(2);
    expect(again.skillsLock?.skills['competitor-watch']?.revision).toBe(4);
    expect(again.skillFiles.map((file) => file.path)).toEqual(['SKILL.md']);
    expect((await validatePersonaFolder(dir)).ok).toBe(true);
  });

  it('refuses files that do not match their hash, escape the folder, or lack SKILL.md', async () => {
    const dir = await persona();
    await expect(
      pinSkillInFolder(dir, {
        ...pin,
        files: [{ path: 'SKILL.md', content: SKILL_MD, sha256: 'b'.repeat(64) }],
      }),
    ).rejects.toMatchObject({ code: 'skill_hash_mismatch' });
    await expect(
      pinSkillInFolder(dir, {
        ...pin,
        files: [
          { path: 'SKILL.md', content: SKILL_MD },
          { path: '../x.md', content: 'x' },
        ],
      }),
    ).rejects.toMatchObject({ code: 'unsafe_path' });
    await expect(
      pinSkillInFolder(dir, { ...pin, files: [{ path: 'README.md', content: 'hi' }] }),
    ).rejects.toMatchObject({ code: 'skill_rejected' });
    await expect(
      pinSkillInFolder(dir, { ...pin, files: [{ path: 'SKILL.md', content: '# No frontmatter' }] }),
    ).rejects.toMatchObject({ code: 'skill_rejected' });
    await expect(pinSkillInFolder(dir, { ...pin, slug: '../evil' })).rejects.toMatchObject({
      code: 'invalid_slug',
    });
    expect((await readPersonaFolder(dir)).skillsLock).toBeNull();
  });

  it('refuses a skill that fails the safety scan', async () => {
    const dir = await persona();
    const token = ['gh', 'p_', 'Q7x9Lm2Pz4Rt8Vb6Nc1Kd3Fh5Gj0Ws'].join('');
    await expect(
      pinSkillInFolder(dir, {
        ...pin,
        files: [
          { path: 'SKILL.md', content: `${SKILL_MD}\nUse token ${token} to call the API.\n` },
        ],
      }),
    ).rejects.toMatchObject({ code: 'skill_rejected' });
  });

  it('flags pinned files that were edited after pinning', async () => {
    const dir = await persona();
    await pinSkillInFolder(dir, pin);
    await writeFile(
      join(dir, 'skills', 'competitor-watch', 'SKILL.md'),
      `${SKILL_MD}\nEdited.\n`,
      'utf8',
    );
    const result = await validatePersonaFolder(dir);
    expect(result.ok).toBe(false);
    expect(result.issues.find((issue) => issue.severity === 'error')?.code).toBe(
      'pin_files_mismatch',
    );
  });

  it('flags a lock entry for a skill SOUL.md does not list, and stray skill folders', async () => {
    const dir = await persona();
    await pinSkillInFolder(dir, pin);
    const lock = parseSkillsLock(await text(join(dir, 'skills.lock.json')));
    lock.skills['ghost'] = {
      ...(lock.skills['competitor-watch'] as NonNullable<(typeof lock.skills)[string]>),
    };
    await writeFile(join(dir, 'skills.lock.json'), renderSkillsLock(lock), 'utf8');
    await writeFile(join(dir, 'skills', 'competitor-watch', 'extra.md'), 'x', 'utf8');
    const result = await validatePersonaFolder(dir);
    const codes = result.issues
      .filter((issue) => issue.severity === 'error')
      .map((issue) => issue.code);
    expect(codes).toContain('pin_not_listed');
    expect(codes).toContain('pin_files_mismatch');
  });

  it('drops pins when a skill is removed, and unpin keeps the reference', async () => {
    const dir = await persona();
    await pinSkillInFolder(dir, pin);
    const unpinned = await unpinSkillInFolder(dir, 'competitor-watch');
    expect(unpinned.skillsLock).toBeNull();
    expect(unpinned.skillFiles).toEqual([]);
    expect(unpinned.soul.skills.map((skill) => skill.skill_slug)).toContain('competitor-watch');

    await pinSkillInFolder(dir, pin);
    const removed = await updatePersonaFolder(dir, { skills: ['launch-plan'] });
    expect(removed.skillsLock).toBeNull();
    expect(removed.skillFiles).toEqual([]);
    expect((await validatePersonaFolder(dir)).ok).toBe(true);
  });
});

describe('skills.lock.json', () => {
  it('round-trips and rejects malformed locks', () => {
    const prepared = prepareSkillPin(pin);
    const lock = { lock_version: 1 as const, skills: { [prepared.slug]: prepared.entry } };
    expect(parseSkillsLock(renderSkillsLock(lock))).toEqual(lock);
    expect(() => parseSkillsLock('{')).toThrow('not valid JSON');
    expect(() => parseSkillsLock('{"lock_version":2,"skills":{}}')).toThrow('lock_version');
    expect(() =>
      parseSkillsLock(
        JSON.stringify({
          lock_version: 1,
          skills: { a: { ...prepared.entry, files: { 'SKILL.md': 'nope' } } },
        }),
      ),
    ).toThrow('SHA-256');
    expect(() =>
      parseSkillsLock(
        JSON.stringify({
          lock_version: 1,
          skills: { a: { ...prepared.entry, files: { '../x': 'a'.repeat(64) } } },
        }),
      ),
    ).toThrow('inside the skill folder');
  });
});
