import { sha256Hex } from './hash.js';

/**
 * Known vendored-copy / awesome-list aggregator repos whose copies should yield
 * to the upstream author's repository during cross-repo deduplication.
 */
const KNOWN_AGGREGATOR_REPOS = new Set<string>([
  'composiohq/awesome-claude-skills',
  'travisvn/awesome-claude-skills',
  'behisecc/awesome-claude-skills',
  'hesreallyhim/awesome-claude-code',
]);

const AGGREGATOR_REPO_PATTERNS: readonly RegExp[] = [
  /^awesome-[a-z0-9-]*(?:skills?|plugins?|prompts?)$/i,
  /^(?:claude|agent|codex|cursor)-skills-(?:collection|curated|directory|hub|list)$/i,
];

/**
 * Normalise SKILL.md text for cross-repo content deduplication:
 * - strip UTF-8 BOM
 * - normalise CRLF / CR to LF
 * - trim trailing horizontal whitespace per line
 * - collapse leading/trailing blank lines
 */
export function normalizeSkillMd(markdown: string): string {
  return markdown
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .trim();
}

export function normalizedSkillMdSha256(markdown: string): string {
  return sha256Hex(normalizeSkillMd(markdown));
}

export function isKnownAggregatorRepo(owner: string, repo: string): boolean {
  const full = `${owner}/${repo}`.toLowerCase();
  if (KNOWN_AGGREGATOR_REPOS.has(full)) {
    return true;
  }
  return AGGREGATOR_REPO_PATTERNS.some((pattern) => pattern.test(repo));
}

export interface DedupeCandidate {
  id: string;
  sourceKey: string;
  canonicalPath: string;
  isAggregator: boolean;
  officialEligible: boolean;
  githubStars: number | null;
  createdAt: Date;
}

/**
 * Pick the canonical upstream skill among cross-repo duplicates with the same
 * normalised SKILL.md SHA-256:
 * 1. Non-aggregator repos always beat vendored-copy aggregators.
 * 2. Official publishers beat community repos.
 * 3. Higher GitHub star count breaks ties within the same tier.
 * 4. Earlier creation timestamp, then lexicographic sourceKey + canonicalPath.
 */
export function pickCanonicalSkill<T extends DedupeCandidate>(
  candidates: readonly T[],
): { winner: T | null; losers: T[] } {
  if (candidates.length === 0) {
    return { winner: null, losers: [] };
  }
  const sorted = [...candidates].sort((a, b) => {
    if (a.isAggregator !== b.isAggregator) {
      return a.isAggregator ? 1 : -1;
    }
    if (a.officialEligible !== b.officialEligible) {
      return a.officialEligible ? -1 : 1;
    }
    const starsA = a.githubStars ?? 0;
    const starsB = b.githubStars ?? 0;
    if (starsA !== starsB) {
      return starsB - starsA;
    }
    const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
    if (timeDiff !== 0) {
      return timeDiff;
    }
    const sourceCmp = a.sourceKey.localeCompare(b.sourceKey);
    if (sourceCmp !== 0) {
      return sourceCmp;
    }
    return a.canonicalPath.localeCompare(b.canonicalPath);
  });
  const [winner, ...losers] = sorted;
  return { winner: winner ?? null, losers };
}

export interface CrossRepoDedupeOutcome {
  canonicalSkillId: string | null;
  markedDuplicateIds: string[];
}
