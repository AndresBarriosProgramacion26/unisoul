/**
 * Response types for the read operations in `docs/api/public-directory.openapi.yaml`
 * (a proposed public contract). Field names match the contract exactly.
 */

export type PublisherKind = 'official' | 'community' | 'by_agent_anything';
export type AppRelation = 'requires' | 'works_with';
export type SkillDistribution = 'hosted' | 'source_fetch' | 'link_only';
export type RevocationReason = 'security' | 'licence' | 'malware' | 'author_request' | 'policy';

export interface ErrorBody {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ErrorResponse {
  error: ErrorBody;
}

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export interface ModerationInfo {
  status: 'approved' | 'pending_review' | 'rejected' | 'suspended';
  reviewed_at?: string | null;
  reason?: string | null;
}

export interface ScanSummary {
  status: 'clean' | 'flagged' | 'blocked';
  contains_scripts: boolean;
  finding_count: number;
  scanned_at?: string | null;
  scanner_version?: string | null;
}

export interface LicenceAttribution {
  license_spdx: string | null;
  license_evidence?: string | null;
  redistributable: boolean;
  distribution: SkillDistribution;
  attribution: string | null;
  source_repo_url?: string | null;
  source_commit_sha?: string | null;
  source_path?: string | null;
}

export interface RevocationInfo {
  revoked: boolean;
  revoked_at?: string | null;
  reason_code?: RevocationReason | null;
  message?: string | null;
  replacement_revision?: number | null;
}

export interface CreatorCredit {
  id: string;
  display_name: string;
  is_official: boolean;
}

export interface ForkLineage {
  forked_from_slug?: string | null;
  forked_from_version?: number | null;
  root_origin_slug?: string | null;
  fork_count?: number;
}

export type ListingAuthClass =
  | 'open_dcr'
  | 'cimd'
  | 'closed_oauth'
  | 'api_key'
  | 'no_auth'
  | 'auth_optional'
  | 'hosted'
  | 'upstream_down'
  | 'unknown';

export interface PublicListingSummary {
  slug: string;
  name: string;
  description?: string | null;
  official: boolean;
  auth_class: ListingAuthClass;
  connect_ready: boolean;
  category?: string | null;
  use_case_tags: string[];
  icon_url?: string | null;
  updated_at?: string;
}

export interface PublicListingDetail extends PublicListingSummary {
  homepage_url?: string | null;
  docs_url?: string | null;
  mcp_endpoint_url?: string | null;
}

export interface PublicPersonaSummary {
  slug: string;
  name: string;
  description?: string | null;
  spec_version: string;
  revision: number;
  mission_goal?: string | null;
  who_its_for?: string | null;
  outcomes?: string[];
  skills: Array<{ skill_slug: string; name?: string | null }>;
  apps: Array<{
    app_slug: string;
    relation: AppRelation;
    connectable: boolean;
    note?: string | null;
  }>;
  creator: CreatorCredit;
  lineage?: ForkLineage;
  moderation?: ModerationInfo;
  published_at: string | null;
  updated_at?: string;
}

export interface PublicPersonaVersion extends PublicPersonaSummary {
  sha256: string;
  mission: Record<string, unknown>;
  soul: Record<string, unknown> | null;
  soul_md: string;
  revocation: RevocationInfo;
}

export interface PublicSkillSummary {
  slug: string;
  name: string;
  description?: string | null;
  category?: string | null;
  revision: number;
  publisher_kind: PublisherKind;
  app_relations?: Array<{ app_slug: string; relation: AppRelation }>;
  licence: LicenceAttribution;
  scan: ScanSummary;
  moderation: ModerationInfo;
  lineage?: ForkLineage;
  updated_at?: string;
}

export interface PublicSkillFile {
  path: string;
  bytes: number;
  sha256: string;
  kind: 'skill' | 'script' | 'reference' | 'asset';
  mime_type: string;
}

export interface PublicSkillVersion extends PublicSkillSummary {
  manifest_sha256: string;
  files: PublicSkillFile[];
  revocation: RevocationInfo;
}

export interface SkillBundleFile {
  path: string;
  sha256: string;
  mime_type: string;
  encoding: 'utf-8' | 'base64';
  content: string;
}

export interface SkillBundleDownload {
  slug: string;
  revision: number;
  manifest_sha256: string;
  licence: LicenceAttribution;
  scan: ScanSummary;
  files: SkillBundleFile[];
}

export interface ListListingsParams {
  q?: string;
  tag?: string;
  category?: string;
  official?: boolean;
  connect_ready?: boolean;
  limit?: number;
  cursor?: string;
}

export interface ListPersonasParams {
  q?: string;
  app?: string;
  skill?: string;
  official?: boolean;
  limit?: number;
  cursor?: string;
}

export interface ListSkillsParams {
  q?: string;
  category?: string;
  app?: string;
  publisher_kind?: PublisherKind;
  redistributable?: boolean;
  limit?: number;
  cursor?: string;
}
