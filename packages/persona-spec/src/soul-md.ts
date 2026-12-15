import { parse as parseYaml } from 'yaml';
import { parsePersonaKnowledgePin, type PersonaKnowledgePin } from './knowledge.js';
import { knowledgeReferenceSection } from './knowledge-reference.js';
import {
  PERSONA_APP_RELATIONS,
  PERSONA_SPEC_VERSION,
  PersonaError,
  canonicalizePersonaStatus,
  type PersonaAppRelation,
  type PersonaMission,
  type PersonaSoul,
  type PersonaSoulSkillStep,
  type PersonaSpecVersion,
  type PersonaVersionAppRecord,
  type PersonaVersionSkillRecord,
} from './types.js';

export interface RenderPersonaSoulInput {
  /** Optional spec version emitted in YAML frontmatter (omitted when undefined for backwards-compatible rendering). */
  spec_version?: PersonaSpecVersion | string;
  slug: string;
  name: string;
  description?: string | null;
  status?: string;
  revision?: number | null;
  sha256?: string | null;
  published_at?: string | null;
  mission: PersonaMission;
  soul: PersonaSoul | null;
  skills: Array<Pick<PersonaVersionSkillRecord, 'skill_slug' | 'reason' | 'name' | 'description'>>;
  apps: Array<Pick<PersonaVersionAppRecord, 'app_slug' | 'relation' | 'connectable' | 'note'>>;
  /**
   * Optional pin to KNOWLEDGE.md. Omitted unless the caller sets it, so existing
   * soul.md renders stay unchanged. Older parsers ignore this block.
   */
  knowledge?: PersonaKnowledgePin;
}

export interface RenderPersonaSoulOptions {
  /** Label used for connectable apps in the rendered `## Apps` list (default `'managed connection'`). */
  connectableRouteLabel?: string;
  /** Label used for non-connectable apps in the rendered `## Apps` list (default `'native plugin or vendor route'`). */
  externalRouteLabel?: string;
  /**
   * When true, emit explicit `### Summary` and `### Instructions` subheadings under
   * `## Soul & Instructions` for unambiguous round-tripping.
   * Opt-in (defaults to `false`) so legacy/hosted exports stay byte-for-byte unchanged.
   */
  explicitSoulSubheadings?: boolean;
}

export interface ParsedPersonaSoulSkill {
  skill_slug: string;
  name: string | null;
  description: string | null;
  reason: string | null;
}

export interface ParsedPersonaSoulApp {
  app_slug: string;
  relation: PersonaAppRelation;
  connectable: boolean;
  note: string | null;
}

export interface ParsedPersonaSoul {
  spec_version?: string;
  slug: string;
  name: string;
  description: string | null;
  status?: string;
  revision: number | null;
  sha256: string | null;
  published_at: string | null;
  mission: PersonaMission;
  soul: PersonaSoul | null;
  skills: ParsedPersonaSoulSkill[];
  apps: ParsedPersonaSoulApp[];
  /** Present only when soul.md frontmatter includes a knowledge pin. */
  knowledge?: PersonaKnowledgePin;
}

function yamlQuote(value: string): string {
  return JSON.stringify(value);
}

/**
 * Render a persona version as a portable `soul.md` markdown document containing
 * YAML frontmatter, mission, soul/instructions, skills, and app references.
 * Personas intentionally do not define a schedule; agents set cadence with the user.
 */
export function renderPersonaSoulMarkdown(
  input: RenderPersonaSoulInput,
  options?: RenderPersonaSoulOptions,
): string {
  const connectableRoute = options?.connectableRouteLabel ?? 'managed connection';
  const externalRoute = options?.externalRouteLabel ?? 'native plugin or vendor route';
  const explicitSoulSubheadings = options?.explicitSoulSubheadings === true;

  const lines: string[] = ['---'];
  if (input.spec_version) {
    lines.push(`spec_version: ${yamlQuote(input.spec_version)}`);
  }
  lines.push(`name: ${yamlQuote(input.name)}`);
  lines.push(`slug: ${yamlQuote(input.slug)}`);
  if (typeof input.revision === 'number') {
    lines.push(`revision: ${input.revision}`);
  }
  if (input.status) {
    lines.push(`status: ${canonicalizePersonaStatus(input.status) ?? input.status}`);
  }
  if (input.sha256) {
    lines.push(`sha256: ${input.sha256}`);
  }
  if (input.published_at) {
    lines.push(`published_at: ${yamlQuote(input.published_at)}`);
  }
  if (input.skills.length > 0) {
    lines.push('skills:');
    for (const skill of input.skills) {
      lines.push(`  - ${skill.skill_slug}`);
    }
  }
  if (input.apps.length > 0) {
    lines.push('apps:');
    for (const app of input.apps) {
      lines.push(`  - slug: ${app.app_slug}`);
      lines.push(`    relation: ${app.relation}`);
      lines.push(`    connectable: ${app.connectable ? 'true' : 'false'}`);
    }
  }
  if (input.knowledge) {
    lines.push('knowledge:');
    lines.push(`  index: ${yamlQuote(input.knowledge.index)}`);
    if (typeof input.knowledge.entries === 'number') {
      lines.push(`  entries: ${input.knowledge.entries}`);
    }
    if (input.knowledge.sha256) {
      lines.push(`  sha256: ${yamlQuote(input.knowledge.sha256)}`);
    }
  }
  lines.push('---', '');

  lines.push(`# ${input.name}`, '');
  if (input.description?.trim()) {
    lines.push(input.description.trim(), '');
  }

  lines.push('## Mission', '');
  lines.push(input.mission.goal.trim(), '');
  if (input.mission.audience?.trim()) {
    lines.push(`**Who it's for:** ${input.mission.audience.trim()}`, '');
  }
  if (input.mission.context?.trim()) {
    lines.push(`**Context:** ${input.mission.context.trim()}`, '');
  }
  if (input.mission.success_criteria && input.mission.success_criteria.length > 0) {
    lines.push('### Outcomes', '');
    for (const item of input.mission.success_criteria) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }
  if (input.mission.constraints && input.mission.constraints.length > 0) {
    lines.push('### Constraints', '');
    for (const item of input.mission.constraints) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  lines.push('## Soul & Instructions', '');
  const soul = input.soul;
  if (soul?.summary?.trim()) {
    if (explicitSoulSubheadings) {
      lines.push('### Summary', '');
    }
    lines.push(soul.summary.trim(), '');
  }
  if (soul?.instructions?.trim()) {
    if (explicitSoulSubheadings) {
      lines.push('### Instructions', '');
    }
    lines.push(soul.instructions.trim(), '');
  }
  if (soul?.objectives && soul.objectives.length > 0) {
    lines.push('### Objectives', '');
    for (const item of soul.objectives) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }
  if (soul?.skill_orchestration && soul.skill_orchestration.length > 0) {
    lines.push('### Skill orchestration', '');
    const ordered = [...soul.skill_orchestration].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    for (const step of ordered) {
      const appsPart = step.apps && step.apps.length > 0 ? ` (apps: ${step.apps.join(', ')})` : '';
      lines.push(`- \`${step.skill_slug}\` — ${step.when}${appsPart}`);
    }
    lines.push('');
  }
  if (soul?.guardrails && soul.guardrails.length > 0) {
    lines.push('### Guardrails', '');
    for (const item of soul.guardrails) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }
  if (soul?.required_inputs && soul.required_inputs.length > 0) {
    lines.push('### Required inputs', '');
    for (const item of soul.required_inputs) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }
  if (soul?.output_standard?.trim()) {
    lines.push(`**Output standard:** ${soul.output_standard.trim()}`, '');
  }
  if (soul?.routines && soul.routines.length > 0) {
    lines.push('### Workflows', '');
    for (const item of soul.routines) {
      lines.push(`- ${item}`);
    }
    lines.push('');
  }

  lines.push('## Skills', '');
  if (input.skills.length === 0) {
    lines.push('_None attached._', '');
  } else {
    for (const skill of input.skills) {
      const label = skill.name?.trim()
        ? `${skill.name.trim()} (\`${skill.skill_slug}\`)`
        : `\`${skill.skill_slug}\``;
      const reason = skill.reason?.trim()
        ? ` — ${skill.reason.trim()}`
        : skill.description?.trim()
          ? ` — ${skill.description.trim()}`
          : '';
      lines.push(`- ${label}${reason}`);
    }
    lines.push('');
  }

  lines.push('## Apps', '');
  if (input.apps.length === 0) {
    lines.push('_No apps referenced._', '');
  } else {
    for (const app of input.apps) {
      const route = app.connectable ? connectableRoute : externalRoute;
      const note = app.note?.trim() ? ` — ${app.note.trim()}` : '';
      lines.push(`- \`${app.app_slug}\` (${app.relation}, ${route})${note}`);
    }
    lines.push('');
  }

  if (input.knowledge) {
    lines.push(knowledgeReferenceSection().trimEnd(), '');
  }

  return lines.join('\n').trimEnd() + '\n';
}

const APP_RELATION_SET = new Set<string>(PERSONA_APP_RELATIONS);

function splitFrontmatter(raw: string): { frontmatter: Record<string, unknown>; body: string } {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    throw new PersonaError(
      'invalid_soul_md',
      'soul.md must start with a YAML frontmatter block delimited by "---".',
      400,
    );
  }
  const endMatch = /\n---[ \t]*(?:\n|$)/.exec(normalized.slice(4));
  if (!endMatch) {
    throw new PersonaError(
      'invalid_soul_md',
      'soul.md frontmatter is missing a closing "---" delimiter.',
      400,
    );
  }
  const fmRaw = normalized.slice(4, 4 + endMatch.index);
  const body = normalized.slice(4 + endMatch.index + endMatch[0].length);
  let parsed: unknown;
  try {
    parsed = parseYaml(fmRaw);
  } catch (err) {
    throw new PersonaError(
      'invalid_soul_md',
      `Failed to parse soul.md YAML frontmatter: ${err instanceof Error ? err.message : String(err)}`,
      400,
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PersonaError('invalid_soul_md', 'soul.md YAML frontmatter must be a mapping.', 400);
  }
  return { frontmatter: parsed as Record<string, unknown>, body };
}

function splitParagraphs(block: string): string[] {
  return block
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function parseBulletItems(block: string): string[] {
  const items: string[] = [];
  for (const rawLine of block.split('\n')) {
    const match = /^\s*[-*]\s+(.+)$/.exec(rawLine);
    if (match?.[1]) {
      items.push(match[1].trim());
    }
  }
  return items;
}

interface MarkdownSections {
  preamble: string;
  sections: Map<string, string>;
}

function splitSections(body: string, level: 2 | 3): MarkdownSections {
  const prefix = level === 2 ? '## ' : '### ';
  const lines = body.split('\n');
  const preambleLines: string[] = [];
  const sections = new Map<string, string>();
  let currentHeading: string | null = null;
  let currentLines: string[] = [];

  const flush = () => {
    if (currentHeading !== null) {
      sections.set(currentHeading, currentLines.join('\n').trim());
    }
  };

  for (const line of lines) {
    if (line.startsWith(prefix) && !line.startsWith(prefix + '#')) {
      flush();
      currentHeading = line.slice(prefix.length).trim().toLowerCase();
      currentLines = [];
    } else if (currentHeading === null) {
      preambleLines.push(line);
    } else {
      currentLines.push(line);
    }
  }
  flush();

  return { preamble: preambleLines.join('\n').trim(), sections };
}

function parseHeaderAndDescription(preamble: string): {
  headingName: string | null;
  description: string | null;
} {
  const lines = preamble.split('\n');
  let headingName: string | null = null;
  const restLines: string[] = [];

  for (const line of lines) {
    if (headingName === null && /^#\s+/.test(line)) {
      headingName = line.replace(/^#\s+/, '').trim();
    } else {
      restLines.push(line);
    }
  }

  const description = restLines.join('\n').trim() || null;
  return { headingName, description };
}

function parseMissionSection(content: string): PersonaMission {
  const { preamble, sections } = splitSections(content, 3);
  const paragraphs = splitParagraphs(preamble);
  const goalParagraphs: string[] = [];
  let audience: string | undefined;
  let context: string | undefined;

  for (const paragraph of paragraphs) {
    const audienceMatch = /^\*\*Who it's for:\*\*\s*([\s\S]+)$/i.exec(paragraph);
    if (audienceMatch?.[1]) {
      audience = audienceMatch[1].trim();
      continue;
    }
    const contextMatch = /^\*\*Context:\*\*\s*([\s\S]+)$/i.exec(paragraph);
    if (contextMatch?.[1]) {
      context = contextMatch[1].trim();
      continue;
    }
    goalParagraphs.push(paragraph);
  }

  const mission: PersonaMission = {
    goal: goalParagraphs.join('\n\n').trim(),
  };
  if (audience) {
    mission.audience = audience;
  }
  if (context) {
    mission.context = context;
  }

  const outcomesBlock = sections.get('outcomes');
  if (outcomesBlock) {
    const outcomes = parseBulletItems(outcomesBlock);
    if (outcomes.length > 0) {
      mission.success_criteria = outcomes;
    }
  }
  const constraintsBlock = sections.get('constraints');
  if (constraintsBlock) {
    const constraints = parseBulletItems(constraintsBlock);
    if (constraints.length > 0) {
      mission.constraints = constraints;
    }
  }

  return mission;
}

function parseSkillOrchestrationItem(raw: string, index: number): PersonaSoulSkillStep | null {
  // Format: `slug` — when (apps: a, b)
  const match = /^`([^`]+)`\s+[—-]\s+(.+)$/.exec(raw);
  if (!match?.[1] || !match[2]) {
    return null;
  }
  const skill_slug = match[1].trim();
  let whenPart = match[2].trim();
  let apps: string[] | undefined;

  const appsMatch = /\s+\(apps:\s*([^)]+)\)\s*$/i.exec(whenPart);
  if (appsMatch?.[1]) {
    const parsedApps = appsMatch[1]
      .split(',')
      .map((a) => a.trim())
      .filter((a) => a.length > 0);
    if (parsedApps.length > 0) {
      apps = parsedApps;
    }
    whenPart = whenPart.slice(0, appsMatch.index).trim();
  }

  const step: PersonaSoulSkillStep = {
    skill_slug,
    when: whenPart,
    order: index,
  };
  if (apps) {
    step.apps = apps;
  }
  return step;
}

function parseSoulSection(content: string): PersonaSoul | null {
  const { preamble, sections } = splitSections(content, 3);
  const soul: PersonaSoul = {};

  // Check for **Output standard:** in preamble or trailing inside sections
  const extractOutputStandard = (text: string): { remaining: string; outputStandard?: string } => {
    const paragraphs = splitParagraphs(text);
    const kept: string[] = [];
    let outputStandard: string | undefined;
    for (const p of paragraphs) {
      const m = /^\*\*Output standard:\*\*\s*([\s\S]+)$/i.exec(p);
      if (m?.[1]) {
        outputStandard = m[1].trim();
      } else {
        kept.push(p);
      }
    }
    return { remaining: kept.join('\n\n'), outputStandard };
  };

  const preambleResult = extractOutputStandard(preamble);
  if (preambleResult.outputStandard) {
    soul.output_standard = preambleResult.outputStandard;
  }

  const summarySection = sections.get('summary');
  const instructionsSection = sections.get('instructions');
  if (summarySection !== undefined || instructionsSection !== undefined) {
    if (summarySection !== undefined) {
      const { remaining, outputStandard } = extractOutputStandard(summarySection);
      if (outputStandard && !soul.output_standard) {
        soul.output_standard = outputStandard;
      }
      if (remaining.trim()) {
        soul.summary = remaining.trim();
      }
    }
    if (instructionsSection !== undefined) {
      const { remaining, outputStandard } = extractOutputStandard(instructionsSection);
      if (outputStandard && !soul.output_standard) {
        soul.output_standard = outputStandard;
      }
      if (remaining.trim()) {
        soul.instructions = remaining.trim();
      }
    }
  } else {
    const bodyParagraphs = splitParagraphs(preambleResult.remaining);
    if (bodyParagraphs.length === 1 && bodyParagraphs[0]) {
      soul.summary = bodyParagraphs[0];
    } else if (bodyParagraphs.length >= 2 && bodyParagraphs[0]) {
      soul.summary = bodyParagraphs[0];
      soul.instructions = bodyParagraphs.slice(1).join('\n\n');
    }
  }

  const readListSection = (key: string): string[] | undefined => {
    const raw = sections.get(key);
    if (!raw) {
      return undefined;
    }
    const { remaining, outputStandard } = extractOutputStandard(raw);
    if (outputStandard && !soul.output_standard) {
      soul.output_standard = outputStandard;
    }
    const items = parseBulletItems(remaining);
    return items.length > 0 ? items : undefined;
  };

  const objectives = readListSection('objectives');
  if (objectives) {
    soul.objectives = objectives;
  }

  const orchestrationRaw = readListSection('skill orchestration');
  if (orchestrationRaw) {
    const steps: PersonaSoulSkillStep[] = [];
    orchestrationRaw.forEach((item, idx) => {
      const parsed = parseSkillOrchestrationItem(item, idx);
      if (parsed) {
        steps.push(parsed);
      }
    });
    if (steps.length > 0) {
      soul.skill_orchestration = steps;
    }
  }

  const guardrails = readListSection('guardrails');
  if (guardrails) {
    soul.guardrails = guardrails;
  }

  const requiredInputs = readListSection('required inputs');
  if (requiredInputs) {
    soul.required_inputs = requiredInputs;
  }

  const routines = readListSection('workflows') ?? readListSection('routines');
  if (routines) {
    soul.routines = routines;
  }

  return Object.keys(soul).length > 0 ? soul : null;
}

function parseSkillsSection(
  frontmatterSkills: unknown,
  sectionContent: string | undefined,
): ParsedPersonaSoulSkill[] {
  const bySlug = new Map<string, ParsedPersonaSoulSkill>();

  if (Array.isArray(frontmatterSkills)) {
    for (const entry of frontmatterSkills) {
      const slug =
        typeof entry === 'string'
          ? entry.trim()
          : entry &&
              typeof entry === 'object' &&
              typeof (entry as Record<string, unknown>).slug === 'string'
            ? ((entry as Record<string, unknown>).slug as string).trim()
            : '';
      if (slug && !bySlug.has(slug)) {
        bySlug.set(slug, { skill_slug: slug, name: null, description: null, reason: null });
      }
    }
  }

  if (sectionContent) {
    for (const item of parseBulletItems(sectionContent)) {
      // Format 1: Name (`slug`) — reason
      const namedMatch = /^(.+?)\s*\(`([^`]+)`\)(?:\s+[—-]\s+(.+))?$/.exec(item);
      if (namedMatch?.[1] && namedMatch[2]) {
        const slug = namedMatch[2].trim();
        const existing = bySlug.get(slug);
        const record: ParsedPersonaSoulSkill = {
          skill_slug: slug,
          name: namedMatch[1].trim(),
          description: existing?.description ?? null,
          reason: namedMatch[3]?.trim() ?? existing?.reason ?? null,
        };
        bySlug.set(slug, record);
        continue;
      }
      // Format 2: `slug` — reason
      const slugMatch = /^`([^`]+)`(?:\s+[—-]\s+(.+))?$/.exec(item);
      if (slugMatch?.[1]) {
        const slug = slugMatch[1].trim();
        const existing = bySlug.get(slug);
        bySlug.set(slug, {
          skill_slug: slug,
          name: existing?.name ?? null,
          description: existing?.description ?? null,
          reason: slugMatch[2]?.trim() ?? existing?.reason ?? null,
        });
      }
    }
  }

  return [...bySlug.values()];
}

function parseAppsSection(
  frontmatterApps: unknown,
  sectionContent: string | undefined,
): ParsedPersonaSoulApp[] {
  const bySlug = new Map<string, ParsedPersonaSoulApp>();

  if (Array.isArray(frontmatterApps)) {
    for (const entry of frontmatterApps) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      const raw = entry as Record<string, unknown>;
      const slug = typeof raw.slug === 'string' ? raw.slug.trim() : '';
      if (!slug) {
        continue;
      }
      const relationRaw = typeof raw.relation === 'string' ? raw.relation.trim() : 'works_with';
      const relation: PersonaAppRelation = APP_RELATION_SET.has(relationRaw)
        ? (relationRaw as PersonaAppRelation)
        : 'works_with';
      const connectable = Boolean(raw.connectable);
      bySlug.set(slug, {
        app_slug: slug,
        relation,
        connectable,
        note: typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : null,
      });
    }
  }

  if (sectionContent) {
    for (const item of parseBulletItems(sectionContent)) {
      // Format: `slug` (relation, route) — note
      const match = /^`([^`]+)`\s*\(([^,)]+)(?:,\s*([^)]+))?\)(?:\s+[—-]\s+(.+))?$/.exec(item);
      if (!match?.[1]) {
        continue;
      }
      const slug = match[1].trim();
      const existing = bySlug.get(slug);
      const relRaw = match[2]?.trim() ?? existing?.relation ?? 'works_with';
      const relation: PersonaAppRelation = APP_RELATION_SET.has(relRaw)
        ? (relRaw as PersonaAppRelation)
        : (existing?.relation ?? 'works_with');
      const routeText = match[3]?.trim().toLowerCase() ?? '';
      const inferredConnectable =
        existing !== undefined
          ? existing.connectable
          : routeText.includes('connectable') || routeText.includes('managed');
      const note = match[4]?.trim() ?? existing?.note ?? null;
      bySlug.set(slug, {
        app_slug: slug,
        relation,
        connectable: inferredConnectable,
        note,
      });
    }
  }

  return [...bySlug.values()];
}

/**
 * Parse a portable `soul.md` document back into structured Persona Spec v0 data.
 * Round-trips with `renderPersonaSoulMarkdown`.
 */
export function parsePersonaSoulMarkdown(markdown: string): ParsedPersonaSoul {
  const { frontmatter, body } = splitFrontmatter(markdown);
  const { preamble, sections } = splitSections(body, 2);
  const { headingName, description } = parseHeaderAndDescription(preamble);

  const name =
    typeof frontmatter.name === 'string' && frontmatter.name.trim()
      ? frontmatter.name.trim()
      : (headingName ?? '');
  const slug = typeof frontmatter.slug === 'string' ? frontmatter.slug.trim() : '';

  if (!name) {
    throw new PersonaError(
      'invalid_soul_md',
      'soul.md is missing a persona name (in frontmatter "name" or top-level "# Heading").',
      400,
    );
  }
  if (!slug) {
    throw new PersonaError(
      'invalid_soul_md',
      'soul.md is missing a persona slug in YAML frontmatter.',
      400,
    );
  }

  const spec_version =
    typeof frontmatter.spec_version === 'string' && frontmatter.spec_version.trim()
      ? frontmatter.spec_version.trim()
      : typeof frontmatter.spec_version === 'number'
        ? String(frontmatter.spec_version)
        : undefined;

  const revision =
    typeof frontmatter.revision === 'number' && Number.isFinite(frontmatter.revision)
      ? frontmatter.revision
      : null;
  const rawStatus =
    typeof frontmatter.status === 'string' && frontmatter.status.trim()
      ? frontmatter.status.trim()
      : undefined;
  const status = rawStatus ? (canonicalizePersonaStatus(rawStatus) ?? rawStatus) : undefined;
  const sha256 =
    typeof frontmatter.sha256 === 'string' && frontmatter.sha256.trim()
      ? frontmatter.sha256.trim()
      : null;
  const published_at =
    typeof frontmatter.published_at === 'string' && frontmatter.published_at.trim()
      ? frontmatter.published_at.trim()
      : null;

  const missionContent = sections.get('mission') ?? '';
  const mission = parseMissionSection(missionContent);

  const soulContent = sections.get('soul & instructions') ?? sections.get('soul') ?? '';
  const soul = soulContent ? parseSoulSection(soulContent) : null;

  const skills = parseSkillsSection(frontmatter.skills, sections.get('skills'));
  const apps = parseAppsSection(frontmatter.apps, sections.get('apps'));
  const knowledge = parsePersonaKnowledgePin(frontmatter.knowledge);

  return {
    ...(spec_version ? { spec_version } : {}),
    slug,
    name,
    description,
    ...(status ? { status } : {}),
    revision,
    sha256,
    published_at,
    mission,
    soul,
    skills,
    apps,
    ...(knowledge ? { knowledge } : {}),
  };
}

const KNOWLEDGE_HEADING = /^## Knowledge\s*$/m;

function frontmatterHasKnowledge(markdown: string): boolean {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match?.[1]) {
    return false;
  }
  return /^knowledge\s*:/m.test(match[1]);
}

/** True when soul.md names KNOWLEDGE.md in frontmatter or has the Knowledge section. */
export function soulHasKnowledgeReference(markdown: string): boolean {
  return frontmatterHasKnowledge(markdown) || KNOWLEDGE_HEADING.test(markdown);
}

export interface SoulKnowledgeLinkIssue {
  severity: 'warning';
  code: 'knowledge_unlinked' | 'knowledge_link_dangling';
  message: string;
}

/**
 * Warn when KNOWLEDGE.md and the soul reference are out of step.
 * A persona with neither stays clean.
 */
export function validateSoulKnowledgeLink(input: {
  soulMarkdown?: string | null;
  hasKnowledgeIndex: boolean;
}): SoulKnowledgeLinkIssue[] {
  const referenced = Boolean(input.soulMarkdown && soulHasKnowledgeReference(input.soulMarkdown));
  if (input.hasKnowledgeIndex && !referenced) {
    return [
      {
        severity: 'warning',
        code: 'knowledge_unlinked',
        message: 'KNOWLEDGE.md exists but SOUL.md does not reference it.',
      },
    ];
  }
  if (!input.hasKnowledgeIndex && referenced) {
    return [
      {
        severity: 'warning',
        code: 'knowledge_link_dangling',
        message: 'SOUL.md references KNOWLEDGE.md but that index is not part of this persona.',
      },
    ];
  }
  return [];
}

/**
 * Insert the Knowledge frontmatter pin and section when a persona has knowledge.
 * A second call returns the same document. Personas with no knowledge are left unchanged.
 */
export function ensureSoulKnowledgeReference(
  markdown: string,
  knowledge?: PersonaKnowledgePin | null,
): string {
  if (!knowledge) {
    return markdown;
  }
  if (
    soulHasKnowledgeReference(markdown) &&
    frontmatterHasKnowledge(markdown) &&
    KNOWLEDGE_HEADING.test(markdown)
  ) {
    return markdown;
  }
  const parsed = parsePersonaSoulMarkdown(markdown);
  const pin = parsed.knowledge ?? knowledge;
  return renderPersonaSoulMarkdown({
    ...(parsed.spec_version ? { spec_version: parsed.spec_version } : {}),
    slug: parsed.slug,
    name: parsed.name,
    description: parsed.description,
    ...(parsed.status ? { status: parsed.status } : {}),
    revision: parsed.revision,
    sha256: parsed.sha256,
    published_at: parsed.published_at,
    mission: parsed.mission,
    soul: parsed.soul,
    skills: parsed.skills,
    apps: parsed.apps,
    knowledge: {
      index: pin.index || knowledge.index,
      ...(pin.entries !== undefined || knowledge.entries !== undefined
        ? { entries: pin.entries ?? knowledge.entries }
        : {}),
      ...(pin.sha256 || knowledge.sha256 ? { sha256: pin.sha256 ?? knowledge.sha256 } : {}),
    },
  });
}

export { PERSONA_SPEC_VERSION };
