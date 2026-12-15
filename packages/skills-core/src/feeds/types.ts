import type { SkillPathMode } from '../types.js';

export const SKILL_DISCOVERY_FEED_IDS = [
  'anthropic_community',
  'cursor_marketplace',
  'openai_plugins',
  'github_topic',
  'skills_sh',
] as const;

export type SkillDiscoveryFeedId = (typeof SKILL_DISCOVERY_FEED_IDS)[number];

/**
 * A single GitHub repository (optionally scoped to a path and pinned commit SHA)
 * discovered from a feed. Every feed resolves back to the original GitHub repo
 * rather than hosted third-party copies.
 */
export interface DiscoveredSkillSource {
  feedId: SkillDiscoveryFeedId;
  owner: string;
  repo: string;
  /** Optional pinned 40-char commit SHA advertised by the feed (e.g. marketplace.json). */
  pinnedSha: string | null;
  paths: string[];
  pathMode: SkillPathMode;
  /**
   * True when the feed itself is a community marketplace or GitHub search.
   * Official-publisher detection may still upgrade an individual repo to official.
   */
  defaultCommunity: boolean;
  /** Optional metadata already known from the feed (e.g. GitHub search API). */
  stars?: number | null;
  forks?: number | null;
  pushedAt?: string | null;
  licenseSpdx?: string | null;
  homepage?: string | null;
  note?: string | null;
}

export interface SkillDiscoveryFeedContext {
  fetchImpl?: typeof fetch;
  githubToken?: string | null;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Maximum number of repos this feed call may return. */
  maxRepos?: number;
  /** Minimum GitHub stars for search-based feeds (e.g. topic:agent-skills). */
  minStars?: number;
  /** Only include repos pushed within this many days for search-based feeds. */
  pushedWithinDays?: number;
  /** Delay between GitHub search requests to stay well under secondary limits. */
  searchSpacingMs?: number;
  /**
   * skills.sh catalog proxy. Both are required. The proxy mints the
   * Vercel OIDC token; this process never sees that token.
   */
  skillsShProxyUrl?: string | null;
  skillsShProxySecret?: string | null;
  /** `owner/repo` limits the all-time list to one GitHub repository. */
  skillsShSource?: string | null;
  /** Catalog ids enriched recently. Audit and content-hash fetches skip these. */
  skillsShSkipEnrichIds?: ReadonlySet<string>;
  /** Extra upstream calls after the leaderboard pages. Each skill needs up to two. */
  skillsShEnrichBudget?: number;
}

export interface SkillDiscoveryFeedResult {
  feedId: SkillDiscoveryFeedId;
  items: DiscoveredSkillSource[];
  skipped: { ref: string; reason: string }[];
  /** Non-null when the feed is intentionally inactive (e.g. proxy not configured). */
  skippedReason: string | null;
  requestsUsed: number;
  /** Present for the skills.sh feed: index rows, never skill file bodies. */
  catalog?: SkillsShCatalogEntry[];
}

export interface SkillsShAuditRecord {
  provider: string;
  providerSlug: string;
  status: 'pass' | 'warn' | 'fail';
  riskLevel: string | null;
  summary: string | null;
  auditedAt: string | null;
}

/** Index row from skills.sh. File bodies from the detail endpoint are never kept. */
export interface SkillsShCatalogEntry {
  catalogId: string;
  owner: string;
  repo: string;
  slug: string;
  name: string;
  installs: number;
  installUrl: string | null;
  contentSha256: string | null;
  isDuplicate: boolean;
  allTimeRank: number | null;
  trendingRank: number | null;
  hotRank: number | null;
  audits: SkillsShAuditRecord[];
  auditsFetched: boolean;
  detailFetched: boolean;
}

export interface SkillDiscoveryFeed {
  readonly id: SkillDiscoveryFeedId;
  readonly label: string;
  discover(ctx: SkillDiscoveryFeedContext): Promise<SkillDiscoveryFeedResult>;
}
