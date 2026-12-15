import type { OfficialSkillSource } from './types.js';

/** Vendored copies and test fixtures are not catalogue skills. Dot folders are mirrors, not skips. */
export const SKIP_PATH_SEGMENTS = new Set([
  'providers',
  'test',
  'tests',
  '__tests__',
  'fixtures',
  'testdata',
  '__fixtures__',
  'node_modules',
  // Scaffold copies, not catalogue skills. Recorded as skip_dir:<segment>.
  'template',
  'templates',
  'examples',
]);

/** Git tree mode of a symbolic link. The blob holds a path, not file content. */
export const GIT_SYMLINK_MODE = '120000';

export interface TreePath {
  path: string;
  type: string;
  /** Git file mode, when the tree listing carries it. */
  mode?: string;
}

export interface SelectedSkillPaths {
  kept: string[];
  skipped: { path: string; reason: string }[];
}

function normalizePrefix(value: string): string {
  return value.replace(/^\.\//, '').replace(/\/+$/, '');
}

function isExcluded(path: string, excludes: readonly string[]): boolean {
  return excludes.some((raw) => {
    const prefix = normalizePrefix(raw);
    if (!prefix) {
      return false;
    }
    return path === prefix || path.startsWith(`${prefix}/`);
  });
}

/** Template and example scaffolds are not catalogue skills. */
export function templateScaffoldSegment(path: string): string | null {
  for (const segment of path.split('/')) {
    if (segment === 'template' || segment === 'templates' || segment === 'examples') {
      return segment;
    }
  }
  return null;
}

function skipSegment(path: string): string | null {
  for (const segment of path.split('/')) {
    // `.agents` and `.claude` hold copies. A later rank keeps the copy outside
    // a dot folder when one exists, and keeps the dot-folder copy when it does not.
    if (segment.startsWith('.')) {
      continue;
    }
    if (SKIP_PATH_SEGMENTS.has(segment)) {
      return segment;
    }
  }
  return null;
}

/** Lower is better. Marketplace source, then root skills/, then .claude/skills. */
export function skillKeepRank(path: string, pluginRoots: readonly string[]): number {
  const normalised = path.replace(/^\.\//, '');
  if (pluginRoots.some((root) => normalised === root || normalised.startsWith(`${root}/`))) {
    return 0;
  }
  if (/^skills\//i.test(normalised)) {
    return 1;
  }
  if (/(^|\/)\.claude\/skills\//i.test(normalised)) {
    return 2;
  }
  if (normalised.split('/').some((part) => part.startsWith('.'))) {
    return 8;
  }
  return 3;
}

function globToRegExp(glob: string): RegExp {
  const body = glob
    .replace(/^\.\//, '')
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/]*');
  return new RegExp(`^${body}$`);
}

function prefixMatches(path: string, prefix: string): boolean {
  const normalized = normalizePrefix(prefix);
  if (!normalized || normalized === '*') {
    return /^SKILL\.md$/i.test(path) || /^[^/]+\/SKILL\.md$/i.test(path);
  }
  const want = normalized.split('/');
  const got = path.split('/');
  if (got.length <= want.length) {
    return false;
  }
  for (let index = 0; index < want.length; index += 1) {
    const part = want[index] ?? '';
    if (part === '*') {
      continue;
    }
    if (part !== got[index]) {
      return false;
    }
  }
  return true;
}

function isRootSkill(path: string): boolean {
  return /^SKILL\.md$/i.test(path) || /^[^/]+\/SKILL\.md$/i.test(path);
}

function matchesMode(
  path: string,
  source: Pick<OfficialSkillSource, 'pathMode' | 'paths'> & { includeRoot?: boolean },
): boolean {
  if (source.includeRoot && isRootSkill(path)) {
    return true;
  }
  if (source.pathMode === 'repo') {
    return true;
  }
  if (source.pathMode === 'root_folders') {
    return isRootSkill(path);
  }
  if (source.pathMode === 'glob') {
    return source.paths.some((pattern) => globToRegExp(pattern).test(path));
  }
  return source.paths.some((prefix) => prefixMatches(path, prefix));
}

function parentFolder(path: string): string {
  const parts = path.split('/');
  return parts.length >= 2 ? (parts[parts.length - 2] ?? '') : '';
}

function pathRank(path: string, prefixes: readonly string[]): [number, number, string] {
  const index = prefixes.findIndex((prefix) => {
    const normalized = normalizePrefix(prefix);
    return path === normalized || path.startsWith(`${normalized}/`);
  });
  return [index === -1 ? 999 : index, path.length, path];
}

function compareRank(left: [number, number, string], right: [number, number, string]): number {
  if (left[0] !== right[0]) {
    return left[0] - right[0];
  }
  if (left[1] !== right[1]) {
    return left[1] - right[1];
  }
  return left[2].localeCompare(right[2]);
}

/**
 * Choose SKILL.md paths for one source. Identical folder-name copies under a
 * worse prefix are dropped. Content-hash copies are dropped later, after fetch.
 */
export function selectSkillPaths(
  entries: readonly TreePath[],
  source: Pick<OfficialSkillSource, 'pathMode' | 'paths' | 'excludePaths'>,
  pluginRoots: readonly string[] = [],
): SelectedSkillPaths {
  const skipped: { path: string; reason: string }[] = [];
  const candidates: string[] = [];
  for (const entry of entries) {
    if (entry.type !== 'blob') {
      continue;
    }
    if (!entry.path.endsWith('/SKILL.md') && entry.path !== 'SKILL.md') {
      continue;
    }
    // A symlinked SKILL.md holds the target path as its content, not
    // frontmatter. The real file is its own tree entry and is found as usual.
    if (entry.mode === GIT_SYMLINK_MODE) {
      skipped.push({ path: entry.path, reason: 'symlink' });
      continue;
    }
    const segment = skipSegment(entry.path);
    if (segment) {
      skipped.push({ path: entry.path, reason: `skip_dir:${segment}` });
      continue;
    }
    if (isExcluded(entry.path, source.excludePaths)) {
      skipped.push({ path: entry.path, reason: 'excluded' });
      continue;
    }
    if (!matchesMode(entry.path, source)) {
      skipped.push({ path: entry.path, reason: 'outside_path' });
      continue;
    }
    candidates.push(entry.path);
  }

  const byFolder = new Map<string, string>();
  for (const path of candidates) {
    const folder = parentFolder(path);
    const current = byFolder.get(folder);
    if (!current) {
      byFolder.set(folder, path);
      continue;
    }
    const leftRank = skillKeepRank(path, pluginRoots);
    const rightRank = skillKeepRank(current, pluginRoots);
    const winner =
      leftRank !== rightRank
        ? leftRank < rightRank
          ? path
          : current
        : compareRank(pathRank(path, source.paths), pathRank(current, source.paths)) < 0
          ? path
          : current;
    const loser = winner === path ? current : path;
    byFolder.set(folder, winner);
    skipped.push({ path: loser, reason: `duplicate_folder:${folder}` });
  }

  const kept = [...byFolder.values()].sort((left, right) => left.localeCompare(right));
  return { kept, skipped };
}

export function skillRoot(skillPath: string): string {
  const index = skillPath.lastIndexOf('/');
  return index < 0 ? '' : skillPath.slice(0, index);
}

/** Files that belong to one skill folder, excluding nested skills. */
export function filesForSkill(
  skillPath: string,
  entries: readonly TreePath[],
  otherSkillPaths: readonly string[],
): string[] {
  const root = skillRoot(skillPath);
  const nestedRoots = otherSkillPaths
    .filter((path) => path !== skillPath)
    .map((path) => skillRoot(path))
    .filter((path) => path && (!root || path.startsWith(`${root}/`)));
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.type !== 'blob') {
      continue;
    }
    const inside = root
      ? entry.path === skillPath || entry.path.startsWith(`${root}/`)
      : entry.path === skillPath;
    if (!inside) {
      continue;
    }
    if (
      nestedRoots.some((nested) => entry.path === nested || entry.path.startsWith(`${nested}/`))
    ) {
      continue;
    }
    if (skipSegment(entry.path)) {
      continue;
    }
    files.push(entry.path);
  }
  return files;
}

export function dedupeIdenticalSkills<
  T extends { path: string; contentSha256: string; name: string },
>(
  items: readonly T[],
  prefixes: readonly string[],
): { kept: T[]; dropped: { path: string; kept: string }[] } {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = `${item.name}\0${item.contentSha256}`;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const kept: T[] = [];
  const dropped: { path: string; kept: string }[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort((left, right) =>
      compareRank(pathRank(left.path, prefixes), pathRank(right.path, prefixes)),
    );
    const winner = sorted[0];
    if (!winner) {
      continue;
    }
    kept.push(winner);
    for (const loser of sorted.slice(1)) {
      dropped.push({ path: loser.path, kept: winner.path });
    }
  }
  kept.sort((left, right) => left.path.localeCompare(right.path));
  return { kept, dropped };
}
