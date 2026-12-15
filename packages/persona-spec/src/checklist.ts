import {
  PersonaError,
  type PersonaAppConnectVia,
  type PersonaAppRelation,
  type PersonaAppSetupInstruction,
  type PersonaChecklistMissingItem,
  type PersonaChecklistResult,
  type PersonaConnectionMode,
  type PersonaMission,
  type PersonaPublishReadiness,
  type PersonaSoul,
  type PersonaSoulSkillStep,
} from './types.js';

const PLACEHOLDER_PATTERNS = [
  /^(tbd|todo|placeholder|n\/a|none|unknown|pending|draft|coming soon|\.\.\.|---+|\?+)$/i,
  /^<[^>]+>$/,
  /^\[[^\]]+\]$/,
  /^(fill in|to be determined|insert .* here|add .* later)/i,
];

const STRINGIFIED_OBJECT_RE = /\[object\s+[A-Za-z0-9_]+\]/i;

export interface PersonaAppSetupHostOptions<TConnectVia extends string = PersonaAppConnectVia> {
  /** Value returned for `connect_via` when `connectable` is true (default `'managed'`). */
  managedConnectVia?: TConnectVia;
  /** Custom formatter for a single app setup instruction. */
  formatAppSetupInstruction?: (app: {
    app_slug: string;
    relation: PersonaAppRelation;
    connection_mode: PersonaConnectionMode;
    connectable: boolean;
  }) => string;
}

export interface PersonaInstallHostOptions {
  /** Custom formatter for the overall install instruction string. */
  formatInstallInstructions?: (input: {
    personaName: string;
    managedApps: string[];
    externalApps: string[];
    cadenceNote: string;
  }) => string;
}

export interface PersonaReadinessSummaryHostOptions {
  /** Custom formatter for the plain-language readiness summary. */
  formatReadinessSummary?: (input: {
    total: number;
    connectReadyCount: number;
    nativeOnlyCount: number;
  }) => string;
}

export interface PersonaPublishReadinessHostOptions {
  /** Custom formatter for the private-skills publish blocker message. */
  formatPrivateSkillsBlocker?: (privateSkillSlugs: string[]) => string;
}

export function containsStringifiedObject(value: string | null | undefined): boolean {
  if (typeof value !== 'string') {
    return false;
  }
  return STRINGIFIED_OBJECT_RE.test(value);
}

function assertNoStringifiedObjectInValue(value: unknown, fieldPath: string): void {
  if (typeof value === 'string') {
    if (containsStringifiedObject(value)) {
      throw new PersonaError(
        'invalid_soul',
        `Soul field "${fieldPath}" cannot contain a stringified object (such as "[object Object]"). Pass structured soul fields or plain text.`,
        400,
        { field: fieldPath },
      );
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      assertNoStringifiedObjectInValue(item, `${fieldPath}[${index}]`),
    );
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      assertNoStringifiedObjectInValue(entry, `${fieldPath}.${key}`);
    }
  }
}

export function assertValidSoulInput(input: unknown): void {
  if (input == null) {
    return;
  }
  assertNoStringifiedObjectInValue(input, 'soul');
}

export function isPlaceholderText(value: string | null | undefined): boolean {
  if (!value) {
    return true;
  }
  const trimmed = value.trim();
  if (trimmed.length < 3) {
    return true;
  }
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function cleanStringList(values: unknown): string[] | undefined {
  if (!Array.isArray(values)) {
    return undefined;
  }
  const cleaned = values
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function normalizeMission(
  input: string | PersonaMission | null | undefined,
): PersonaMission {
  if (typeof input === 'string') {
    return { goal: input.trim() };
  }
  if (!input || typeof input !== 'object') {
    return { goal: '' };
  }
  const goal = typeof input.goal === 'string' ? input.goal.trim() : '';
  const mission: PersonaMission = { goal };
  if (typeof input.context === 'string' && input.context.trim()) {
    mission.context = input.context.trim();
  }
  if (typeof input.audience === 'string' && input.audience.trim()) {
    mission.audience = input.audience.trim();
  }
  const successCriteria = cleanStringList(input.success_criteria);
  if (successCriteria) {
    mission.success_criteria = successCriteria;
  }
  const constraints = cleanStringList(input.constraints);
  if (constraints) {
    mission.constraints = constraints;
  }
  return mission;
}

export function normalizeSoul(input: string | PersonaSoul | null | undefined): PersonaSoul | null {
  if (input == null) {
    return null;
  }
  assertValidSoulInput(input);
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) {
      return null;
    }
    return { instructions: trimmed };
  }
  if (typeof input !== 'object') {
    return null;
  }
  const soul: PersonaSoul = {};
  if (typeof input.summary === 'string' && input.summary.trim()) {
    soul.summary = input.summary.trim();
  }
  if (typeof input.instructions === 'string' && input.instructions.trim()) {
    soul.instructions = input.instructions.trim();
  }
  const objectives = cleanStringList(input.objectives);
  if (objectives) {
    soul.objectives = objectives;
  }
  if (Array.isArray(input.skill_orchestration)) {
    const steps: PersonaSoulSkillStep[] = [];
    for (const raw of input.skill_orchestration) {
      if (!raw || typeof raw !== 'object') {
        continue;
      }
      const slug = typeof raw.skill_slug === 'string' ? raw.skill_slug.trim() : '';
      const when = typeof raw.when === 'string' ? raw.when.trim() : '';
      if (!slug || !when) {
        continue;
      }
      const step: PersonaSoulSkillStep = { skill_slug: slug, when };
      if (typeof raw.order === 'number' && Number.isFinite(raw.order)) {
        step.order = raw.order;
      }
      const apps = cleanStringList(raw.apps);
      if (apps) {
        step.apps = apps;
      }
      steps.push(step);
    }
    if (steps.length > 0) {
      soul.skill_orchestration = steps;
    }
  }
  const guardrails = cleanStringList(input.guardrails);
  if (guardrails) {
    soul.guardrails = guardrails;
  }
  const requiredInputs = cleanStringList(input.required_inputs);
  if (requiredInputs) {
    soul.required_inputs = requiredInputs;
  }
  if (typeof input.output_standard === 'string' && input.output_standard.trim()) {
    soul.output_standard = input.output_standard.trim();
  }
  const routines = cleanStringList(input.routines);
  if (routines) {
    soul.routines = routines;
  }
  return Object.keys(soul).length > 0 ? soul : null;
}

function hasUsableSoulContent(soul: PersonaSoul | null): boolean {
  if (!soul) {
    return false;
  }
  if (soul.summary && !isPlaceholderText(soul.summary)) {
    return true;
  }
  if (soul.instructions && !isPlaceholderText(soul.instructions)) {
    return true;
  }
  if (soul.objectives && soul.objectives.some((item) => !isPlaceholderText(item))) {
    return true;
  }
  if (
    soul.skill_orchestration &&
    soul.skill_orchestration.some(
      (step) => !isPlaceholderText(step.skill_slug) && !isPlaceholderText(step.when),
    )
  ) {
    return true;
  }
  return false;
}

export function evaluatePersonaChecklist(input: {
  mission: PersonaMission | null;
  skills: unknown[];
  soul: PersonaSoul | null;
}): PersonaChecklistResult {
  const missing: PersonaChecklistMissingItem[] = [];

  if (!input.mission || isPlaceholderText(input.mission.goal)) {
    missing.push({
      field: 'mission',
      code: 'missing_mission',
      message:
        'Mission is required. Ask the user to define the persona mission in their own words (no placeholders).',
    });
  }

  if (!Array.isArray(input.skills) || input.skills.length < 1) {
    missing.push({
      field: 'skills',
      code: 'missing_skills',
      message:
        'At least one pinned skill is required. Ask the user which directory or saved skills to include.',
    });
  }

  if (!hasUsableSoulContent(input.soul)) {
    missing.push({
      field: 'soul',
      code: 'missing_soul',
      message:
        'The soul is required. Describe how the persona uses its skills to pursue the mission (no placeholders).',
    });
  }

  const complete = missing.length === 0;
  return {
    complete,
    status: 'private',
    missing_items: missing,
  };
}

function defaultPrivateSkillsBlocker(privateSkillSlugs: string[]): string {
  return `A persona cannot be made public while private or unsourced skill(s) are attached: ${privateSkillSlugs.join(', ')}. Promote those skills to a public directory or replace them with public directory skills first.`;
}

/**
 * Evaluate whether a persona version may be made public.
 * Enforces the standard checklist plus the rule that no private/unsourced skill
 * (`origin === 'user'`) may be attached to a public persona until promoted or replaced.
 */
export function evaluatePersonaPublishReadiness(
  input: {
    mission: PersonaMission | null;
    skills: Array<{
      skill_id?: string;
      skill_slug: string;
      origin?: 'official' | 'user' | null;
      name?: string | null;
      description?: string | null;
    }>;
    soul: PersonaSoul | null;
  },
  options?: PersonaPublishReadinessHostOptions,
): PersonaPublishReadiness {
  const base = evaluatePersonaChecklist({
    mission: input.mission,
    skills: input.skills,
    soul: input.soul,
  });
  const missing: PersonaChecklistMissingItem[] = [...base.missing_items];
  const privateSkills = input.skills
    .filter((skill) => skill.origin === 'user')
    .map((skill) => ({
      skill_id: skill.skill_id ?? '',
      skill_slug: skill.skill_slug,
      name: skill.name ?? null,
      description: skill.description ?? null,
    }));
  const privateSkillSlugs = privateSkills.map((skill) => skill.skill_slug);

  if (privateSkillSlugs.length > 0) {
    const formatBlocker = options?.formatPrivateSkillsBlocker ?? defaultPrivateSkillsBlocker;
    missing.push({
      field: 'skills',
      code: 'unsourced_private_skills',
      message: formatBlocker(privateSkillSlugs),
    });
  }

  return {
    publishable: missing.length === 0,
    checklist_missing: missing,
    private_skill_slugs: privateSkillSlugs,
    private_skills: privateSkills,
    blockers: missing.map((item) => item.message),
  };
}

export function assertPersonaPublishable(
  input: {
    mission: PersonaMission | null;
    skills: Array<{
      skill_id?: string;
      skill_slug: string;
      origin?: 'official' | 'user' | null;
      name?: string | null;
      description?: string | null;
    }>;
    soul: PersonaSoul | null;
  },
  options?: PersonaPublishReadinessHostOptions,
): PersonaPublishReadiness {
  const readiness = evaluatePersonaPublishReadiness(input, options);
  if (!readiness.publishable) {
    const primary = readiness.checklist_missing[0];
    throw new PersonaError(
      'persona_not_publishable',
      primary?.message ?? 'Persona is not ready to publish.',
      400,
      {
        checklist_missing: readiness.checklist_missing,
        private_skill_slugs: readiness.private_skill_slugs,
        private_skills: readiness.private_skills,
        blockers: readiness.blockers,
      },
    );
  }
  return readiness;
}

export function formatReadinessSummary(
  apps: Array<{
    app_slug: string;
    connection_mode: PersonaConnectionMode;
    desired_connection_mode: PersonaConnectionMode;
    connect_ready: boolean;
  }>,
  options?: PersonaReadinessSummaryHostOptions,
): string {
  if (apps.length === 0) {
    return 'This persona does not declare any app access.';
  }
  const total = apps.length;
  const connectReadyCount = apps.filter((app) => app.connect_ready).length;
  const nativeOnlyCount = total - connectReadyCount;

  if (options?.formatReadinessSummary) {
    return options.formatReadinessSummary({ total, connectReadyCount, nativeOnlyCount });
  }

  if (connectReadyCount === total) {
    return total === 1
      ? 'This host supports this app as a managed connection.'
      : `This host supports all ${total} apps as managed connections.`;
  }
  if (connectReadyCount === 0) {
    return total === 1
      ? 'This app will need a native plugin or bring-your-own MCP endpoint.'
      : `All ${total} apps will need a native plugin or bring-your-own MCP endpoint.`;
  }
  const nativePhrase =
    nativeOnlyCount === 1
      ? '1 other app will need a native plugin or bring-your-own MCP endpoint.'
      : `${nativeOnlyCount} apps will need a native plugin or bring-your-own MCP endpoint.`;
  return `This host supports ${connectReadyCount} of these ${total} apps as managed connections, and ${nativePhrase}`;
}

export function buildPersonaAppSetupInstructions<TConnectVia extends string = PersonaAppConnectVia>(
  apps: Array<{
    app_slug: string;
    relation: PersonaAppRelation;
    connection_mode: PersonaConnectionMode;
    connectable?: boolean;
    connect_ready: boolean;
  }>,
  options?: PersonaAppSetupHostOptions<TConnectVia>,
): PersonaAppSetupInstruction<TConnectVia | 'native_or_vendor'>[] {
  const managedVia = (options?.managedConnectVia ?? 'managed') as TConnectVia;
  return apps.map((app) => {
    const connectable = app.connectable ?? app.connect_ready;
    const connect_via: TConnectVia | 'native_or_vendor' = connectable
      ? managedVia
      : 'native_or_vendor';
    const instruction = options?.formatAppSetupInstruction
      ? options.formatAppSetupInstruction({
          app_slug: app.app_slug,
          relation: app.relation,
          connection_mode: app.connection_mode,
          connectable,
        })
      : connectable
        ? `Offer to connect ${app.app_slug} through your host's managed connection flow.`
        : `Connect ${app.app_slug} via a native plugin, a bring-your-own MCP endpoint, or the vendor's own route.`;
    return {
      app_slug: app.app_slug,
      relation: app.relation,
      connection_mode: app.connection_mode,
      connectable,
      connect_via,
      instruction,
    };
  });
}

export function buildPersonaInstallInstructions(
  personaName: string,
  apps: Array<{
    app_slug: string;
    relation: PersonaAppRelation;
    connection_mode: PersonaConnectionMode;
    connectable?: boolean;
    connect_ready: boolean;
  }>,
  options?: PersonaInstallHostOptions,
): string {
  const cadenceNote = 'Set cadence directly with the user — personas do not define a schedule.';
  if (apps.length === 0) {
    return `Persona "${personaName}" skills are installed. ${cadenceNote}`;
  }
  const managedApps = apps.filter((a) => a.connectable ?? a.connect_ready).map((a) => a.app_slug);
  const externalApps = apps
    .filter((a) => !(a.connectable ?? a.connect_ready))
    .map((a) => a.app_slug);

  if (options?.formatInstallInstructions) {
    return options.formatInstallInstructions({
      personaName,
      managedApps,
      externalApps,
      cadenceNote,
    });
  }

  const parts: string[] = [
    `Persona "${personaName}" skills are installed. Referenced apps are not automatically connected or granted.`,
  ];
  if (managedApps.length > 0) {
    parts.push(`Offer to connect ${managedApps.join(', ')} through your host's managed flow.`);
  }
  if (externalApps.length > 0) {
    parts.push(
      `For ${externalApps.join(', ')}, configure a native plugin, bring-your-own MCP endpoint, or the vendor's own route.`,
    );
  }
  parts.push(cadenceNote);
  return parts.join(' ');
}
