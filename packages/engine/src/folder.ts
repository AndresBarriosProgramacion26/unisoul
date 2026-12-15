import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import {
  evaluatePersonaChecklist,
  hashKnowledgeEntry,
  hashPersonaVersion,
  normalizeMission,
  normalizeSoul,
  parseKnowledgeEntry,
  parseKnowledgeIndex,
  parsePersonaSoulMarkdown,
  PERSONA_APP_RELATIONS,
  PERSONA_SPEC_VERSION,
  PersonaError,
  renderPersonaSoulMarkdown,
  validateKnowledgeBundle,
  validateSoulKnowledgeLink,
  type KnowledgeBundleFile,
  type ParsedPersonaSoul,
  type ParsedPersonaSoulApp,
  type ParsedPersonaSoulSkill,
  type PersonaAppRelation,
  type PersonaKnowledgePin,
  type PersonaMission,
  type PersonaSoul,
} from '@unisoul-ai/persona-spec';
import { EngineError } from './errors.js';
import {
  assertValidSlug,
  isValidSlug,
  KNOWLEDGE_DIR,
  KNOWLEDGE_INDEX_FILE,
  resolveInside,
  SKILLS_DIR,
  SKILLS_LOCK_FILE,
  slugify,
  SOUL_FILE,
  SOUL_FILE_ALIASES,
} from './layout.js';
import {
  emptySkillsLock,
  pinnedContentSha256,
  prepareSkillPin,
  readSkillsLock,
  readVendoredSkills,
  removeVendoredSkill,
  sha256Hex,
  writeSkillsLock,
  writeVendoredSkill,
  type SkillPinInput,
  type SkillsLock,
  type VendoredSkillFile,
} from './skills.js';

/** A persona as it sits on disk. Text is kept verbatim so hand edits survive a read and write. */
export interface LocalPersona {
  /** Absolute path of the persona folder. */
  dir: string;
  /** `SOUL.md`, or `soul.md` when that is the name on disk. */
  soulFile: string;
  soulMarkdown: string;
  soul: ParsedPersonaSoul;
  /** `KNOWLEDGE.md` text, or null when the persona has no index. */
  knowledgeIndexMarkdown: string | null;
  /** Entry files under `knowledge/`, paths relative to the persona folder. */
  knowledgeFiles: KnowledgeBundleFile[];
  /** `skills.lock.json`, or null when no skill is pinned. */
  skillsLock: SkillsLock | null;
  /** Files under `skills/<slug>/`. */
  skillFiles: VendoredSkillFile[];
}

export interface PersonaFolderContents {
  soulMarkdown: string;
  knowledgeIndexMarkdown?: string | null;
  knowledgeFiles?: readonly KnowledgeBundleFile[];
  skillsLock?: SkillsLock | null;
  skillFiles?: readonly VendoredSkillFile[];
}

export type PersonaSkillRef =
  string | { slug: string; reason?: string | null; name?: string | null };

export interface PersonaAppRef {
  slug: string;
  relation: PersonaAppRelation;
  note?: string | null;
  /** True when the person's host can connect this app directly. Defaults to false. */
  connectable?: boolean;
}

export interface CreateLocalPersonaInput {
  name: string;
  /** Defaults to a slug made from `name`. */
  slug?: string;
  description?: string | null;
  mission: string | PersonaMission;
  soul?: string | PersonaSoul | null;
  skills?: PersonaSkillRef[];
  apps?: PersonaAppRef[];
}

export interface UpdateLocalPersonaInput {
  name?: string;
  description?: string | null;
  mission?: string | PersonaMission;
  soul?: string | PersonaSoul | null;
  /** Replaces the skill list. Pins for removed skills are dropped. */
  skills?: PersonaSkillRef[];
  /** Replaces the app list. */
  apps?: PersonaAppRef[];
}

export type EngineIssueSeverity = 'error' | 'warning' | 'info';

export interface EngineIssue {
  severity: EngineIssueSeverity;
  code: string;
  message: string;
  /** Path relative to the persona folder, when the issue is about one file. */
  path?: string;
}

export interface PersonaFolderValidation {
  /** False when any issue is an error. Warnings do not fail validation. */
  ok: boolean;
  /** True when the Persona Spec checklist (mission, at least one skill, soul) passes. */
  complete: boolean;
  issues: EngineIssue[];
  /** Hash of the persona content on disk. Null when the folder could not be read. */
  sha256: string | null;
  persona: LocalPersona | null;
}

async function readOptional(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EISDIR') {
      return null;
    }
    throw error;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

const IGNORED_KNOWLEDGE_DIRS = new Set(['.obsidian', '.history', '_attachments']);

async function walkKnowledge(root: string, dir: string): Promise<string[]> {
  let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_KNOWLEDGE_DIRS.has(entry.name)) {
        files.push(...(await walkKnowledge(root, path)));
      }
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(relative(root, path).split('\\').join('/'));
    }
  }
  return files.sort();
}

function wrapSoulError(error: unknown, path: string): never {
  if (error instanceof PersonaError) {
    throw new EngineError(error.code, `${path}: ${error.message}`, { path });
  }
  throw error;
}

/** Read a persona folder. Throws `EngineError` when SOUL.md is missing or does not parse. */
export async function readPersonaFolder(dir: string): Promise<LocalPersona> {
  let soulFile: string | null = null;
  let soulMarkdown: string | null = null;
  for (const name of SOUL_FILE_ALIASES) {
    const text = await readOptional(join(dir, name));
    if (text !== null) {
      soulFile = name;
      soulMarkdown = text;
      break;
    }
  }
  if (soulFile === null || soulMarkdown === null) {
    throw new EngineError('soul_missing', `No ${SOUL_FILE} found in ${dir}.`);
  }
  let soul: ParsedPersonaSoul;
  try {
    soul = parsePersonaSoulMarkdown(soulMarkdown);
  } catch (error) {
    wrapSoulError(error, soulFile);
  }
  const knowledgeIndexMarkdown = await readOptional(join(dir, KNOWLEDGE_INDEX_FILE));
  const knowledgeFiles: KnowledgeBundleFile[] = [];
  for (const path of await walkKnowledge(dir, join(dir, KNOWLEDGE_DIR))) {
    knowledgeFiles.push({ path, markdown: await readFile(join(dir, path), 'utf8') });
  }
  return {
    dir,
    soulFile,
    soulMarkdown,
    soul,
    knowledgeIndexMarkdown,
    knowledgeFiles,
    skillsLock: await readSkillsLock(dir),
    skillFiles: await readVendoredSkills(dir),
  };
}

async function isEmptyDir(dir: string): Promise<boolean> {
  try {
    const entries = await readdir(dir);
    return entries.length === 0;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return true;
    }
    throw error;
  }
}

/**
 * Write persona files into `dir`. Without `overwrite`, the folder must be missing or empty.
 * With `overwrite`, only the persona's own files are replaced (SOUL.md, KNOWLEDGE.md,
 * knowledge/, skills/, skills.lock.json); anything else in the folder, such as `.obsidian/`,
 * is left alone.
 */
export async function writePersonaFolder(
  dir: string,
  contents: PersonaFolderContents,
  options: { overwrite?: boolean } = {},
): Promise<void> {
  if (!options.overwrite && !(await isEmptyDir(dir))) {
    throw new EngineError(
      'folder_not_empty',
      `${dir} already has files. Pass overwrite to replace the persona.`,
    );
  }
  const knowledgeFiles = contents.knowledgeFiles ?? [];
  for (const file of knowledgeFiles) {
    if (!file.path.startsWith(`${KNOWLEDGE_DIR}/`)) {
      throw new EngineError(
        'unsafe_path',
        `Knowledge file "${file.path}" must live under knowledge/.`,
      );
    }
    resolveInside(dir, file.path);
  }
  await mkdir(dir, { recursive: true });
  if (options.overwrite) {
    for (const name of [...SOUL_FILE_ALIASES, KNOWLEDGE_INDEX_FILE, SKILLS_LOCK_FILE]) {
      await rm(join(dir, name), { force: true });
    }
    await rm(join(dir, KNOWLEDGE_DIR), { recursive: true, force: true });
    await rm(join(dir, SKILLS_DIR), { recursive: true, force: true });
  }
  await writeFile(join(dir, SOUL_FILE), contents.soulMarkdown, 'utf8');
  if (contents.knowledgeIndexMarkdown) {
    await writeFile(join(dir, KNOWLEDGE_INDEX_FILE), contents.knowledgeIndexMarkdown, 'utf8');
  }
  for (const file of knowledgeFiles) {
    const target = resolveInside(dir, file.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.markdown, 'utf8');
  }
  const bySlug = new Map<string, VendoredSkillFile[]>();
  for (const file of contents.skillFiles ?? []) {
    bySlug.set(file.slug, [...(bySlug.get(file.slug) ?? []), file]);
  }
  for (const [slug, files] of bySlug) {
    await writeVendoredSkill(dir, slug, files);
  }
  if (contents.skillsLock) {
    await writeSkillsLock(dir, contents.skillsLock);
  }
}

/** Contents of a persona read from disk, ready for `writePersonaFolder` (a verbatim copy). */
export function personaFolderContents(persona: LocalPersona): PersonaFolderContents {
  return {
    soulMarkdown: persona.soulMarkdown,
    knowledgeIndexMarkdown: persona.knowledgeIndexMarkdown,
    knowledgeFiles: persona.knowledgeFiles,
    skillsLock: persona.skillsLock,
    skillFiles: persona.skillFiles,
  };
}

function toSkills(refs: readonly PersonaSkillRef[]): ParsedPersonaSoulSkill[] {
  const seen = new Set<string>();
  return refs.map((ref) => {
    const slug = assertValidSlug((typeof ref === 'string' ? ref : ref.slug).trim(), 'Skill slug');
    if (seen.has(slug)) {
      throw new EngineError('duplicate_skill', `Skill ${slug} is listed more than once.`);
    }
    seen.add(slug);
    return {
      skill_slug: slug,
      name: typeof ref === 'string' ? null : ref.name?.trim() || null,
      description: null,
      reason: typeof ref === 'string' ? null : ref.reason?.trim() || null,
    };
  });
}

function toApps(refs: readonly PersonaAppRef[]): ParsedPersonaSoulApp[] {
  const seen = new Set<string>();
  return refs.map((ref) => {
    const slug = assertValidSlug(ref.slug.trim(), 'App slug');
    if (seen.has(slug)) {
      throw new EngineError('duplicate_app', `App ${slug} is listed more than once.`);
    }
    if (!(PERSONA_APP_RELATIONS as readonly string[]).includes(ref.relation)) {
      throw new EngineError(
        'invalid_app_relation',
        `App ${slug} relation must be requires or works_with.`,
      );
    }
    seen.add(slug);
    return {
      app_slug: slug,
      relation: ref.relation,
      connectable: ref.connectable ?? false,
      note: ref.note?.trim() || null,
    };
  });
}

function soulInput(value: string | PersonaSoul | null | undefined): PersonaSoul | null {
  try {
    return normalizeSoul(value);
  } catch (error) {
    wrapSoulError(error, 'soul');
  }
}

/** Public, indexed knowledge entries as `{ id, entry_sha256 }`, for the persona hash. */
function knowledgePins(persona: Pick<LocalPersona, 'knowledgeIndexMarkdown' | 'knowledgeFiles'>) {
  if (!persona.knowledgeIndexMarkdown) {
    return [];
  }
  const index = parseKnowledgeIndex(persona.knowledgeIndexMarkdown);
  const byPath = new Map(persona.knowledgeFiles.map((file) => [file.path, file.markdown]));
  const pins: Array<{ id: string; entry_sha256: string }> = [];
  for (const item of index.items) {
    const markdown = byPath.get(item.path);
    if (markdown === undefined) {
      continue;
    }
    const entry = parseKnowledgeEntry(markdown);
    if (entry.visibility === 'public') {
      pins.push({ id: entry.id, entry_sha256: hashKnowledgeEntry(entry) });
    }
  }
  return pins;
}

/**
 * Deterministic hash of a local persona: mission, soul, skills (with their pinned
 * revision and file hash), apps, and public indexed knowledge. Uses Persona Spec
 * `hashPersonaVersion`. Hosted versions hash database ids, so a local hash is only
 * comparable with other local hashes.
 */
export function hashLocalPersona(
  persona: Pick<LocalPersona, 'soul' | 'skillsLock' | 'knowledgeIndexMarkdown' | 'knowledgeFiles'>,
): string {
  const lock = persona.skillsLock?.skills ?? {};
  return hashPersonaVersion({
    mission: persona.soul.mission,
    soul: persona.soul.soul,
    skills: persona.soul.skills.map((skill, index) => {
      const pin = lock[skill.skill_slug];
      return {
        skill_id: skill.skill_slug,
        skill_version_id: pin
          ? `${skill.skill_slug}@${pin.revision ?? 'local'}:${pin.content_sha256}`
          : `${skill.skill_slug}@unpinned`,
        skill_slug: skill.skill_slug,
        sort_order: index,
        reason: skill.reason,
      };
    }),
    apps: persona.soul.apps.map((app) => ({
      app_slug: app.app_slug,
      relation: app.relation,
      connection_mode: 'reference',
      desired_connection_mode: 'reference',
      switch_to_managed_when_ready: false,
      note: app.note,
    })),
    knowledge: knowledgePins(persona),
  });
}

function knowledgePinFor(
  persona: Pick<LocalPersona, 'soul' | 'knowledgeIndexMarkdown'>,
): PersonaKnowledgePin | undefined {
  if (!persona.knowledgeIndexMarkdown) {
    return undefined;
  }
  const entries = parseKnowledgeIndex(persona.knowledgeIndexMarkdown).items.length;
  return { ...(persona.soul.knowledge ?? {}), index: KNOWLEDGE_INDEX_FILE, entries };
}

/** Render SOUL.md for a persona with explicit Summary / Instructions headings. */
export function renderLocalSoul(
  soul: ParsedPersonaSoul,
  options: { sha256?: string | null; knowledge?: PersonaKnowledgePin } = {},
): string {
  return renderPersonaSoulMarkdown(
    {
      spec_version: soul.spec_version ?? PERSONA_SPEC_VERSION,
      slug: soul.slug,
      name: soul.name,
      description: soul.description,
      status: soul.status ?? 'private',
      revision: soul.revision,
      sha256: options.sha256 ?? null,
      published_at: soul.published_at,
      mission: soul.mission,
      soul: soul.soul,
      skills: soul.skills,
      apps: soul.apps,
      ...(options.knowledge ? { knowledge: options.knowledge } : {}),
    },
    { explicitSoulSubheadings: true },
  );
}

/** Re-render SOUL.md for `persona`, stamping its current hash, and write it. */
async function writeSoul(persona: LocalPersona): Promise<LocalPersona> {
  const sha256 = hashLocalPersona(persona);
  const markdown = renderLocalSoul(persona.soul, { sha256, knowledge: knowledgePinFor(persona) });
  await writeFile(join(persona.dir, SOUL_FILE), markdown, 'utf8');
  if (persona.soulFile !== SOUL_FILE) {
    await rm(join(persona.dir, persona.soulFile), { force: true });
  }
  return readPersonaFolder(persona.dir);
}

/** Create a new persona folder at revision 1. The folder must be missing or empty. */
export async function createPersonaFolder(
  dir: string,
  input: CreateLocalPersonaInput,
): Promise<LocalPersona> {
  const name = input.name?.trim() ?? '';
  if (!name) {
    throw new EngineError('missing_name', 'A persona needs a name.');
  }
  const slug = assertValidSlug((input.slug?.trim() || slugify(name)) ?? '', 'Persona slug');
  const soul: ParsedPersonaSoul = {
    spec_version: PERSONA_SPEC_VERSION,
    slug,
    name,
    description: input.description?.trim() || null,
    status: 'private',
    revision: 1,
    sha256: null,
    published_at: null,
    mission: normalizeMission(input.mission),
    soul: soulInput(input.soul),
    skills: toSkills(input.skills ?? []),
    apps: toApps(input.apps ?? []),
  };
  if (!soul.mission.goal) {
    throw new EngineError('missing_mission', 'A persona needs a mission goal.');
  }
  const draft: LocalPersona = {
    dir,
    soulFile: SOUL_FILE,
    soulMarkdown: '',
    soul,
    knowledgeIndexMarkdown: null,
    knowledgeFiles: [],
    skillsLock: null,
    skillFiles: [],
  };
  const sha256 = hashLocalPersona(draft);
  await writePersonaFolder(dir, { soulMarkdown: renderLocalSoul(soul, { sha256 }) });
  return readPersonaFolder(dir);
}

/**
 * Apply changes to a persona folder. The revision goes up by one and the hash is
 * restamped. SOUL.md is re-rendered, so hand formatting in SOUL.md is normalised.
 * Pins for skills that are no longer listed are removed.
 */
export async function updatePersonaFolder(
  dir: string,
  patch: UpdateLocalPersonaInput,
): Promise<LocalPersona> {
  const current = await readPersonaFolder(dir);
  const next: ParsedPersonaSoul = { ...current.soul };
  if (patch.name !== undefined) {
    if (!patch.name.trim()) {
      throw new EngineError('missing_name', 'A persona needs a name.');
    }
    next.name = patch.name.trim();
  }
  if (patch.description !== undefined) {
    next.description = patch.description?.trim() || null;
  }
  if (patch.mission !== undefined) {
    next.mission = normalizeMission(patch.mission);
    if (!next.mission.goal) {
      throw new EngineError('missing_mission', 'A persona needs a mission goal.');
    }
  }
  if (patch.soul !== undefined) {
    next.soul = soulInput(patch.soul);
  }
  if (patch.skills !== undefined) {
    next.skills = toSkills(patch.skills);
  }
  if (patch.apps !== undefined) {
    next.apps = toApps(patch.apps);
  }
  next.revision = (current.soul.revision ?? 0) + 1;
  const kept = new Set(next.skills.map((skill) => skill.skill_slug));
  let lock = current.skillsLock;
  if (lock) {
    const skills = Object.fromEntries(
      Object.entries(lock.skills).filter(([slug]) => kept.has(slug)),
    );
    for (const slug of Object.keys(lock.skills)) {
      if (!kept.has(slug)) {
        await removeVendoredSkill(dir, slug);
      }
    }
    lock = { ...lock, skills };
    await writeSkillsLock(dir, lock);
  }
  return writeSoul({ ...current, soul: next, skillsLock: lock });
}

/**
 * Vendor a skill's files into `skills/<slug>/` and record the pin in `skills.lock.json`.
 * The skill is added to SOUL.md if it is not listed yet (which bumps the revision).
 */
export async function pinSkillInFolder(dir: string, input: SkillPinInput): Promise<LocalPersona> {
  const prepared = prepareSkillPin(input);
  const current = await readPersonaFolder(dir);
  await writeVendoredSkill(dir, prepared.slug, prepared.files);
  const lock = current.skillsLock ?? emptySkillsLock();
  lock.skills[prepared.slug] = prepared.entry;
  await writeSkillsLock(dir, lock);
  const listed = current.soul.skills.some((skill) => skill.skill_slug === prepared.slug);
  const soul: ParsedPersonaSoul = listed
    ? current.soul
    : {
        ...current.soul,
        revision: (current.soul.revision ?? 0) + 1,
        skills: [
          ...current.soul.skills,
          { skill_slug: prepared.slug, name: null, description: null, reason: null },
        ],
      };
  return writeSoul({ ...current, soul, skillsLock: lock });
}

/** Remove a pin and its vendored files. The skill stays listed in SOUL.md as a reference. */
export async function unpinSkillInFolder(dir: string, slug: string): Promise<LocalPersona> {
  const current = await readPersonaFolder(dir);
  await removeVendoredSkill(dir, slug);
  if (current.skillsLock?.skills[slug]) {
    const skills = { ...current.skillsLock.skills };
    delete skills[slug];
    await writeSkillsLock(dir, { ...current.skillsLock, skills });
  }
  return readPersonaFolder(dir);
}

function checkSkills(persona: LocalPersona, issues: EngineIssue[]): void {
  const listed = new Set<string>();
  for (const skill of persona.soul.skills) {
    if (!isValidSlug(skill.skill_slug)) {
      issues.push({
        severity: 'error',
        code: 'invalid_skill_slug',
        message: `Skill slug "${skill.skill_slug}" is not a valid slug.`,
        path: persona.soulFile,
      });
    }
    if (listed.has(skill.skill_slug)) {
      issues.push({
        severity: 'error',
        code: 'duplicate_skill',
        message: `Skill ${skill.skill_slug} is listed more than once.`,
        path: persona.soulFile,
      });
    }
    listed.add(skill.skill_slug);
  }
  const lock = persona.skillsLock?.skills ?? {};
  const vendored = new Map<string, VendoredSkillFile[]>();
  for (const file of persona.skillFiles) {
    vendored.set(file.slug, [...(vendored.get(file.slug) ?? []), file]);
  }
  for (const skill of persona.soul.skills) {
    if (!lock[skill.skill_slug]) {
      issues.push({
        severity: 'info',
        code: 'skill_unpinned',
        message: `Skill ${skill.skill_slug} is a reference only; no files are pinned in skills/.`,
      });
    }
  }
  for (const [slug, entry] of Object.entries(lock)) {
    const path = `${SKILLS_DIR}/${slug}`;
    if (!listed.has(slug)) {
      issues.push({
        severity: 'error',
        code: 'pin_not_listed',
        message: `skills.lock.json pins ${slug}, but ${persona.soulFile} does not list it.`,
        path: SKILLS_LOCK_FILE,
      });
    }
    const files = vendored.get(slug) ?? [];
    const actual: Record<string, string> = {};
    for (const file of files) {
      actual[file.path] = sha256Hex(file.bytes);
    }
    const expectedPaths = Object.keys(entry.files).sort();
    const actualPaths = Object.keys(actual).sort();
    const missing = expectedPaths.filter((item) => !(item in actual));
    const extra = actualPaths.filter((item) => !(item in entry.files));
    const changed = expectedPaths.filter(
      (item) => item in actual && actual[item] !== entry.files[item],
    );
    if (missing.length > 0 || extra.length > 0 || changed.length > 0) {
      issues.push({
        severity: 'error',
        code: 'pin_files_mismatch',
        message: `Pinned files for ${slug} do not match skills.lock.json (missing: ${missing.join(', ') || 'none'}; extra: ${extra.join(', ') || 'none'}; changed: ${changed.join(', ') || 'none'}).`,
        path,
      });
    } else if (pinnedContentSha256(actual) !== entry.content_sha256) {
      issues.push({
        severity: 'error',
        code: 'pin_files_mismatch',
        message: `content_sha256 for ${slug} does not match its pinned files.`,
        path: SKILLS_LOCK_FILE,
      });
    } else {
      try {
        prepareSkillPin({
          slug,
          files: files.map((file) => ({
            path: file.path,
            content: file.bytes.toString('base64'),
            encoding: 'base64',
          })),
        });
      } catch (error) {
        if (!(error instanceof EngineError)) {
          throw error;
        }
        issues.push({ severity: 'error', code: error.code, message: error.message, path });
      }
    }
  }
  for (const slug of vendored.keys()) {
    if (!lock[slug]) {
      issues.push({
        severity: 'warning',
        code: 'skill_files_unpinned',
        message: `skills/${slug}/ has files but skills.lock.json does not pin them.`,
        path: `${SKILLS_DIR}/${slug}`,
      });
    }
  }
}

function checkApps(persona: LocalPersona, issues: EngineIssue[]): void {
  const seen = new Set<string>();
  for (const app of persona.soul.apps) {
    if (!isValidSlug(app.app_slug)) {
      issues.push({
        severity: 'error',
        code: 'invalid_app_slug',
        message: `App slug "${app.app_slug}" is not a valid slug.`,
        path: persona.soulFile,
      });
    }
    if (seen.has(app.app_slug)) {
      issues.push({
        severity: 'error',
        code: 'duplicate_app',
        message: `App ${app.app_slug} is listed more than once.`,
        path: persona.soulFile,
      });
    }
    seen.add(app.app_slug);
  }
}

function checkKnowledge(persona: LocalPersona, issues: EngineIssue[]): void {
  for (const issue of validateSoulKnowledgeLink({
    soulMarkdown: persona.soulMarkdown,
    hasKnowledgeIndex: persona.knowledgeIndexMarkdown !== null,
  })) {
    issues.push({
      severity: issue.severity,
      code: issue.code,
      message: issue.message,
      path: persona.soulFile,
    });
  }
  if (persona.knowledgeIndexMarkdown === null) {
    if (persona.knowledgeFiles.length > 0) {
      issues.push({
        severity: 'warning',
        code: 'knowledge_unindexed',
        message: `knowledge/ has ${persona.knowledgeFiles.length} entries but there is no ${KNOWLEDGE_INDEX_FILE}.`,
        path: KNOWLEDGE_DIR,
      });
    }
    return;
  }
  try {
    const result = validateKnowledgeBundle({
      indexMarkdown: persona.knowledgeIndexMarkdown,
      files: persona.knowledgeFiles,
    });
    for (const issue of result.issues) {
      issues.push({
        severity: issue.severity,
        code: issue.code,
        message: issue.message,
        ...(issue.path ? { path: issue.path } : {}),
      });
    }
    if (result.index.persona !== persona.soul.slug) {
      issues.push({
        severity: 'warning',
        code: 'knowledge_persona_mismatch',
        message: `${KNOWLEDGE_INDEX_FILE} names persona "${result.index.persona}" but SOUL.md slug is "${persona.soul.slug}".`,
        path: KNOWLEDGE_INDEX_FILE,
      });
    }
  } catch (error) {
    issues.push({
      severity: 'error',
      code: 'knowledge_invalid',
      message: error instanceof Error ? error.message : String(error),
      path: KNOWLEDGE_INDEX_FILE,
    });
  }
}

/**
 * Check a persona folder without changing it. Errors cover anything that would make the
 * persona unsafe or unreadable (bad SOUL.md, broken knowledge, pinned files that do not
 * match the lock, skills that fail the safety scan). The Persona Spec checklist is
 * reported as warnings, and `complete` says whether it passes.
 */
export async function validatePersonaFolder(dir: string): Promise<PersonaFolderValidation> {
  let persona: LocalPersona;
  try {
    persona = await readPersonaFolder(dir);
  } catch (error) {
    if (error instanceof EngineError) {
      return {
        ok: false,
        complete: false,
        issues: [
          {
            severity: 'error',
            code: error.code,
            message: error.message,
            ...(typeof error.details?.path === 'string' ? { path: error.details.path } : {}),
          },
        ],
        sha256: null,
        persona: null,
      };
    }
    throw error;
  }
  const issues: EngineIssue[] = [];
  if (!isValidSlug(persona.soul.slug)) {
    issues.push({
      severity: 'error',
      code: 'invalid_slug',
      message: `Persona slug "${persona.soul.slug}" is not a valid slug.`,
      path: persona.soulFile,
    });
  } else if (basename(dir) !== persona.soul.slug) {
    issues.push({
      severity: 'info',
      code: 'folder_name_differs',
      message: `Folder name "${basename(dir)}" differs from the persona slug "${persona.soul.slug}".`,
    });
  }
  checkSkills(persona, issues);
  checkApps(persona, issues);
  checkKnowledge(persona, issues);

  const checklist = evaluatePersonaChecklist({
    mission: persona.soul.mission,
    skills: persona.soul.skills,
    soul: persona.soul.soul,
  });
  for (const item of checklist.missing_items) {
    issues.push({
      severity: 'warning',
      code: item.code,
      message: item.message,
      path: persona.soulFile,
    });
  }

  let sha256: string | null = null;
  try {
    sha256 = hashLocalPersona(persona);
  } catch (error) {
    issues.push({
      severity: 'error',
      code: 'hash_failed',
      message: error instanceof Error ? error.message : String(error),
    });
  }
  if (sha256 && persona.soul.sha256 && persona.soul.sha256 !== sha256) {
    issues.push({
      severity: 'info',
      code: 'sha256_stale',
      message:
        'The sha256 in SOUL.md is from an earlier edit. It is updated on the next engine write.',
      path: persona.soulFile,
    });
  }
  return {
    ok: !issues.some((issue) => issue.severity === 'error'),
    complete: checklist.complete,
    issues,
    sha256,
    persona,
  };
}

/** True when `dir` holds a SOUL.md or soul.md. */
export async function isPersonaFolder(dir: string): Promise<boolean> {
  for (const name of SOUL_FILE_ALIASES) {
    if (await exists(join(dir, name))) {
      return true;
    }
  }
  return false;
}
