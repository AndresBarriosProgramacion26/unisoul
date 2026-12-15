export const SKILL_DISTRIBUTIONS = ['hosted', 'link_only', 'source_fetch'] as const;
export type SkillDistribution = (typeof SKILL_DISTRIBUTIONS)[number];

/** Distributions this ingest writes. `hosted` stores bytes. `source_fetch` stores metadata only. */
export type StoredSkillDistribution = 'hosted' | 'link_only' | 'source_fetch';

export const SKILL_APP_LINK_SOURCES = ['publisher', 'agent_anything', 'user'] as const;
export type SkillAppLinkSource = (typeof SKILL_APP_LINK_SOURCES)[number];

export const SKILL_PATH_MODES = ['prefix', 'root_folders', 'repo', 'glob'] as const;
export type SkillPathMode = (typeof SKILL_PATH_MODES)[number];

export const SKILL_SOURCE_STATUSES = ['active', 'pending_review', 'disabled'] as const;
export type SkillSourceStatus = (typeof SKILL_SOURCE_STATUSES)[number];

export const SKILL_PUBLISHER_KINDS = ['official', 'community', 'by_agent_anything'] as const;
export type SkillPublisherKind = (typeof SKILL_PUBLISHER_KINDS)[number];

export function resolveSkillPublisherKind(input: {
  authorKind?: string | null;
  origin?: string | null;
  officialEligible?: boolean | null;
}): SkillPublisherKind {
  if (input.authorKind === 'agent_anything') {
    return 'by_agent_anything';
  }
  if (input.origin === 'user') {
    return 'community';
  }
  return input.officialEligible === false ? 'community' : 'official';
}

/** Official when the publisher evidence says so. The publisher check uses this same boolean. */
export function publisherKindForSkillEvidence(official: boolean): 'official' | 'community' {
  return official ? 'official' : 'community';
}

export function asSkillPublisherKind(value: string | null | undefined): SkillPublisherKind {
  if (value === 'official' || value === 'community' || value === 'by_agent_anything') {
    return value;
  }
  return 'official';
}

export interface OfficialSkillSource {
  sourceKey: string;
  vendor: string;
  owner: string;
  repo: string;
  paths: string[];
  pathMode: SkillPathMode;
  excludePaths: string[];
  /** SPDX id, `MIXED` for per-skill files, or null when unknown. Not enough to host. */
  licenseSpdx: string | null;
  note: string | null;
  appKeys: string[];
  skipLinkRegex: string | null;
  /** Also keep `SKILL.md` at the repo root and in top-level folders. */
  includeRoot: boolean;
  status: SkillSourceStatus;
  officialEligible: boolean;
  publisherOrg: string | null;
  discoveredFrom: 'seed' | 'org_search' | 'link';
  /** Unisoul skills may store file text. Publisher skills never do. */
  hostContent: boolean;
  /** Visual Sandbox and Attio stay save-only. Every other third-party skill is source_fetch. */
  saveOnly: boolean;
  /** Directory category name from the seed file. Empty frontmatter uses this. */
  directoryCategory: string | null;
}

export interface ScanFinding {
  code: string;
  path: string;
  /** Present when the match is kept and does not block. */
  context?: string;
  /** False records the finding. Omitted means it can reject the skill. */
  blocking?: boolean;
}

export interface ScanReport {
  ok: boolean;
  containsScripts: boolean;
  findings: ScanFinding[];
  rejectReason: string | null;
}

export interface SkillManifestFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface SkillReleaseManifest {
  schema_version: 1;
  skill_id?: string;
  version_id?: string;
  revision: number;
  entrypoint: 'SKILL.md';
  display_name: string;
  files: SkillManifestFile[];
  source: {
    kind: 'github' | 'user';
    upstream_url: string;
    upstream_revision: string;
  };
  distribution: StoredSkillDistribution;
  license_spdx: string | null;
  license_evidence: 'license_file' | 'readme' | 'manifest' | 'none';
  contains_scripts: boolean;
  frontmatter: Record<string, string>;
}

export interface PlannedFile {
  path: string;
  sha256: string;
  byteLength: number;
  mimeType: string;
  kind: 'skill' | 'script' | 'reference' | 'asset';
  /** Present only for hosted text. Never copied into the run report. */
  body: string | null;
}

export interface PlannedRelease {
  action: 'publish' | 'reactivate';
  sourceKey: string;
  path: string;
  slug: string;
  name: string;
  description: string;
  distribution: StoredSkillDistribution;
  licenseSpdx: string | null;
  licenseEvidence: 'license_file' | 'readme' | 'manifest' | 'none';
  commitSha: string;
  contentSha256: string;
  /** Normalised SKILL.md SHA-256 for cross-repo dedupe and local-skill matching (0058). */
  normalizedSkillMdSha256?: string;
  manifestSha256: string;
  manifest: SkillReleaseManifest;
  /** SKILL.md text when hosted. Null for link_only. Omitted from reports. */
  body: string | null;
  byteLength: number;
  files: PlannedFile[];
  containsScripts: boolean;
  scan: ScanReport;
  appKeys: string[];
  attribution: string;
  repositoryUrl: string;
  tags: string[];
  category: string | null;
  /** Frontmatter category only. Null when SKILL.md did not set one. */
  frontmatterCategory?: string | null;
  /** Short SKILL.md body for classification. Not copied into the ingest report. */
  skillMdExcerpt?: string | null;
  existingSkillId: string | null;
  nextRevision: number;
}

export interface PlannedRejection {
  sourceKey: string;
  path: string;
  slug: string;
  name: string;
  commitSha: string;
  reason: string;
  scan: ScanReport;
  existingSkillId: string | null;
  keepActiveRelease: boolean;
}

export interface PlannedWithdrawal {
  skillId: string;
  sourceKey: string;
  path: string;
}

export interface SourcePlan {
  releases: PlannedRelease[];
  rejections: PlannedRejection[];
  withdrawals: PlannedWithdrawal[];
  /** Published copies that lost dedupe. Still upstream. Not removed_upstream. */
  dedupeUnlists: PlannedWithdrawal[];
  unchanged: string[];
  /** Existing pins that did not change but should gain any new app links. */
  linkSync: { skillId: string; appKeys: string[] }[];
  deduped: { path: string; kept: string }[];
  /** Non-blocking scan notes. The skill still publishes. */
  recorded: { path: string; file: string; code: string; context: string }[];
  /** HEAD moved. The pinned release stays until someone reviews the git diff. */
  updates: PlannedSourceUpdate[];
  headSha: string;
  appMatches: SkillAppMatch[];
}

export interface SkillAppMatch {
  source_key: string;
  path: string;
  slug: string;
  app_slug: string;
  relation: 'requires' | 'works_with';
}

export interface PlannedSourceUpdate {
  skillId: string;
  path: string;
  pinnedSha: string;
  headSha: string;
}

export interface SkippedAppKey {
  appKey: string;
  sourceKey: string;
  reason: 'not_in_directory';
}

export interface DiscoveredRepo {
  sourceKey: string;
  owner: string;
  repo: string;
  status: 'pending_review';
  officialEligible: boolean;
  appKeys: string[];
  reason: string;
}

export interface SkippedRepo {
  owner: string;
  repo: string;
  reason: string;
}

export interface SourceCount {
  sourceKey: string;
  owner: string;
  repo: string;
  discovered: number;
  hosted: number;
  link_only: number;
  source_fetch: number;
  rejected: number;
  withdrawn: number;
  unchanged: number;
  deduped: number;
  license_file: number;
  readme: number;
  manifest: number;
  evidence_none: number;
  updates_pending: number;
  errors: string[];
  /** Scan failures for this publisher. Path plus the reason. Not run errors. */
  rejections?: { path: string; reason: string }[];
  /** Recorded matches that did not reject the skill. */
  recorded?: { path: string; file: string; code: string; context: string }[];
  /** REST calls for this publisher. Raw file fetches are not included. */
  requests?: number;
  /** Not finished. The next run continues at resume_source_key. */
  deferred?: boolean;
}

export interface OfficialSkillsReport {
  mode: 'dry_run' | 'apply';
  feature_enabled: boolean;
  started_at: string;
  finished_at: string;
  skipped_app_keys: SkippedAppKey[];
  /** App links this run would write. Dry-run reports them and does not write them. */
  app_matches: SkillAppMatch[];
  discovered_repos: DiscoveredRepo[];
  /** Repos seen in org search that do not contain a recognised skills path. */
  skipped_repos?: SkippedRepo[];
  /** First publisher the next run should scan. Null when this cycle finished. */
  resume_source_key?: string | null;
  /** REST calls. Does not include raw.githubusercontent.com file fetches. */
  requests_used?: number;
  raw_fetches?: number;
  /** Repo pins and ETags so the next run can revalidate with If-None-Match. */
  publisher_pins?: Record<
    string,
    {
      defaultBranch: string;
      commitSha: string;
      licenseSpdx: string | null;
      repoEtag?: string | null;
      commitEtag?: string | null;
    }
  >;
  sources: SourceCount[];
  totals: {
    sources: number;
    discovered: number;
    hosted: number;
    link_only: number;
    rejected: number;
    withdrawn: number;
    unchanged: number;
    deduped: number;
    updates_pending: number;
    errors: number;
    discovered_repos: number;
    distribution: {
      hosted: number;
      link_only: number;
      source_fetch: number;
    };
    license_evidence: {
      license_file: number;
      readme: number;
      manifest: number;
      none: number;
    };
  };
  errors: string[];
}
