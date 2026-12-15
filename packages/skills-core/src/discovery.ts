/** A discovered repo is a skills repo only when a recognised path says so. */

/** Publisher catalogue: skills/ or plugins/<name>/skills/ or src/skills/. Not contributor trees. */
const CATALOGUE_SKILL_MD = /^(?:plugins\/[^/]+\/)?(?:src\/)?skills\/(?:.+\/)?SKILL\.md$/i;
const PLUGIN_MANIFEST =
  /(?:^|\/)(?:\.claude-plugin\/(?:plugin|marketplace)\.json|\.claude\/plugin\.json)$/i;

export type SkillPathEvidence =
  { kind: 'skill_md' } | { kind: 'manifest'; path: string } | { kind: 'none'; sample: string };

export function skillPathEvidence(paths: readonly string[]): SkillPathEvidence {
  let manifest: string | null = null;
  let sample = '';
  for (const path of paths) {
    const normalised = path.replace(/^\.\//, '').replace(/\\/g, '/');
    if (!sample && normalised) {
      sample = normalised.slice(0, 120);
    }
    if (isCatalogueSkillPath(normalised)) {
      return { kind: 'skill_md' };
    }
    if (!manifest && PLUGIN_MANIFEST.test(normalised)) {
      manifest = normalised;
    }
  }
  if (manifest) {
    return { kind: 'manifest', path: manifest };
  }
  return { kind: 'none', sample };
}

/** Contributor skills live under dot-directories or inside product source, not a catalogue. */
export function isCatalogueSkillPath(path: string): boolean {
  const normalised = path.replace(/^\.\//, '').replace(/\\/g, '/');
  if (normalised.split('/').some((part) => part.startsWith('.'))) {
    return false;
  }
  return CATALOGUE_SKILL_MD.test(normalised);
}

/** `plugins[].source` from a Claude marketplace.json, without a leading ./ */
export function pluginRootsFromMarketplace(text: string): string[] {
  try {
    const data = JSON.parse(text) as { plugins?: { source?: unknown }[] };
    const roots = (data.plugins ?? []).flatMap((plugin) => {
      const source = typeof plugin.source === 'string' ? plugin.source.trim() : '';
      const root = source.replace(/^\.\//, '').replace(/\/+$/, '');
      if (!root || root.includes('..') || root.split('/').some((part) => part.startsWith('.'))) {
        return [];
      }
      return [root];
    });
    return [...new Set(roots)];
  } catch {
    return [];
  }
}

export function manifestDeclaresSkills(text: string): boolean {
  try {
    return declaresSkills(JSON.parse(text) as unknown);
  } catch {
    return false;
  }
}

function declaresSkills(value: unknown): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Record<string, unknown>;
  const skills = record.skills;
  if (typeof skills === 'string' && skills.trim().length > 0) {
    return true;
  }
  if (Array.isArray(skills) && skills.length > 0) {
    return true;
  }
  if (Array.isArray(record.plugins)) {
    return record.plugins.some((plugin) => declaresSkills(plugin));
  }
  return false;
}

export function sourcesFromResume<T extends { sourceKey: string }>(
  sources: readonly T[],
  resumeSourceKey: string | null | undefined,
): T[] {
  if (!resumeSourceKey) {
    return [...sources];
  }
  const index = sources.findIndex((source) => source.sourceKey === resumeSourceKey);
  if (index <= 0) {
    return [...sources];
  }
  return sources.slice(index);
}
