import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import {
  canonicalSkillPath,
  parseSkillFrontmatter,
  scanSkillFiles,
  UserSkillError,
} from '@unisoul-ai/skills-core';
import { EngineError } from './errors.js';
import { assertValidSlug, resolveInside, SKILLS_DIR, SKILLS_LOCK_FILE } from './layout.js';

export const SKILLS_LOCK_VERSION = 1 as const;

/** One pinned skill in `skills.lock.json`. */
export interface SkillLockEntry {
  /** Directory revision the files came from. Null for a skill vendored by hand. */
  revision: number | null;
  /** Directory manifest hash (`X-Manifest-Sha256`) when the files came from the directory. */
  manifest_sha256: string | null;
  /** Hash over the vendored files (sorted `path\0sha256` pairs). Recomputed on validate. */
  content_sha256: string;
  /** Where the files came from, for example the directory base URL. */
  source: string | null;
  licence: string | null;
  attribution: string | null;
  /** Vendored file path (relative to `skills/<slug>/`) to its SHA-256. */
  files: Record<string, string>;
}

export interface SkillsLock {
  lock_version: typeof SKILLS_LOCK_VERSION;
  skills: Record<string, SkillLockEntry>;
}

export interface SkillPinFile {
  path: string;
  content: string;
  /** Defaults to `utf-8`. Directory bundles use `base64` for binary assets. */
  encoding?: 'utf-8' | 'base64';
  /** When present, the decoded bytes must hash to this value or the pin is refused. */
  sha256?: string;
}

export interface SkillPinInput {
  slug: string;
  revision?: number | null;
  manifest_sha256?: string | null;
  source?: string | null;
  licence?: string | null;
  attribution?: string | null;
  files: SkillPinFile[];
}

export interface VendoredSkillFile {
  slug: string;
  /** Path relative to `skills/<slug>/`, forward slashes. */
  path: string;
  bytes: Buffer;
}

export function emptySkillsLock(): SkillsLock {
  return { lock_version: SKILLS_LOCK_VERSION, skills: {} };
}

export function sha256Hex(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Order-independent hash over a skill's files. */
export function pinnedContentSha256(files: Record<string, string>): string {
  const lines = Object.entries(files)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([path, sha]) => `${path}\0${sha}`);
  return sha256Hex(lines.join('\0'));
}

function nullableString(value: unknown, field: string, slug: string): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new EngineError(
      'invalid_skills_lock',
      `skills.lock.json: ${slug}.${field} must be a string.`,
    );
  }
  return value;
}

/** Parse and shape-check `skills.lock.json`. Throws `invalid_skills_lock` on any problem. */
export function parseSkillsLock(text: string): SkillsLock {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new EngineError('invalid_skills_lock', 'skills.lock.json is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new EngineError('invalid_skills_lock', 'skills.lock.json must be a JSON object.');
  }
  const record = raw as Record<string, unknown>;
  if (record.lock_version !== SKILLS_LOCK_VERSION) {
    throw new EngineError(
      'invalid_skills_lock',
      `skills.lock.json lock_version must be ${SKILLS_LOCK_VERSION}.`,
    );
  }
  const skillsRaw = record.skills ?? {};
  if (!skillsRaw || typeof skillsRaw !== 'object' || Array.isArray(skillsRaw)) {
    throw new EngineError('invalid_skills_lock', 'skills.lock.json "skills" must be an object.');
  }
  const skills: Record<string, SkillLockEntry> = {};
  for (const [slug, value] of Object.entries(skillsRaw as Record<string, unknown>)) {
    assertValidSlug(slug, 'Pinned skill slug');
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new EngineError('invalid_skills_lock', `skills.lock.json: ${slug} must be an object.`);
    }
    const entry = value as Record<string, unknown>;
    const revision = entry.revision ?? null;
    if (
      revision !== null &&
      (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 1)
    ) {
      throw new EngineError(
        'invalid_skills_lock',
        `skills.lock.json: ${slug}.revision must be a positive integer or null.`,
      );
    }
    const filesRaw = entry.files;
    if (!filesRaw || typeof filesRaw !== 'object' || Array.isArray(filesRaw)) {
      throw new EngineError(
        'invalid_skills_lock',
        `skills.lock.json: ${slug}.files must be an object.`,
      );
    }
    const files: Record<string, string> = {};
    for (const [path, sha] of Object.entries(filesRaw as Record<string, unknown>)) {
      if (typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha)) {
        throw new EngineError(
          'invalid_skills_lock',
          `skills.lock.json: ${slug}.files["${path}"] must be a SHA-256 hex digest.`,
        );
      }
      files[canonicalPinPath(path)] = sha;
    }
    const contentSha = entry.content_sha256;
    if (typeof contentSha !== 'string' || !/^[0-9a-f]{64}$/.test(contentSha)) {
      throw new EngineError(
        'invalid_skills_lock',
        `skills.lock.json: ${slug}.content_sha256 must be a SHA-256 hex digest.`,
      );
    }
    skills[slug] = {
      revision: revision as number | null,
      manifest_sha256: nullableString(entry.manifest_sha256, 'manifest_sha256', slug),
      content_sha256: contentSha,
      source: nullableString(entry.source, 'source', slug),
      licence: nullableString(entry.licence, 'licence', slug),
      attribution: nullableString(entry.attribution, 'attribution', slug),
      files,
    };
  }
  return { lock_version: SKILLS_LOCK_VERSION, skills };
}

/** Stable JSON: slugs and file paths sorted so diffs stay small. */
export function renderSkillsLock(lock: SkillsLock): string {
  const skills: Record<string, SkillLockEntry> = {};
  for (const slug of Object.keys(lock.skills).sort()) {
    const entry = lock.skills[slug] as SkillLockEntry;
    const files: Record<string, string> = {};
    for (const path of Object.keys(entry.files).sort()) {
      files[path] = entry.files[path] as string;
    }
    skills[slug] = {
      revision: entry.revision,
      manifest_sha256: entry.manifest_sha256,
      content_sha256: entry.content_sha256,
      source: entry.source,
      licence: entry.licence,
      attribution: entry.attribution,
      files,
    };
  }
  return `${JSON.stringify({ lock_version: SKILLS_LOCK_VERSION, skills }, null, 2)}\n`;
}

function canonicalPinPath(path: string): string {
  try {
    return canonicalSkillPath(path);
  } catch (error) {
    if (error instanceof UserSkillError) {
      throw new EngineError(
        'unsafe_path',
        `Skill file path "${path}" must stay inside the skill folder.`,
      );
    }
    throw error;
  }
}

export interface PreparedSkillPin {
  slug: string;
  entry: SkillLockEntry;
  files: VendoredSkillFile[];
}

/**
 * Check a skill before it is written: safe paths, declared hashes, a SKILL.md with a
 * name and description, and the skills-core safety scan. Nothing is written here.
 */
export function prepareSkillPin(input: SkillPinInput): PreparedSkillPin {
  const slug = assertValidSlug(input.slug.trim(), 'Skill slug');
  if (!Array.isArray(input.files) || input.files.length === 0) {
    throw new EngineError('skill_rejected', `Skill ${slug} has no files.`);
  }
  const byPath = new Map<string, Buffer>();
  for (const file of input.files) {
    const path = canonicalPinPath(file.path);
    if (byPath.has(path)) {
      throw new EngineError('skill_rejected', `Skill ${slug} lists ${path} more than once.`);
    }
    const bytes =
      file.encoding === 'base64'
        ? Buffer.from(file.content, 'base64')
        : Buffer.from(file.content, 'utf8');
    if (file.sha256 && sha256Hex(bytes) !== file.sha256.toLowerCase()) {
      throw new EngineError(
        'skill_hash_mismatch',
        `Skill ${slug} file ${path} does not match its declared SHA-256.`,
        { path },
      );
    }
    byPath.set(path, bytes);
  }
  const skillMd = byPath.get('SKILL.md');
  if (!skillMd) {
    throw new EngineError('skill_rejected', `Skill ${slug} needs a SKILL.md at its root.`);
  }
  const frontmatter = parseSkillFrontmatter(skillMd.toString('utf8'));
  if (frontmatter.error || !frontmatter.name || !frontmatter.description) {
    throw new EngineError(
      'skill_rejected',
      `Skill ${slug} SKILL.md needs a name and a description in its frontmatter.`,
    );
  }
  const ordered = [...byPath.entries()].sort(([left], [right]) => left.localeCompare(right));
  const scan = scanSkillFiles(ordered.map(([path, bytes]) => ({ path, bytes })));
  if (!scan.ok) {
    throw new EngineError('skill_rejected', `Skill ${slug} failed the safety scan.`, {
      reason: scan.rejectReason,
    });
  }
  const hashes: Record<string, string> = {};
  for (const [path, bytes] of ordered) {
    hashes[path] = sha256Hex(bytes);
  }
  return {
    slug,
    entry: {
      revision: input.revision ?? null,
      manifest_sha256: input.manifest_sha256 ?? null,
      content_sha256: pinnedContentSha256(hashes),
      source: input.source ?? null,
      licence: input.licence ?? null,
      attribution: input.attribution ?? null,
      files: hashes,
    },
    files: ordered.map(([path, bytes]) => ({ slug, path, bytes })),
  };
}

export async function readSkillsLock(dir: string): Promise<SkillsLock | null> {
  let text: string;
  try {
    text = await readFile(join(dir, SKILLS_LOCK_FILE), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
  return parseSkillsLock(text);
}

async function walkFiles(root: string, dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(root, path)));
    } else if (entry.isFile()) {
      files.push(relative(root, path).split('\\').join('/'));
    }
  }
  return files.sort();
}

/** Every file under `skills/<slug>/`, grouped by slug. A missing `skills/` folder is empty. */
export async function readVendoredSkills(dir: string): Promise<VendoredSkillFile[]> {
  const skillsRoot = join(dir, SKILLS_DIR);
  let slugs: string[];
  try {
    slugs = (await readdir(skillsRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files: VendoredSkillFile[] = [];
  for (const slug of slugs) {
    const skillDir = join(skillsRoot, slug);
    for (const path of await walkFiles(skillDir, skillDir)) {
      files.push({ slug, path, bytes: await readFile(join(skillDir, path)) });
    }
  }
  return files;
}

/** Replace `skills/<slug>/` with exactly these files. */
export async function writeVendoredSkill(
  dir: string,
  slug: string,
  files: readonly VendoredSkillFile[],
): Promise<void> {
  const skillDir = resolveInside(dir, join(SKILLS_DIR, assertValidSlug(slug, 'Skill slug')));
  await rm(skillDir, { recursive: true, force: true });
  for (const file of files) {
    const target = resolveInside(skillDir, canonicalPinPath(file.path));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.bytes);
  }
}

export async function removeVendoredSkill(dir: string, slug: string): Promise<void> {
  const skillDir = resolveInside(dir, join(SKILLS_DIR, assertValidSlug(slug, 'Skill slug')));
  await rm(skillDir, { recursive: true, force: true });
}

export async function writeSkillsLock(dir: string, lock: SkillsLock): Promise<void> {
  if (Object.keys(lock.skills).length === 0) {
    await rm(join(dir, SKILLS_LOCK_FILE), { force: true });
    return;
  }
  await writeFile(join(dir, SKILLS_LOCK_FILE), renderSkillsLock(lock), 'utf8');
}
