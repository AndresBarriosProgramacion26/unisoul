export interface KnowledgeToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const personaProp = {
  type: 'string',
  description: 'Persona slug or id.',
} as const;

const searchProps = {
  persona: personaProp,
  query: {
    type: 'string',
    description: 'Text to search for. action=search needs a query or a filter.',
  },
  category: { type: 'string' },
  status: {
    type: 'string',
    enum: ['untested', 'testing', 'supported', 'mixed', 'refuted', 'superseded'],
  },
  tag: { type: 'string' },
  skill: { type: 'string' },
  due_for_review: { type: 'boolean' },
  layer: {
    type: 'string',
    enum: ['published', 'overlay', 'merged'],
    description:
      "merged (default): the public entries with your own overlay on top. published: only the entries pinned on the persona's current public revision. overlay: only your own additions and refinements.",
  },
} as const;

const getProps = {
  persona: personaProp,
  id: {
    type: 'string',
    description: 'Stable knowledge id, for example content/house-product-same-hard-facts.',
  },
  include_evidence: { type: 'string', enum: ['public', 'private'] },
} as const;

const createProps = {
  persona: personaProp,
  markdown: {
    type: 'string',
    description:
      'Knowledge entry markdown. Stored as private. Must not contain secrets, personal data, or client figures.',
  },
} as const;

const refineProps = {
  persona: personaProp,
  id: { type: 'string' },
  base_version: { type: 'integer' },
  reason: { type: 'string' },
  markdown: { type: 'string' },
  summary: { type: 'string' },
  body: { type: 'string' },
  status: { type: 'string' },
} as const;

const evidenceProps = {
  persona: personaProp,
  id: { type: 'string' },
  date: { type: 'string', description: 'YYYY-MM-DD' },
  kind: {
    type: 'string',
    enum: ['external', 'experiment', 'observation', 'expert_judgement', 'imported'],
  },
  outcome: { type: 'string', enum: ['supports', 'contradicts', 'mixed', 'inconclusive'] },
  summary: {
    type: 'string',
    description: 'Outcome in general terms. Do not name the customer, site, or absolute figures.',
  },
} as const;

const proposeProps = {
  persona: personaProp,
  id: { type: 'string' },
  licence: {
    type: 'string',
    description: 'Optional SPDX override. Public entries default to CC-BY-4.0.',
  },
} as const;

const split: KnowledgeToolDefinition[] = [
  {
    name: 'aa__knowledge_search',
    description:
      'Search persona knowledge by text or filter. Pass layer to pick published, overlay or merged.',
    inputSchema: {
      type: 'object',
      properties: searchProps,
      required: ['persona'],
      additionalProperties: false,
    },
  },
  {
    name: 'aa__knowledge_get',
    description: 'Read one knowledge entry. Private observations load only for the owner.',
    inputSchema: {
      type: 'object',
      properties: getProps,
      required: ['persona', 'id'],
      additionalProperties: false,
    },
  },
  {
    name: 'aa__knowledge_create',
    description:
      'Create a private knowledge entry. Secrets, personal data, and client figures are rejected.',
    inputSchema: {
      type: 'object',
      properties: createProps,
      required: ['persona', 'markdown'],
      additionalProperties: false,
    },
  },
  {
    name: 'aa__knowledge_refine',
    description:
      'Revise a knowledge entry with base_version and a reason. Writes the private overlay.',
    inputSchema: {
      type: 'object',
      properties: refineProps,
      required: ['persona', 'id', 'base_version', 'reason'],
      additionalProperties: false,
    },
  },
  {
    name: 'aa__knowledge_record_evidence',
    description: 'Record an outcome in general terms. Specific client figures are rejected.',
    inputSchema: {
      type: 'object',
      properties: evidenceProps,
      required: ['persona', 'id', 'date', 'outcome', 'summary'],
      additionalProperties: false,
    },
  },
  {
    name: 'aa__knowledge_propose_publish',
    description:
      'Preview a public copy on your own persona. Does not suggest the entry back to the persona you forked.',
    inputSchema: {
      type: 'object',
      properties: proposeProps,
      required: ['persona', 'id'],
      additionalProperties: false,
    },
  },
];

const compact: KnowledgeToolDefinition[] = [
  {
    name: 'aa__knowledge',
    description:
      'Search or read persona knowledge. action=index returns the capped KNOWLEDGE.md index for layer merged (default: public entries plus your overlay), published (only what the current public revision pins) or overlay (only your own additions). action=search needs a query or a filter. action=get loads one entry.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['index', 'search', 'get'] },
        ...searchProps,
        id: getProps.id,
        include_evidence: getProps.include_evidence,
      },
      required: ['action', 'persona'],
      additionalProperties: false,
    },
  },
  {
    name: 'aa__knowledge_write',
    description:
      "Write persona knowledge. action=create, refine, record_evidence, or propose_publish. New entries are private. Sensitive information is rejected. propose_publish stays on your own persona. If you edit a public persona this person doesn't own, a private fork is created (or their existing fork reused) and the change goes there; the response says so.",
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'refine', 'record_evidence', 'propose_publish'],
        },
        ...createProps,
        ...refineProps,
        ...evidenceProps,
        licence: proposeProps.licence,
      },
      required: ['action', 'persona'],
      additionalProperties: false,
    },
  },
];

/** `split` is the local or open-source MCP list. `compact` is the hosted gateway pair. */
export function knowledgeToolCatalog(mode: 'split' | 'compact'): KnowledgeToolDefinition[] {
  return mode === 'split' ? split : compact;
}
