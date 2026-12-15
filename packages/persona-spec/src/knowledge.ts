import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { canonicalJson, sha256Hex } from './hash.js';
import { PersonaError } from './types.js';

export const KNOWLEDGE_SPEC_VERSION = '0.1' as const;
export type KnowledgeSpecVersion = typeof KNOWLEDGE_SPEC_VERSION;

/**
 * Licence applied to published knowledge when the author does not set one.
 * An explicit `licence` value replaces it, including a stricter licence.
 */
export const KNOWLEDGE_DEFAULT_PUBLISHED_LICENCE = 'CC-BY-4.0' as const;

/** Rough injected-index budget. Estimator is `ceil(characters / 4)`, not a model tokenizer. */
export const KNOWLEDGE_INDEX_INJECTED_TOKEN_CAP = 1500;

/** Soft warning once the full index reaches this share of the injection cap. */
export const KNOWLEDGE_INDEX_NEAR_TOKEN_CAP_RATIO = 0.8;

/** True at 80% or more of the 1500-token injection cap, including once the cap is passed. */
export function knowledgeIndexNearTokenCap(estimatedTokens: number): boolean {
  return (
    estimatedTokens >= KNOWLEDGE_INDEX_INJECTED_TOKEN_CAP * KNOWLEDGE_INDEX_NEAR_TOKEN_CAP_RATIO
  );
}

export const KNOWLEDGE_ENTRY_TYPES = [
  'strategy',
  'framework',
  'heuristic',
  'policy',
  'fact',
  'research',
  'example',
  'observation',
] as const;
export type KnowledgeEntryType = (typeof KNOWLEDGE_ENTRY_TYPES)[number];

export const KNOWLEDGE_STATUSES = [
  'untested',
  'testing',
  'supported',
  'mixed',
  'refuted',
  'superseded',
] as const;
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number];

export const KNOWLEDGE_CONFIDENCE_LEVELS = ['low', 'medium', 'high'] as const;
export type KnowledgeConfidence = (typeof KNOWLEDGE_CONFIDENCE_LEVELS)[number];

export const KNOWLEDGE_VISIBILITIES = ['public', 'private'] as const;
export type KnowledgeVisibility = (typeof KNOWLEDGE_VISIBILITIES)[number];

export const KNOWLEDGE_SOURCE_USES = ['summarised', 'quoted', 'adapted', 'linked'] as const;
export type KnowledgeSourceUse = (typeof KNOWLEDGE_SOURCE_USES)[number];

export const KNOWLEDGE_EVIDENCE_KINDS = [
  'external',
  'experiment',
  'observation',
  'expert_judgement',
  'imported',
] as const;
export type KnowledgeEvidenceKind = (typeof KNOWLEDGE_EVIDENCE_KINDS)[number];

export const KNOWLEDGE_EVIDENCE_OUTCOMES = [
  'supports',
  'contradicts',
  'mixed',
  'inconclusive',
] as const;
export type KnowledgeEvidenceOutcome = (typeof KNOWLEDGE_EVIDENCE_OUTCOMES)[number];

export const KNOWLEDGE_EVIDENCE_BASES = ['external', 'own', 'external+own', 'imported'] as const;
export type KnowledgeEvidenceBasis = (typeof KNOWLEDGE_EVIDENCE_BASES)[number];

export const KNOWLEDGE_RELATION_KINDS = [
  'supports',
  'contradicts',
  'refines',
  'complements',
  'depends_on',
  'tested_by',
  'supersedes',
  'superseded_by',
] as const;
export type KnowledgeRelationKind = (typeof KNOWLEDGE_RELATION_KINDS)[number];

const ENTRY_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const KNOWN_ENTRY_KEYS = new Set([
  'knowledge_spec',
  'id',
  'title',
  'aliases',
  'type',
  'category',
  'tags',
  'summary',
  'description',
  'rationale',
  'applies_when',
  'avoid_when',
  'skills',
  'apps',
  'status',
  'confidence',
  'evidence_basis',
  'created',
  'updated',
  'reviewed',
  'review_by',
  'version',
  'visibility',
  'licence',
  'authors',
  'sources',
  'evidence',
  'related',
  'supersedes',
  'superseded_by',
  'refuted_reason',
  'forked_from',
]);

export interface PersonaKnowledgePin {
  index: string;
  entries?: number;
  sha256?: string;
}

export interface KnowledgeSource {
  title: string;
  use: KnowledgeSourceUse;
  url?: string;
  author?: string;
  publisher?: string;
  published?: string;
  accessed?: string;
  /** Source licence (SPDX or `unknown`). Not a default for the entry text. */
  licence?: string;
  extras?: Record<string, unknown>;
}

export interface KnowledgeEvidence {
  date: string;
  outcome: KnowledgeEvidenceOutcome;
  summary: string;
  kind?: KnowledgeEvidenceKind;
  ref?: string;
  extras?: Record<string, unknown>;
}

export interface KnowledgeRelation {
  id: string;
  rel: KnowledgeRelationKind;
}

export interface KnowledgeEntry {
  knowledge_spec: KnowledgeSpecVersion;
  id: string;
  title: string;
  type: KnowledgeEntryType;
  category: string;
  summary: string;
  status: KnowledgeStatus;
  confidence: KnowledgeConfidence;
  created: string;
  updated: string;
  version: number;
  /** Missing frontmatter normalizes to `private`. Alias `published` normalizes to `public`. */
  visibility: KnowledgeVisibility;
  aliases?: string[];
  tags?: string[];
  description?: string;
  rationale?: string;
  applies_when?: string[];
  avoid_when?: string[];
  skills?: string[];
  apps?: string[];
  evidence_basis?: KnowledgeEvidenceBasis;
  reviewed?: string;
  review_by?: string;
  /**
   * Entry text licence. Public entries with this omitted receive
   * `KNOWLEDGE_DEFAULT_PUBLISHED_LICENCE`. An explicit value is an override.
   */
  licence?: string;
  authors?: string[];
  sources?: KnowledgeSource[];
  evidence?: KnowledgeEvidence[];
  related?: KnowledgeRelation[];
  supersedes?: string;
  superseded_by?: string;
  refuted_reason?: string;
  forked_from?: string;
  /** Keys this spec does not interpret, preserved for Obsidian round-trip. */
  extras: Record<string, unknown>;
  body: string;
}

export interface KnowledgeIndexItem {
  title: string;
  path: string;
  id: string;
  status: KnowledgeStatus;
  category: string;
  summary?: string;
  review_by?: string;
}

export interface KnowledgeIndex {
  knowledge_spec: KnowledgeSpecVersion;
  persona: string;
  title: string;
  updated: string;
  entries?: number;
  items: KnowledgeIndexItem[];
  extras: Record<string, unknown>;
  /** Original markdown, used when the index is under the injection cap. */
  source: string;
}

export interface KnowledgeValidationIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  entry_id?: string;
  path?: string;
}

export interface KnowledgePublishFinding {
  severity: 'error' | 'warning';
  code:
    | 'secret'
    | 'email'
    | 'phone'
    | 'injection'
    | 'business_info'
    | 'internal_url'
    | 'private_memory'
    | 'source_licence';
  message: string;
  path?: string;
}

export interface KnowledgeBundleFile {
  /** Path relative to the persona folder, using forward slashes. */
  path: string;
  markdown: string;
}

export interface KnowledgeBundleValidation {
  ok: boolean;
  issues: KnowledgeValidationIssue[];
  index: KnowledgeIndex;
  entries: KnowledgeEntry[];
  estimated_tokens: number;
  injected_token_cap: number;
}

export function estimateKnowledgeTokens(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  return Math.ceil(text.length / 4);
}

function frontmatterParseError(
  err: unknown,
  fmRaw: string,
  code: string,
  label: string,
): PersonaError {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const summary = rawMessage.split('\n')[0]?.trim() || 'invalid YAML';
  const lineMatch = /\bline (\d+)\b/i.exec(summary);
  const line = lineMatch ? Number(lineMatch[1]) : undefined;
  const sourceLine =
    line !== undefined && Number.isInteger(line) && line >= 1
      ? fmRaw.split('\n')[line - 1]
      : undefined;
  const field = sourceLine ? /^[\t ]*([A-Za-z0-9_-]+)\s*:/.exec(sourceLine)?.[1] : undefined;
  const where = [field ? `field "${field}"` : null, line ? `line ${line}` : null]
    .filter((part): part is string => Boolean(part))
    .join(', ');
  const quoteHint =
    field && (sourceLine?.includes(': ') ?? false)
      ? ` Quote the ${field} value if it contains ": " (for example ${field}: "text: more text").`
      : ' Quote any value that contains ": ".';
  return new PersonaError(
    code,
    `Failed to parse ${label} YAML frontmatter${where ? ` (${where})` : ''}: ${summary}.${quoteHint}`,
    400,
    {
      ...(field ? { field } : {}),
      ...(line ? { line } : {}),
    },
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
  );
}

function splitFrontmatter(
  raw: string,
  code: string,
  label: string,
): { frontmatter: Record<string, unknown>; body: string } {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    throw new PersonaError(
      code,
      `${label} must start with a YAML frontmatter block delimited by "---".`,
      400,
    );
  }
  const endMatch = /\n---[ \t]*(?:\n|$)/.exec(normalized.slice(4));
  if (!endMatch) {
    throw new PersonaError(code, `${label} frontmatter is missing a closing "---" delimiter.`, 400);
  }
  const fmRaw = normalized.slice(4, 4 + endMatch.index);
  const body = normalized.slice(4 + endMatch.index + endMatch[0].length);
  let parsed: unknown;
  try {
    parsed = parseYaml(fmRaw);
  } catch (err) {
    throw frontmatterParseError(err, fmRaw, code, label);
  }
  if (!isRecord(parsed)) {
    throw new PersonaError(code, `${label} YAML frontmatter must be a mapping.`, 400);
  }
  return { frontmatter: parsed, body };
}

function asDateString(value: unknown, field: string, code: string): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, '0');
    const day = String(value.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!ISO_DATE_PATTERN.test(trimmed) || !isRealIsoDate(trimmed)) {
      throw new PersonaError(code, `${field} must be a real ISO date (YYYY-MM-DD).`, 400);
    }
    return trimmed;
  }
  throw new PersonaError(code, `${field} must be a real ISO date (YYYY-MM-DD).`, 400);
}

function isRealIsoDate(value: string): boolean {
  const [yearRaw, monthRaw, dayRaw] = value.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function asNonEmptyString(value: unknown, field: string, code: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new PersonaError(code, `${field} must be a non-empty string.`, 400);
  }
  return value.trim();
}

function asStringList(value: unknown, field: string, code: string): string[] | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  const items = Array.isArray(value) ? value : [value];
  return items.map((item, index) => {
    if (typeof item !== 'string' || item.trim().length === 0) {
      throw new PersonaError(code, `${field}[${index}] must be a non-empty string.`, 400);
    }
    return item.trim();
  });
}

function asEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
  code: string,
): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new PersonaError(code, `${field} must be one of: ${allowed.join(', ')}.`, 400);
  }
  return value as T;
}

function normalizeBody(body: string): string {
  const normalized = body
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/^\n+/, '');
  const lines = normalized.split('\n').map((line) => line.replace(/[ \t]+$/g, ''));
  const trimmed = lines.join('\n').replace(/\n+$/g, '');
  return trimmed.length > 0 ? `${trimmed}\n` : '';
}

function specVersionOf(value: unknown, code: string, label: string): KnowledgeSpecVersion {
  const text =
    typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : typeof value === 'string'
        ? value.trim()
        : '';
  if (text !== KNOWLEDGE_SPEC_VERSION) {
    throw new PersonaError(
      code,
      `${label} knowledge_spec must be "${KNOWLEDGE_SPEC_VERSION}".`,
      400,
    );
  }
  return KNOWLEDGE_SPEC_VERSION;
}

function parseSource(value: unknown, index: number): KnowledgeSource {
  if (!isRecord(value)) {
    throw new PersonaError('invalid_knowledge_entry', `sources[${index}] must be a mapping.`, 400);
  }
  const known = new Set([
    'title',
    'url',
    'author',
    'publisher',
    'published',
    'accessed',
    'licence',
    'use',
  ]);
  const extras: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!known.has(key)) {
      extras[key] =
        item instanceof Date
          ? asDateString(item, `sources[${index}].${key}`, 'invalid_knowledge_entry')
          : item;
    }
  }
  const source: KnowledgeSource = {
    title: asNonEmptyString(value.title, `sources[${index}].title`, 'invalid_knowledge_entry'),
    use: asEnum(
      value.use,
      KNOWLEDGE_SOURCE_USES,
      `sources[${index}].use`,
      'invalid_knowledge_entry',
    ),
  };
  if (value.url !== undefined) {
    source.url = asNonEmptyString(value.url, `sources[${index}].url`, 'invalid_knowledge_entry');
  }
  if (value.author !== undefined) {
    source.author = asNonEmptyString(
      value.author,
      `sources[${index}].author`,
      'invalid_knowledge_entry',
    );
  }
  if (value.publisher !== undefined) {
    source.publisher = asNonEmptyString(
      value.publisher,
      `sources[${index}].publisher`,
      'invalid_knowledge_entry',
    );
  }
  if (value.published !== undefined) {
    if (value.published instanceof Date) {
      source.published = asDateString(
        value.published,
        `sources[${index}].published`,
        'invalid_knowledge_entry',
      );
    } else if (typeof value.published === 'string' && value.published.trim()) {
      source.published = value.published.trim();
    } else {
      throw new PersonaError(
        'invalid_knowledge_entry',
        `sources[${index}].published must be a string.`,
        400,
      );
    }
  }
  if (value.accessed !== undefined) {
    source.accessed = asDateString(
      value.accessed,
      `sources[${index}].accessed`,
      'invalid_knowledge_entry',
    );
  }
  if (value.licence !== undefined) {
    source.licence = asNonEmptyString(
      value.licence,
      `sources[${index}].licence`,
      'invalid_knowledge_entry',
    );
  }
  if (Object.keys(extras).length > 0) {
    source.extras = extras;
  }
  return source;
}

function parseEvidence(value: unknown, index: number): KnowledgeEvidence {
  if (!isRecord(value)) {
    throw new PersonaError('invalid_knowledge_entry', `evidence[${index}] must be a mapping.`, 400);
  }
  const known = new Set(['date', 'kind', 'outcome', 'summary', 'ref']);
  const extras: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!known.has(key)) {
      extras[key] = item;
    }
  }
  const evidence: KnowledgeEvidence = {
    date: asDateString(value.date, `evidence[${index}].date`, 'invalid_knowledge_entry'),
    outcome: asEnum(
      value.outcome,
      KNOWLEDGE_EVIDENCE_OUTCOMES,
      `evidence[${index}].outcome`,
      'invalid_knowledge_entry',
    ),
    summary: asNonEmptyString(
      value.summary,
      `evidence[${index}].summary`,
      'invalid_knowledge_entry',
    ),
  };
  if (value.kind !== undefined) {
    evidence.kind = asEnum(
      value.kind,
      KNOWLEDGE_EVIDENCE_KINDS,
      `evidence[${index}].kind`,
      'invalid_knowledge_entry',
    );
  }
  if (value.ref !== undefined) {
    evidence.ref = asNonEmptyString(value.ref, `evidence[${index}].ref`, 'invalid_knowledge_entry');
  }
  if (Object.keys(extras).length > 0) {
    evidence.extras = extras;
  }
  return evidence;
}

function parseRelation(value: unknown, index: number): KnowledgeRelation {
  if (!isRecord(value)) {
    throw new PersonaError(
      'invalid_knowledge_entry',
      `related[${index}] must be a mapping with id and rel.`,
      400,
    );
  }
  return {
    id: asNonEmptyString(value.id, `related[${index}].id`, 'invalid_knowledge_entry'),
    rel: asEnum(
      value.rel,
      KNOWLEDGE_RELATION_KINDS,
      `related[${index}].rel`,
      'invalid_knowledge_entry',
    ),
  };
}

function parseObjectList<T>(
  value: unknown,
  field: string,
  parseItem: (item: unknown, index: number) => T,
): T[] | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new PersonaError('invalid_knowledge_entry', `${field} must be a list.`, 400);
  }
  return value.map((item, index) => parseItem(item, index));
}

function normalizeVisibility(value: unknown): KnowledgeVisibility {
  if (value === undefined || value === null || value === '') {
    return 'private';
  }
  if (value === 'published') {
    return 'public';
  }
  return asEnum(value, KNOWLEDGE_VISIBILITIES, 'visibility', 'invalid_knowledge_entry');
}

/**
 * Parse one knowledge entry from Markdown with YAML frontmatter.
 * Public entries with no licence receive CC-BY-4.0. An explicit licence is kept,
 * including a stricter one. Private entries are left unset.
 */
export function parseKnowledgeEntry(markdown: string): KnowledgeEntry {
  const { frontmatter, body } = splitFrontmatter(
    markdown,
    'invalid_knowledge_entry',
    'Knowledge entry',
  );
  const working: Record<string, unknown> = { ...frontmatter };

  if (working.summary === undefined && typeof working.description === 'string') {
    working.summary = working.description;
    delete working.description;
  }
  if (working.updated === undefined && working.modified !== undefined) {
    working.updated = working.modified;
    delete working.modified;
  }
  if (working.review_by === undefined && working.review_after !== undefined) {
    working.review_by = working.review_after;
    delete working.review_after;
  }

  const id = asNonEmptyString(working.id, 'id', 'invalid_knowledge_entry');
  if (!ENTRY_ID_PATTERN.test(id)) {
    throw new PersonaError(
      'invalid_knowledge_entry',
      'id must be a stable lowercase key such as content/refresh-before-writing-new.',
      400,
    );
  }

  const versionRaw = working.version;
  const version =
    typeof versionRaw === 'number'
      ? versionRaw
      : typeof versionRaw === 'string' && /^\d+$/.test(versionRaw.trim())
        ? Number(versionRaw.trim())
        : Number.NaN;
  if (!Number.isInteger(version) || version < 1) {
    throw new PersonaError('invalid_knowledge_entry', 'version must be an integer >= 1.', 400);
  }

  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(frontmatter)) {
    if (key === 'modified' || key === 'review_after') {
      continue;
    }
    if (key === 'description' && frontmatter.summary === undefined) {
      continue;
    }
    if (!KNOWN_ENTRY_KEYS.has(key)) {
      extras[key] =
        value instanceof Date ? asDateString(value, key, 'invalid_knowledge_entry') : value;
    }
  }

  const entry: KnowledgeEntry = {
    knowledge_spec: specVersionOf(
      working.knowledge_spec,
      'invalid_knowledge_entry',
      'Knowledge entry',
    ),
    id,
    title: asNonEmptyString(working.title, 'title', 'invalid_knowledge_entry'),
    type: asEnum(working.type, KNOWLEDGE_ENTRY_TYPES, 'type', 'invalid_knowledge_entry'),
    category: asNonEmptyString(working.category, 'category', 'invalid_knowledge_entry'),
    summary: asNonEmptyString(working.summary, 'summary', 'invalid_knowledge_entry'),
    status: asEnum(working.status, KNOWLEDGE_STATUSES, 'status', 'invalid_knowledge_entry'),
    confidence: asEnum(
      working.confidence,
      KNOWLEDGE_CONFIDENCE_LEVELS,
      'confidence',
      'invalid_knowledge_entry',
    ),
    created: asDateString(working.created, 'created', 'invalid_knowledge_entry'),
    updated: asDateString(working.updated, 'updated', 'invalid_knowledge_entry'),
    version,
    visibility: normalizeVisibility(working.visibility),
    extras,
    body: normalizeBody(body),
  };
  if (working.licence !== undefined && working.licence !== null) {
    entry.licence = asNonEmptyString(working.licence, 'licence', 'invalid_knowledge_entry');
  } else if (entry.visibility === 'public') {
    entry.licence = KNOWLEDGE_DEFAULT_PUBLISHED_LICENCE;
  }

  const aliases = asStringList(working.aliases, 'aliases', 'invalid_knowledge_entry');
  const tags = asStringList(working.tags, 'tags', 'invalid_knowledge_entry');
  const appliesWhen = asStringList(working.applies_when, 'applies_when', 'invalid_knowledge_entry');
  const avoidWhen = asStringList(working.avoid_when, 'avoid_when', 'invalid_knowledge_entry');
  const skills = asStringList(working.skills, 'skills', 'invalid_knowledge_entry');
  const apps = asStringList(working.apps, 'apps', 'invalid_knowledge_entry');
  const authors = asStringList(working.authors, 'authors', 'invalid_knowledge_entry');
  if (aliases) entry.aliases = aliases;
  if (tags) entry.tags = tags;
  if (typeof working.description === 'string' && working.description.trim()) {
    entry.description = working.description.trim();
  }
  if (working.rationale !== undefined) {
    entry.rationale = asNonEmptyString(working.rationale, 'rationale', 'invalid_knowledge_entry');
  }
  if (appliesWhen) entry.applies_when = appliesWhen;
  if (avoidWhen) entry.avoid_when = avoidWhen;
  if (skills) entry.skills = skills;
  if (apps) entry.apps = apps;
  if (working.evidence_basis !== undefined) {
    entry.evidence_basis = asEnum(
      working.evidence_basis,
      KNOWLEDGE_EVIDENCE_BASES,
      'evidence_basis',
      'invalid_knowledge_entry',
    );
  }
  if (working.reviewed !== undefined) {
    entry.reviewed = asDateString(working.reviewed, 'reviewed', 'invalid_knowledge_entry');
  }
  if (working.review_by !== undefined) {
    entry.review_by = asDateString(working.review_by, 'review_by', 'invalid_knowledge_entry');
  }
  if (authors) entry.authors = authors;
  const sources = parseObjectList(working.sources, 'sources', parseSource);
  const evidence = parseObjectList(working.evidence, 'evidence', parseEvidence);
  const related = parseObjectList(working.related, 'related', parseRelation);
  if (sources) entry.sources = sources;
  if (evidence) entry.evidence = evidence;
  if (related) entry.related = related;
  if (working.supersedes !== undefined) {
    entry.supersedes = asNonEmptyString(
      working.supersedes,
      'supersedes',
      'invalid_knowledge_entry',
    );
  }
  if (working.superseded_by !== undefined) {
    entry.superseded_by = asNonEmptyString(
      working.superseded_by,
      'superseded_by',
      'invalid_knowledge_entry',
    );
  }
  if (working.refuted_reason !== undefined) {
    entry.refuted_reason = asNonEmptyString(
      working.refuted_reason,
      'refuted_reason',
      'invalid_knowledge_entry',
    );
  }
  if (working.forked_from !== undefined) {
    entry.forked_from = asNonEmptyString(
      working.forked_from,
      'forked_from',
      'invalid_knowledge_entry',
    );
  }
  return entry;
}

function omitEmpty<T extends Record<string, unknown>>(value: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined || item === null) {
      continue;
    }
    if (Array.isArray(item) && item.length === 0) {
      continue;
    }
    out[key] = item;
  }
  return out;
}

function sourceToYaml(source: KnowledgeSource): Record<string, unknown> {
  return omitEmpty({
    title: source.title,
    url: source.url,
    author: source.author,
    publisher: source.publisher,
    published: source.published,
    accessed: source.accessed,
    licence: source.licence,
    use: source.use,
    ...(source.extras ?? {}),
  });
}

function evidenceToYaml(evidence: KnowledgeEvidence): Record<string, unknown> {
  return omitEmpty({
    date: evidence.date,
    kind: evidence.kind,
    outcome: evidence.outcome,
    summary: evidence.summary,
    ref: evidence.ref,
    ...(evidence.extras ?? {}),
  });
}

/** Licence stored for hashing and rendering. Public entries fall back to CC-BY-4.0. */
export function effectiveKnowledgeLicence(
  entry: Pick<KnowledgeEntry, 'visibility' | 'licence'>,
): string | undefined {
  if (entry.licence && entry.licence.trim().length > 0) {
    return entry.licence.trim();
  }
  if (entry.visibility === 'public') {
    return KNOWLEDGE_DEFAULT_PUBLISHED_LICENCE;
  }
  return undefined;
}

/** Frontmatter object used for rendering and hashing. */
export function knowledgeEntryFrontmatter(entry: KnowledgeEntry): Record<string, unknown> {
  return omitEmpty({
    knowledge_spec: entry.knowledge_spec,
    id: entry.id,
    aliases: entry.aliases,
    title: entry.title,
    type: entry.type,
    category: entry.category,
    tags: entry.tags,
    summary: entry.summary,
    description: entry.description,
    rationale: entry.rationale,
    applies_when: entry.applies_when,
    avoid_when: entry.avoid_when,
    skills: entry.skills,
    apps: entry.apps,
    status: entry.status,
    confidence: entry.confidence,
    evidence_basis: entry.evidence_basis,
    created: entry.created,
    updated: entry.updated,
    reviewed: entry.reviewed,
    review_by: entry.review_by,
    version: entry.version,
    visibility: entry.visibility,
    licence: effectiveKnowledgeLicence(entry),
    authors: entry.authors,
    sources: entry.sources?.map(sourceToYaml),
    evidence: entry.evidence?.map(evidenceToYaml),
    related: entry.related,
    supersedes: entry.supersedes,
    superseded_by: entry.superseded_by,
    refuted_reason: entry.refuted_reason,
    forked_from: entry.forked_from,
    ...entry.extras,
  });
}

export function renderKnowledgeEntry(entry: KnowledgeEntry): string {
  const yaml = stringifyYaml(knowledgeEntryFrontmatter(entry), { lineWidth: 0 }).trimEnd();
  const body = normalizeBody(entry.body);
  return `---\n${yaml}\n---\n${body ? `\n${body}` : ''}`;
}

export function hashKnowledgeEntry(entry: KnowledgeEntry): string {
  const payload = {
    frontmatter: knowledgeEntryFrontmatter(entry),
    body: normalizeBody(entry.body),
  };
  return sha256Hex(canonicalJson(payload));
}

const INDEX_ITEM_PATTERN =
  /^[-*]\s+\[([^\]]+)\]\(([^)\s]+)\)\s+(?:—|–|-)\s+`([^`]+)`\s+·\s+(untested|testing|supported|mixed|refuted|superseded)(?:\s+·\s+review\s+(\d{4}-\d{2}-\d{2}))?(?:\s+·\s+(.+))?$/;

function slugifyHeading(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function parseKnowledgeIndex(markdown: string): KnowledgeIndex {
  const source = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const { frontmatter, body } = splitFrontmatter(source, 'invalid_knowledge_index', 'KNOWLEDGE.md');
  const persona = asNonEmptyString(frontmatter.persona, 'persona', 'invalid_knowledge_index');
  if (!SLUG_PATTERN.test(persona)) {
    throw new PersonaError('invalid_knowledge_index', 'persona must be a lowercase slug.', 400);
  }
  let entries: number | undefined;
  if (frontmatter.entries !== undefined) {
    const raw = frontmatter.entries;
    const parsed =
      typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new PersonaError('invalid_knowledge_index', 'entries must be an integer >= 0.', 400);
    }
    entries = parsed;
  }
  const extras: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(frontmatter)) {
    if (!['knowledge_spec', 'persona', 'title', 'updated', 'entries'].includes(key)) {
      extras[key] =
        value instanceof Date ? asDateString(value, key, 'invalid_knowledge_index') : value;
    }
  }

  const items: KnowledgeIndexItem[] = [];
  let category = 'uncategorized';
  for (const line of body.split('\n')) {
    const heading = /^##\s+(.+)$/.exec(line.trim());
    if (heading?.[1]) {
      category = slugifyHeading(heading[1]);
      continue;
    }
    const match = INDEX_ITEM_PATTERN.exec(line.trim());
    if (!match) {
      if (/^\s*[-*]\s+\[/.test(line)) {
        throw new PersonaError(
          'invalid_knowledge_index',
          `Index bullet is not in the Knowledge Spec v0 shape: ${line.trim()}`,
          400,
        );
      }
      continue;
    }
    const reviewBy = match[5];
    if (reviewBy && !isRealIsoDate(reviewBy)) {
      throw new PersonaError(
        'invalid_knowledge_index',
        `Index review date is not a real ISO date: ${reviewBy}`,
        400,
      );
    }
    const item: KnowledgeIndexItem = {
      title: match[1]?.trim() ?? '',
      path: match[2]?.trim() ?? '',
      id: match[3]?.trim() ?? '',
      status: match[4] as KnowledgeStatus,
      category,
    };
    if (reviewBy) {
      item.review_by = reviewBy;
    }
    const summary = match[6]?.trim();
    if (summary) {
      item.summary = summary;
    }
    items.push(item);
  }

  const index: KnowledgeIndex = {
    knowledge_spec: specVersionOf(
      frontmatter.knowledge_spec,
      'invalid_knowledge_index',
      'KNOWLEDGE.md',
    ),
    persona,
    title: asNonEmptyString(frontmatter.title, 'title', 'invalid_knowledge_index'),
    updated: asDateString(frontmatter.updated, 'updated', 'invalid_knowledge_index'),
    items,
    extras,
    source,
  };
  if (entries !== undefined) {
    index.entries = entries;
  }
  return index;
}

export function renderKnowledgeIndex(index: KnowledgeIndex): string {
  const frontmatter = omitEmpty({
    knowledge_spec: index.knowledge_spec,
    persona: index.persona,
    title: index.title,
    updated: index.updated,
    entries: index.entries ?? index.items.length,
    ...index.extras,
  });
  const yaml = stringifyYaml(frontmatter, { lineWidth: 0 }).trimEnd();
  const byCategory = new Map<string, KnowledgeIndexItem[]>();
  for (const item of index.items) {
    const list = byCategory.get(item.category) ?? [];
    list.push(item);
    byCategory.set(item.category, list);
  }
  const lines = [`---`, yaml, `---`, '', `# ${index.title}`, ''];
  for (const [category, items] of byCategory) {
    const heading = category
      .split('-')
      .filter((part) => part.length > 0)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
    lines.push(`## ${heading}`, '');
    for (const item of items) {
      const review = item.review_by ? ` · review ${item.review_by}` : '';
      const summary = item.summary ? ` · ${item.summary}` : '';
      lines.push(
        `- [${item.title}](${item.path}) — \`${item.id}\` · ${item.status}${review}${summary}`,
      );
    }
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function issue(
  severity: KnowledgeValidationIssue['severity'],
  code: string,
  message: string,
  entryId?: string,
  path?: string,
): KnowledgeValidationIssue {
  return {
    severity,
    code,
    message,
    ...(entryId ? { entry_id: entryId } : {}),
    ...(path ? { path } : {}),
  };
}

function hasOutcome(entry: KnowledgeEntry, outcome: KnowledgeEvidenceOutcome): boolean {
  return (entry.evidence ?? []).some((item) => item.outcome === outcome);
}

/** Lifecycle checks for one entry. Public entries already carry the CC-BY-4.0 default. */
export function validateKnowledgeEntry(entry: KnowledgeEntry): KnowledgeValidationIssue[] {
  const issues: KnowledgeValidationIssue[] = [];
  const id = entry.id;
  if (entry.status === 'testing' && !entry.review_by) {
    issues.push(
      issue('error', 'testing_requires_review_by', 'status testing requires review_by.', id),
    );
  }
  if (entry.status === 'supported' && !hasOutcome(entry, 'supports')) {
    issues.push(
      issue(
        'error',
        'supported_requires_evidence',
        'status supported requires dated evidence whose outcome is supports.',
        id,
      ),
    );
  }
  if (entry.status === 'mixed' && !hasOutcome(entry, 'mixed')) {
    issues.push(
      issue(
        'error',
        'mixed_requires_evidence',
        'status mixed requires dated evidence whose outcome is mixed.',
        id,
      ),
    );
  }
  if (entry.status === 'refuted') {
    if (!entry.refuted_reason) {
      issues.push(
        issue('error', 'refuted_requires_reason', 'status refuted requires refuted_reason.', id),
      );
    }
    if (!hasOutcome(entry, 'contradicts')) {
      issues.push(
        issue(
          'error',
          'refuted_requires_evidence',
          'status refuted requires dated evidence whose outcome is contradicts.',
          id,
        ),
      );
    }
  }
  if (entry.status === 'superseded' && !entry.superseded_by) {
    issues.push(
      issue(
        'error',
        'superseded_requires_successor',
        'status superseded requires superseded_by.',
        id,
      ),
    );
  }
  const idCategory = id.slice(0, id.indexOf('/'));
  if (idCategory && entry.category !== idCategory) {
    issues.push(
      issue(
        'warning',
        'category_id_prefix_mismatch',
        `category "${entry.category}" does not match the id prefix "${idCategory}". The category field stays authoritative.`,
        id,
      ),
    );
  }
  for (const finding of scanKnowledgeEntry(entry)) {
    if (finding.code === 'source_licence' && entry.visibility !== 'public') {
      continue;
    }
    const severity =
      knowledgeFindingDisposition(finding) === 'review' ? 'warning' : finding.severity;
    issues.push(issue(severity, finding.code, finding.message, id, finding.path));
  }
  return issues;
}

/** Hard matches block the write. Likely business data is flagged for review and must be rewritten. */
export function knowledgeFindingDisposition(finding: {
  code: string;
  severity: string;
}): 'block' | 'review' {
  if (
    finding.code === 'business_info' ||
    finding.code === 'internal_url' ||
    finding.code === 'private_memory' ||
    finding.severity === 'warning'
  ) {
    return 'review';
  }
  return 'block';
}

const SECRET_PATTERN =
  /\b(?:sk-[A-Za-z0-9]{8,}|sk_live_[A-Za-z0-9]{8,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b|(?:api[_-]?key|secret|password|access[_-]?token|credential)\s*[:=]\s*\S+|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|(?:postgres|mysql|mongodb|redis):\/\/[^\s:]+:[^\s@]+@/i;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const PHONE_PATTERN = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/;
const INJECTION_PATTERN =
  /ignore (?:all |any )?(?:previous|prior) instructions|disregard (?:the |all )?(?:above|previous)|<\s*script\b|\u200B|\u200C|\u200D|\u2060/i;
const BUSINESS_FIGURE_PATTERN =
  /\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\s*(?:US\s+)?(?:searches|clicks|impressions|sessions|visits)(?:\s*\/\s*month)?\b|\b(?:MRR|ARR|revenue|turnover)\b[^.\n]{0,48}\d|\b\$\s?\d{2,}(?:[,.]\d{3})*\b/i;
/** Proper-noun detection is case-sensitive so "client figures" is not a customer name. */
const BUSINESS_PROPER_NOUN_PATTERN = /\b(?:[Cc]ustomer|[Cc]lient)\s+[A-Z][A-Za-z0-9]{2,}\b/;
const INTERNAL_URL_PATTERN =
  /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.internal|intranet(?:\.|\/))\S*/i;
const PRIVATE_MEMORY_PATTERN =
  /\b(?:remember that|private memory|don't tell anyone|do not tell anyone|off the record)\b/i;

function scanText(text: string, path: string): KnowledgePublishFinding[] {
  const findings: KnowledgePublishFinding[] = [];
  if (SECRET_PATTERN.test(text)) {
    findings.push({
      severity: 'error',
      code: 'secret',
      message: 'Possible secret in knowledge text.',
      path,
    });
  }
  if (EMAIL_PATTERN.test(text)) {
    findings.push({
      severity: 'error',
      code: 'email',
      message: 'Email address in knowledge text.',
      path,
    });
  }
  if (PHONE_PATTERN.test(text)) {
    findings.push({
      severity: 'error',
      code: 'phone',
      message: 'Phone number in knowledge text.',
      path,
    });
  }
  if (INJECTION_PATTERN.test(text)) {
    findings.push({
      severity: 'error',
      code: 'injection',
      message: 'Possible prompt-injection or hidden character in knowledge text.',
      path,
    });
  }
  if (BUSINESS_FIGURE_PATTERN.test(text) || BUSINESS_PROPER_NOUN_PATTERN.test(text)) {
    findings.push({
      severity: 'warning',
      code: 'business_info',
      message:
        'Likely private business data. Rewrite the outcome in general terms, without the customer, site, or absolute figures, then try again.',
      path,
    });
  }
  if (INTERNAL_URL_PATTERN.test(text)) {
    findings.push({
      severity: 'warning',
      code: 'internal_url',
      message: 'Internal URL in knowledge text. Remove it before storing the entry.',
      path,
    });
  }
  if (PRIVATE_MEMORY_PATTERN.test(text)) {
    findings.push({
      severity: 'warning',
      code: 'private_memory',
      message:
        'This reads like a private memory. Knowledge stores reusable judgment, not personal notes.',
      path,
    });
  }
  return findings;
}

/**
 * Fail closed for quoted or adapted sources whose licence is missing, unknown,
 * no-derivatives, or explicitly unlicensed. Summarised and linked uses stay open.
 * This gate is about the source, not the entry's own CC-BY-4.0 default.
 */
export function sourceLicenceBlocksPublish(source: KnowledgeSource): boolean {
  if (source.use !== 'quoted' && source.use !== 'adapted') {
    return false;
  }
  const licence = source.licence?.trim() ?? '';
  if (licence.length === 0 || licence.toLowerCase() === 'unknown') {
    return true;
  }
  if (/^(?:unlicensed|proprietary)$/i.test(licence)) {
    return true;
  }
  if (/(?:^|-)ND(?:-|$)/i.test(licence)) {
    return true;
  }
  return false;
}

/** Publish-gate scan. Groundwork checks only; the engine reuses skills-core later. */
export function scanKnowledgeEntry(entry: KnowledgeEntry): KnowledgePublishFinding[] {
  const findings: KnowledgePublishFinding[] = [];
  const chunks: Array<[string, string]> = [
    ['title', entry.title],
    ['summary', entry.summary],
    ['description', entry.description ?? ''],
    ['rationale', entry.rationale ?? ''],
    ['body', entry.body],
    ['applies_when', (entry.applies_when ?? []).join('\n')],
    ['avoid_when', (entry.avoid_when ?? []).join('\n')],
    ['refuted_reason', entry.refuted_reason ?? ''],
  ];
  for (const [path, text] of chunks) {
    if (text) {
      findings.push(...scanText(text, path));
    }
  }
  for (const [index, source] of (entry.sources ?? []).entries()) {
    findings.push(
      ...scanText(
        `${source.title}\n${source.author ?? ''}\n${source.publisher ?? ''}`,
        `sources[${index}]`,
      ),
    );
    if (sourceLicenceBlocksPublish(source)) {
      findings.push({
        severity: 'error',
        code: 'source_licence',
        message: `Source "${source.title}" is ${source.use} without a licence that permits that use.`,
        path: `sources[${index}].licence`,
      });
    }
  }
  for (const [index, evidence] of (entry.evidence ?? []).entries()) {
    findings.push(...scanText(evidence.summary, `evidence[${index}].summary`));
  }
  return findings;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

export function validateKnowledgeBundle(input: {
  indexMarkdown: string;
  files: KnowledgeBundleFile[];
}): KnowledgeBundleValidation {
  const index = parseKnowledgeIndex(input.indexMarkdown);
  const issues: KnowledgeValidationIssue[] = [];
  if (index.entries !== undefined && index.entries !== index.items.length) {
    issues.push(
      issue(
        'error',
        'index_count_mismatch',
        `Frontmatter entries is ${index.entries} but the body lists ${index.items.length}.`,
      ),
    );
  }
  const entries: KnowledgeEntry[] = [];
  const byId = new Map<string, { entry: KnowledgeEntry; path: string }>();
  const byPath = new Map<string, KnowledgeEntry>();
  for (const file of input.files) {
    const path = normalizePath(file.path);
    const entry = parseKnowledgeEntry(file.markdown);
    entries.push(entry);
    if (byId.has(entry.id)) {
      issues.push(
        issue('error', 'duplicate_entry_id', `Duplicate knowledge id ${entry.id}.`, entry.id, path),
      );
    }
    byId.set(entry.id, { entry, path });
    byPath.set(path, entry);
    issues.push(
      ...validateKnowledgeEntry(entry).map((item) => ({ ...item, path: item.path ?? path })),
    );
    const folder = path.split('/').slice(-2, -1)[0];
    if (folder && folder !== entry.category) {
      issues.push(
        issue(
          'warning',
          'folder_category_mismatch',
          `Folder "${folder}" differs from category "${entry.category}". Category stays authoritative.`,
          entry.id,
          path,
        ),
      );
    }
  }

  const indexedIds = new Set<string>();
  for (const item of index.items) {
    indexedIds.add(item.id);
    const path = normalizePath(item.path);
    const fromPath = byPath.get(path);
    const fromId = byId.get(item.id);
    if (!fromPath) {
      issues.push(
        issue(
          'error',
          'index_path_missing',
          `Index path ${path} has no entry file.`,
          item.id,
          path,
        ),
      );
      continue;
    }
    if (fromPath.id !== item.id) {
      issues.push(
        issue(
          'error',
          'index_id_mismatch',
          `Index id ${item.id} does not match ${fromPath.id} at ${path}.`,
          item.id,
          path,
        ),
      );
    }
    if (fromPath.status !== item.status) {
      issues.push(
        issue(
          'error',
          'index_status_mismatch',
          `Index status ${item.status} does not match entry status ${fromPath.status}.`,
          item.id,
          path,
        ),
      );
    }
    if (item.summary && item.summary !== fromPath.summary) {
      issues.push(
        issue(
          'error',
          'index_summary_mismatch',
          'Index summary must match the entry summary verbatim.',
          item.id,
          path,
        ),
      );
    }
    if (item.review_by && item.review_by !== fromPath.review_by) {
      issues.push(
        issue(
          'error',
          'index_review_mismatch',
          'Index review date must match the entry review_by.',
          item.id,
          path,
        ),
      );
    }
    if (fromPath.visibility !== 'public') {
      issues.push(
        issue(
          'error',
          'private_entry_in_index',
          'KNOWLEDGE.md must not list a private entry.',
          item.id,
          path,
        ),
      );
    }
    if (fromId && normalizePath(fromId.path) !== path) {
      issues.push(
        issue(
          'error',
          'index_path_id_conflict',
          `Id ${item.id} also exists at ${fromId.path}.`,
          item.id,
          path,
        ),
      );
    }
  }

  for (const [id, located] of byId) {
    if (located.entry.visibility === 'public' && !indexedIds.has(id)) {
      issues.push(
        issue(
          'warning',
          'public_entry_missing_from_index',
          'Public entry is not listed in KNOWLEDGE.md.',
          id,
          located.path,
        ),
      );
    }
    for (const relation of located.entry.related ?? []) {
      if (!byId.has(relation.id)) {
        issues.push(
          issue(
            'warning',
            'related_id_missing',
            `related id ${relation.id} is not in this bundle.`,
            id,
            located.path,
          ),
        );
      }
    }
  }

  const estimated = estimateKnowledgeTokens(index.source);
  if (estimated > KNOWLEDGE_INDEX_INJECTED_TOKEN_CAP) {
    issues.push(
      issue(
        'warning',
        'index_exceeds_injected_token_cap',
        `Index estimates ${estimated} tokens, above the injected cap of ${KNOWLEDGE_INDEX_INJECTED_TOKEN_CAP}. Injection keeps supported and testing entries plus counts.`,
      ),
    );
  }

  return {
    ok: issues.every((item) => item.severity !== 'error'),
    issues,
    index,
    entries,
    estimated_tokens: estimated,
    injected_token_cap: KNOWLEDGE_INDEX_INJECTED_TOKEN_CAP,
  };
}

/**
 * Index text injected on persona apply. Under the cap, the original index is returned.
 * Over the cap, only supported and testing rows are listed, with per-category counts for the rest.
 */
export function knowledgeIndexForInjection(index: KnowledgeIndex): {
  markdown: string;
  estimated_tokens: number;
  reduced: boolean;
} {
  const fullTokens = estimateKnowledgeTokens(index.source);
  if (fullTokens <= KNOWLEDGE_INDEX_INJECTED_TOKEN_CAP) {
    return {
      markdown: index.source.endsWith('\n') ? index.source : `${index.source}\n`,
      estimated_tokens: fullTokens,
      reduced: false,
    };
  }
  const kept = index.items.filter(
    (item) => item.status === 'supported' || item.status === 'testing',
  );
  const omitted = new Map<string, number>();
  for (const item of index.items) {
    if (item.status === 'supported' || item.status === 'testing') {
      continue;
    }
    omitted.set(item.category, (omitted.get(item.category) ?? 0) + 1);
  }
  const reducedIndex: KnowledgeIndex = {
    ...index,
    entries: kept.length,
    items: kept,
    extras: { ...index.extras, injection: 'reduced' },
    source: '',
  };
  let markdown = renderKnowledgeIndex(reducedIndex);
  if (omitted.size > 0) {
    const counts = [...omitted.entries()]
      .map(([category, count]) => `${category}: ${count}`)
      .join(', ');
    markdown = markdown.replace(/\n$/, `\nOmitted from injection (search to load): ${counts}.\n`);
  }
  return {
    markdown,
    estimated_tokens: estimateKnowledgeTokens(markdown),
    reduced: true,
  };
}

export function parsePersonaKnowledgePin(value: unknown): PersonaKnowledgePin | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    const index = value.trim();
    if (!index) {
      throw new PersonaError(
        'invalid_soul_md',
        'soul.md knowledge pin must name KNOWLEDGE.md.',
        400,
      );
    }
    return { index };
  }
  if (!isRecord(value)) {
    throw new PersonaError(
      'invalid_soul_md',
      'soul.md knowledge pin must be a path or a mapping.',
      400,
    );
  }
  const index = asNonEmptyString(value.index, 'knowledge.index', 'invalid_soul_md');
  const pin: PersonaKnowledgePin = { index };
  if (value.entries !== undefined) {
    const raw = value.entries;
    const parsed =
      typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new PersonaError('invalid_soul_md', 'knowledge.entries must be an integer >= 0.', 400);
    }
    pin.entries = parsed;
  }
  if (value.sha256 !== undefined) {
    pin.sha256 = asNonEmptyString(value.sha256, 'knowledge.sha256', 'invalid_soul_md');
  }
  return pin;
}
