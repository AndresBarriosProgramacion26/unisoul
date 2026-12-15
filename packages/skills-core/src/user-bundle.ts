import { parseSkillFrontmatter } from './frontmatter.js';
import { manifestSha256, sha256Hex } from './hash.js';
import { fileKind, mimeFor, scanSkillFiles, type ScannableFile } from './scan.js';
import type { ScanReport, SkillReleaseManifest } from './types.js';

export class UserSkillError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'UserSkillError';
    this.code = code;
    this.status = status;
  }
}

export interface SkillBundleFile {
  path: string;
  body: string;
  sha256: string;
  byteLength: number;
  mimeType: string;
  kind: 'skill' | 'script' | 'reference' | 'asset';
}

export interface SkillBundle {
  slug: string;
  name: string;
  description: string;
  files: SkillBundleFile[];
  contentSha256: string;
  byteLength: number;
  containsScripts: boolean;
  scan: ScanReport;
  frontmatter: Record<string, string>;
}

const MAX_FILES = 32;

export function skillSlugFromName(name: string, explicit?: string | null): string {
  const source = (explicit?.trim() || name).toLowerCase();
  const slug = source
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80);
  if (!slug || !/[a-z]/.test(slug)) {
    throw new UserSkillError(
      'invalid_slug',
      'A skill needs a name that can become a slug of letters and numbers.',
    );
  }
  return slug;
}

export function canonicalSkillPath(input: string): string {
  const trimmed = input.replace(/\\/g, '/').replace(/^\.\//, '').trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.startsWith('/') || trimmed.includes('..')) {
    throw new UserSkillError('invalid_path', 'Skill file paths must stay inside the skill folder.');
  }
  const parts = trimmed.split('/');
  if (parts.some((part) => part.length === 0 || part === '.' || part === '..')) {
    throw new UserSkillError('invalid_path', 'Skill file paths must stay inside the skill folder.');
  }
  return parts.join('/');
}

export function skillContentSha256(files: readonly { path: string; body: string }[]): string {
  const sorted = [...files].sort((left, right) => left.path.localeCompare(right.path));
  return sha256Hex(sorted.map((file) => `${file.path}\0${file.body}`).join('\0'));
}

export function scanRejectMessage(scan: ScanReport): string {
  const code = scan.rejectReason?.split(':')[0] ?? 'rejected';
  if (code.startsWith('secret')) {
    return 'This skill was rejected because a file looks like it contains a secret.';
  }
  if (code.startsWith('prompt_injection')) {
    return 'This skill was rejected because a file looks like a prompt injection.';
  }
  if (code.startsWith('network')) {
    return 'This skill was rejected because a script tries to reach the network.';
  }
  if (code.startsWith('binary')) {
    return 'This skill was rejected because it contains a binary file.';
  }
  if (code.startsWith('oversize')) {
    return 'This skill was rejected because it is too large.';
  }
  return 'This skill was rejected by the safety scan.';
}

export function buildSkillBundle(input: {
  skillMd?: string | null;
  files?: readonly { path?: string | null; content?: string | null }[] | null;
  slug?: string | null;
}): SkillBundle {
  const files = new Map<string, string>();
  for (const file of input.files ?? []) {
    const path = canonicalSkillPath(file.path ?? '');
    if (typeof file.content !== 'string') {
      throw new UserSkillError('invalid_file', 'Each skill file needs text content.');
    }
    files.set(path, file.content);
  }
  if (typeof input.skillMd === 'string') {
    files.set('SKILL.md', input.skillMd);
  }
  const skillMd = files.get('SKILL.md');
  if (typeof skillMd !== 'string' || skillMd.trim().length === 0) {
    throw new UserSkillError('missing_skill_md', 'A skill needs a SKILL.md file.');
  }
  if (files.size > MAX_FILES) {
    throw new UserSkillError('too_many_files', 'A skill can include at most 32 files.');
  }
  const parsed = parseSkillFrontmatter(skillMd);
  if (parsed.error || !parsed.name || !parsed.description) {
    throw new UserSkillError(
      parsed.error ?? 'invalid_frontmatter',
      'SKILL.md needs a name and a description in its frontmatter.',
    );
  }
  const slug = skillSlugFromName(parsed.name, input.slug);
  const ordered = [...files.entries()].sort((left, right) => left[0].localeCompare(right[0]));
  const scannable: ScannableFile[] = ordered.map(([path, body]) => ({
    path,
    bytes: Buffer.from(body, 'utf8'),
  }));
  const scan = scanSkillFiles(scannable);
  if (!scan.ok) {
    throw new UserSkillError('rejected', scanRejectMessage(scan));
  }
  const bundled: SkillBundleFile[] = scannable.map((file, index) => {
    const path = ordered[index]?.[0] ?? file.path;
    const body = ordered[index]?.[1] ?? '';
    return {
      path,
      body,
      sha256: sha256Hex(file.bytes),
      byteLength: file.bytes.byteLength,
      mimeType: mimeFor(path),
      kind: fileKind(path),
    };
  });
  return {
    slug,
    name: parsed.name,
    description: parsed.description,
    files: bundled,
    contentSha256: skillContentSha256(bundled),
    byteLength: bundled.reduce((sum, file) => sum + file.byteLength, 0),
    containsScripts: scan.containsScripts,
    scan,
    frontmatter: parsed.data,
  };
}

/** Scheme for new user skill links. */
export const USER_SKILL_URI_SCHEME = 'unisoul';

/**
 * Old scheme from before the product was renamed. Hosted data still stores
 * links in this form, so every reader must keep accepting it.
 */
export const LEGACY_USER_SKILL_URI_SCHEME = 'agent-anything';

export type UserSkillUriScheme = typeof USER_SKILL_URI_SCHEME | typeof LEGACY_USER_SKILL_URI_SCHEME;

export interface ParsedUserSkillUri {
  scheme: UserSkillUriScheme;
  workspaceId: string;
  slug: string;
}

const USER_SKILL_URI_PATTERN = /^(unisoul|agent-anything):\/\/skills\/([^/?#]+)\/([^/?#]+)$/;

/** Build a user skill link. Always emits the `unisoul://` scheme. */
export function buildUserSkillUri(workspaceId: string, slug: string): string {
  return `${USER_SKILL_URI_SCHEME}://skills/${workspaceId}/${slug}`;
}

/**
 * Parse a user skill link in either the `unisoul://skills/...` or the legacy
 * `agent-anything://skills/...` form. Returns null for anything else.
 */
export function parseUserSkillUri(uri: string): ParsedUserSkillUri | null {
  const match = USER_SKILL_URI_PATTERN.exec(uri.trim());
  if (!match) {
    return null;
  }
  const [, scheme, workspaceId, slug] = match;
  return { scheme: scheme as UserSkillUriScheme, workspaceId: workspaceId!, slug: slug! };
}

export function isUserSkillUri(uri: string): boolean {
  return parseUserSkillUri(uri) !== null;
}

/** Rewrite a user skill link in either scheme to the `unisoul://` form. */
export function normaliseUserSkillUri(uri: string): string | null {
  const parsed = parseUserSkillUri(uri);
  return parsed ? buildUserSkillUri(parsed.workspaceId, parsed.slug) : null;
}

/** True when two user skill links name the same skill, whatever their scheme. */
export function sameUserSkillUri(a: string, b: string): boolean {
  const left = normaliseUserSkillUri(a);
  return left !== null && left === normaliseUserSkillUri(b);
}

export function bundleManifest(input: {
  slug: string;
  name: string;
  description: string;
  files: readonly SkillBundleFile[];
  contentSha256: string;
  containsScripts: boolean;
  frontmatter: Record<string, string>;
  revision: number;
  workspaceId?: string;
}): SkillReleaseManifest {
  return {
    schema_version: 1,
    revision: input.revision,
    entrypoint: 'SKILL.md',
    display_name: input.name,
    files: input.files.map((file) => ({
      path: file.path,
      bytes: file.byteLength,
      sha256: file.sha256,
    })),
    source: {
      kind: 'user',
      upstream_url: buildUserSkillUri(input.workspaceId ?? 'workspace', input.slug),
      upstream_revision: input.contentSha256,
    },
    distribution: 'hosted',
    license_spdx: null,
    license_evidence: 'none',
    contains_scripts: input.containsScripts,
    frontmatter: { ...input.frontmatter, description: input.description },
  };
}

export function hashSkillManifest(manifest: SkillReleaseManifest): string {
  return manifestSha256(manifest);
}
