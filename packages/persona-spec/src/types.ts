export const PERSONA_SPEC_VERSION = '0.1' as const;
export type PersonaSpecVersion = typeof PERSONA_SPEC_VERSION;

export const PERSONA_STATUSES = ['private', 'public', 'archived'] as const;
export type PersonaStatus = (typeof PERSONA_STATUSES)[number];

export const PERSONA_VERSION_STATUSES = ['private', 'public'] as const;
export type PersonaVersionStatus = (typeof PERSONA_VERSION_STATUSES)[number];

/**
 * Map a persona status, including deprecated inputs, onto the current values.
 * `draft` and `incomplete` are private. `published` is public.
 */
export function canonicalizePersonaStatus(value: string): PersonaStatus | null {
  switch (value.trim().toLowerCase()) {
    case 'draft':
    case 'incomplete':
    case 'private':
      return 'private';
    case 'published':
    case 'public':
      return 'public';
    case 'archived':
      return 'archived';
    default:
      return null;
  }
}

/** Version rows are private or public. Archived is a persona tombstone, not a version state. */
export function canonicalizePersonaVersionStatus(value: string): PersonaVersionStatus | null {
  const status = canonicalizePersonaStatus(value);
  if (status === 'private' || status === 'public') {
    return status;
  }
  return null;
}

export const PERSONA_APP_RELATIONS = ['requires', 'works_with'] as const;
export type PersonaAppRelation = (typeof PERSONA_APP_RELATIONS)[number];

export const PERSONA_CONNECTION_MODES = ['reference', 'native', 'managed'] as const;
export type PersonaConnectionMode = (typeof PERSONA_CONNECTION_MODES)[number];

export const PERSONA_INSTALL_STATUSES = ['drafted', 'delivered', 'active', 'removed'] as const;
export type PersonaInstallStatus = (typeof PERSONA_INSTALL_STATUSES)[number];

/** Structurally compatible with directory skill publisher kinds without coupling to DB types. */
export type PersonaSkillPublisherKind = 'official' | 'community' | 'by_agent_anything';

export type PersonaIconAppearance =
  | { kind: 'icon'; emoji: string; icon_id?: undefined; bg: string }
  | { kind: 'icon'; icon_id: string; emoji?: undefined; bg: string };

export interface PersonaImageAppearance {
  kind: 'image';
  image_url: string;
}

export type PersonaAppearance = PersonaIconAppearance | PersonaImageAppearance;

export interface PersonaMission {
  goal: string;
  context?: string;
  audience?: string;
  success_criteria?: string[];
  constraints?: string[];
}

export interface PersonaSoulSkillStep {
  skill_slug: string;
  when: string;
  order?: number;
  apps?: string[];
}

export interface PersonaSoul {
  summary?: string;
  objectives?: string[];
  skill_orchestration?: PersonaSoulSkillStep[];
  guardrails?: string[];
  required_inputs?: string[];
  output_standard?: string;
  routines?: string[];
  instructions?: string;
}

export interface PersonaChecklistMissingItem {
  field: 'mission' | 'skills' | 'soul';
  code: string;
  message: string;
}

export interface PersonaChecklistResult {
  complete: boolean;
  status: PersonaVersionStatus;
  missing_items: PersonaChecklistMissingItem[];
}

export type PersonaSkillInput =
  | string
  | {
      slug: string;
      origin?: 'mine' | 'directory';
      reason?: string;
    };

export interface PersonaAppInput {
  slug: string;
  relation: PersonaAppRelation;
  /** Optional; defaults to `'reference'` so apps can be attached whether or not a host can connect them. */
  connection_mode?: PersonaConnectionMode;
  note?: string;
}

export interface PersonaActor {
  workspaceId: string;
  userId: string;
  savedByKind: 'you' | 'agent';
  savedByName: string;
  savedByHost?: string | null;
  agentConnectionId?: string | null;
  /** Agent profile under that connection (hosted product only). */
  agentProfileId?: string | null;
}

export interface PersonaVersionSkillRecord {
  skill_id: string;
  skill_version_id: string;
  skill_slug: string;
  sort_order: number;
  reason: string | null;
  origin?: 'official' | 'user';
  publisher_kind?: PersonaSkillPublisherKind;
  name?: string | null;
  description?: string | null;
}

export interface PersonaPrivateSkillBlocker {
  skill_id: string;
  skill_slug: string;
  name: string | null;
  description: string | null;
}

export interface PromotedSkillRecord {
  skill_id: string;
  previous_slug: string;
  public_slug: string;
  name: string;
}

export interface PersonaPublishReadiness {
  publishable: boolean;
  checklist_missing: PersonaChecklistMissingItem[];
  private_skill_slugs: string[];
  private_skills: PersonaPrivateSkillBlocker[];
  blockers: string[];
}

export interface PersonaVersionAppRecord {
  app_slug: string;
  relation: PersonaAppRelation;
  connection_mode: PersonaConnectionMode;
  desired_connection_mode: PersonaConnectionMode;
  switch_to_managed_when_ready: boolean;
  /** True when the host can currently connect this app directly; false means offer native plugin or vendor route. */
  connectable: boolean;
  connect_ready: boolean;
  note: string | null;
}

export type PersonaAppConnectVia = 'managed' | 'native_or_vendor' | (string & {});

export interface PersonaAppSetupInstruction<TConnectVia extends string = PersonaAppConnectVia> {
  app_slug: string;
  relation: PersonaAppRelation;
  connection_mode: PersonaConnectionMode;
  connectable: boolean;
  connect_via: TConnectVia;
  instruction: string;
}

export interface PersonaVersionRecord {
  id: string;
  persona_id: string;
  revision: number;
  status: PersonaVersionStatus;
  mission: PersonaMission;
  soul: PersonaSoul | null;
  checklist_missing: PersonaChecklistMissingItem[];
  sha256: string;
  created_by_agent_id: string | null;
  created_at: string;
  skills: PersonaVersionSkillRecord[];
  apps: PersonaVersionAppRecord[];
  /** Present only when this version has a KNOWLEDGE.md index. Omitted otherwise so hashes stay unchanged. */
  knowledge?: {
    index: string;
    entries?: number;
    sha256?: string;
  };
  /** Capped KNOWLEDGE.md index injected with the soul. Omitted when the persona has no knowledge. */
  knowledge_index?: string;
}

export interface PersonaInstallRecord {
  id: string;
  workspace_id: string;
  persona_id: string;
  persona_version_id: string;
  agent_connection_id: string;
  host: string | null;
  status: PersonaInstallStatus;
  installed_at: string;
  updated_at: string;
  removed_at: string | null;
}

export interface PersonaRecord {
  id: string;
  workspace_id: string;
  owner_user_id: string;
  slug: string;
  name: string;
  description: string | null;
  appearance: PersonaAppearance | null;
  status: PersonaStatus;
  current_version_id: string | null;
  published_version_id?: string | null;
  published_revision?: number | null;
  has_unpublished_draft?: boolean;
  created_by_agent_id: string | null;
  forked_from_id: string | null;
  /** owned = your persona, fork = your private copy, saved = a pin to someone else's public persona. */
  library?: 'owned' | 'fork' | 'saved';
  forked_from?: { slug: string; creator: string } | null;
  /** Distinct other people who forked this persona. */
  fork_count?: number;
  /** Set on a save. The pin stays here until the person moves it. */
  pinned_revision?: number | null;
  latest_revision?: number | null;
  update_available?: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  current_version: PersonaVersionRecord | null;
  draft_version?: PersonaVersionRecord | null;
  installs: PersonaInstallRecord[];
  readiness_summary: string;
  publish_readiness: PersonaPublishReadiness;
  author?: {
    display_name: string;
    is_official: boolean;
    handle?: string | null;
  };
}

export interface PersonaSummaryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  appearance: PersonaAppearance | null;
  status: PersonaStatus;
  revision: number | null;
  mission_goal: string | null;
  skill_count: number;
  app_count: number;
  missing_count: number;
  published_at: string | null;
  updated_at: string;
  library?: 'owned' | 'fork' | 'saved';
  forked_from_id?: string | null;
  forked_from?: { slug: string; creator: string } | null;
  /** Distinct other people who forked this persona. */
  fork_count?: number;
  pinned_revision?: number | null;
  latest_revision?: number | null;
  update_available?: boolean;
  author?: {
    display_name: string;
    is_official: boolean;
    handle?: string | null;
  };
}

export interface PublicPersonaCreator {
  id: string;
  display_name: string;
  handle?: string | null;
  is_official?: boolean;
  referral_code?: string | null;
}

export interface PublicPersonaSkillRecord {
  skill_id: string;
  skill_slug: string;
  name: string | null;
  description: string | null;
  publisher_kind?: PersonaSkillPublisherKind;
  sort_order: number;
  reason: string | null;
}

export interface PublicPersonaAppRecord {
  app_slug: string;
  relation: PersonaAppRelation;
  connection_mode: PersonaConnectionMode;
  connectable: boolean;
  connect_ready: boolean;
  note: string | null;
}

export interface PublicPersonaSummaryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  appearance: PersonaAppearance | null;
  who_its_for: string | null;
  outcomes: string[];
  mission_goal: string | null;
  revision: number | null;
  skills: Array<{ skill_slug: string; name: string | null }>;
  apps: PublicPersonaAppRecord[];
  creator: PublicPersonaCreator;
  /** Distinct other people who forked this persona. */
  fork_count?: number;
  published_at: string | null;
  updated_at: string;
}

/** Public claim credit. The stable X user id is never included. */
export interface PublicPersonaClaim {
  status: 'ineligible' | 'unclaimed' | 'claimed';
  source_post_url: string | null;
  x_username: string | null;
  x_profile_url: string | null;
  /** True only when Connect X is configured and the persona can still be claimed. */
  claim_available?: boolean;
}

export interface PublicPersonaRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  appearance: PersonaAppearance | null;
  status: 'public';
  revision: number;
  who_its_for: string | null;
  outcomes: string[];
  mission: PersonaMission;
  soul: PersonaSoul | null;
  skills: PublicPersonaSkillRecord[];
  apps: PublicPersonaAppRecord[];
  creator: PublicPersonaCreator;
  forked_from?: { slug: string; creator: string } | null;
  /** Distinct other people who forked this persona. */
  fork_count?: number;
  readiness_summary: string;
  published_at: string | null;
  updated_at: string;
  soul_md: string;
  claim?: PublicPersonaClaim;
}

export interface BuildPersonaInput {
  mission: string | PersonaMission;
  name?: string | null;
  slug?: string | null;
  description?: string | null;
  appearance?: PersonaAppearance | null;
  icon?: { emoji?: string | null; icon_id?: string | null; bg?: string | null } | null;
  image_url?: string | null;
  soul?: string | PersonaSoul | null;
  skills?: PersonaSkillInput[];
  apps?: PersonaAppInput[];
  /** Public persona this private fork was copied from. Forks are never published. */
  forked_from_id?: string | null;
  forked_from_version?: number | null;
  /**
   * Optional knowledge entry markdown. Included in the persona hash only when
   * the list is non-empty. Sensitive content is rejected before the persona is stored.
   */
  knowledge?: string[];
}

export interface UpdatePersonaInput {
  mission?: string | PersonaMission;
  name?: string | null;
  description?: string | null;
  appearance?: PersonaAppearance | null;
  icon?: { emoji?: string | null; icon_id?: string | null; bg?: string | null } | null;
  image_url?: string | null;
  soul?: string | PersonaSoul | null;
  skills?: PersonaSkillInput[];
  apps?: PersonaAppInput[];
  /**
   * Optional knowledge entry markdown. Same gates as build: public entries
   * are pinned on the new revision; sensitive content is rejected.
   */
  knowledge?: string[];
  /**
   * Overlay entry ids to promote onto this revision. They must pass the
   * publish checks. Promoted entries replace a same-id pin.
   */
  knowledge_ids?: string[];
}

/** Portable Persona Spec v0 document (matches `schema/persona.v0.schema.json`). */
export interface PersonaSpecDocument {
  spec_version: PersonaSpecVersion;
  slug: string;
  name: string;
  description?: string | null;
  status?: PersonaVersionStatus;
  revision?: number;
  sha256?: string;
  published_at?: string | null;
  appearance?: PersonaAppearance | null;
  mission: PersonaMission;
  soul: PersonaSoul | null;
  skills: Array<{
    skill_slug: string;
    name?: string | null;
    description?: string | null;
    reason?: string | null;
  }>;
  apps: Array<{
    app_slug: string;
    relation: PersonaAppRelation;
    connectable?: boolean;
    note?: string | null;
  }>;
  /** Optional pin to KNOWLEDGE.md. Omitted when the persona has no knowledge. */
  knowledge?: {
    index: string;
    entries?: number;
    sha256?: string;
  };
}

export class PersonaError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'PersonaError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
