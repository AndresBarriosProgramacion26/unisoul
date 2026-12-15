import type { LocalPersona } from '@unisoul-ai/engine';
import { TOOL_NAMES } from './tool-names.js';

/** A tool call the Agent can make next, with the arguments filled in where they are known. */
export interface NextCall {
  tool: string;
  arguments: Record<string, unknown>;
  purpose: string;
}

export interface ReceiptSkill {
  slug: string;
  name: string | null;
  /** `pinned`: files are vendored in the persona folder. `referenced`: only named in SOUL.md. */
  state: 'pinned' | 'referenced';
  /** Whether this response carries the skill's files. Always false; fetch them with `next`. */
  loaded: false;
  revision: number | null;
  licence: string | null;
  attribution: string | null;
  /** Vendored file paths, relative to `skills/<slug>/`. Empty for a referenced skill. */
  files: string[];
  next: NextCall;
}

/**
 * Adoption receipt: what a persona read returned in full, what it only indexed, and the
 * call that fetches each remaining part. An Agent should read it before saying it has
 * adopted the persona, so it does not claim knowledge or skills it has not loaded.
 */
export interface AdoptionReceipt {
  summary: string;
  soul: { delivery: 'full'; file: string };
  knowledge: {
    delivery: 'index_only' | 'none';
    entries: number;
    /** True when the index was shortened to fit the token cap. */
    index_reduced: boolean;
    loaded_entries: 0;
    next: NextCall[];
  };
  skills: {
    pinned: number;
    referenced: number;
    items: ReceiptSkill[];
  };
  apps: {
    delivery: 'declared_only';
    note: string;
    items: Array<{ slug: string; relation: string; note: string | null }>;
  };
}

export interface KnowledgeIndexSummary {
  entries: number;
  reduced: boolean;
}

function count(value: number, one: string, many: string): string {
  return `${value} ${value === 1 ? one : many}`;
}

export function buildAdoptionReceipt(
  persona: LocalPersona,
  knowledge: KnowledgeIndexSummary,
  options: { directoryConfigured: boolean },
): AdoptionReceipt {
  const slug = persona.soul.slug;
  const pins = persona.skillsLock?.skills ?? {};

  const items: ReceiptSkill[] = persona.soul.skills.map((skill) => {
    const pin = pins[skill.skill_slug];
    if (pin) {
      return {
        slug: skill.skill_slug,
        name: skill.name,
        state: 'pinned',
        loaded: false,
        revision: pin.revision,
        licence: pin.licence,
        attribution: pin.attribution,
        files: Object.keys(pin.files).sort(),
        next: {
          tool: TOOL_NAMES.getPersona,
          arguments: { persona: slug, skill: skill.skill_slug },
          purpose: 'Read the pinned skill files (SKILL.md first).',
        },
      };
    }
    return {
      slug: skill.skill_slug,
      name: skill.name,
      state: 'referenced',
      loaded: false,
      revision: null,
      licence: null,
      attribution: null,
      files: [],
      next: {
        tool: TOOL_NAMES.directoryPinSkill,
        arguments: { persona: slug, skill: skill.skill_slug },
        purpose: options.directoryConfigured
          ? 'Download this skill from the directory and pin it into the persona.'
          : 'Download and pin this skill. Needs a directory: set UNISOUL_DIRECTORY_URL or UNISOUL_DIRECTORY_FIXTURES=1.',
      },
    };
  });
  const pinned = items.filter((item) => item.state === 'pinned').length;
  const referenced = items.length - pinned;

  const hasKnowledge = knowledge.entries > 0;
  const knowledgeNext: NextCall[] = hasKnowledge
    ? [
        {
          tool: TOOL_NAMES.knowledgeSearch,
          arguments: { persona: slug, query: '<topic>' },
          purpose: 'Find the entries that apply to the task.',
        },
        {
          tool: TOOL_NAMES.knowledgeGet,
          arguments: { persona: slug, id: '<entry id from the index>' },
          purpose: 'Load one entry in full before acting on it.',
        },
      ]
    : [];

  const summary = [
    'Soul: returned in full.',
    hasKnowledge
      ? `Knowledge: ${count(knowledge.entries, 'entry', 'entries')} indexed, none loaded.`
      : 'Knowledge: none.',
    items.length === 0
      ? 'Skills: none.'
      : `Skills: ${pinned} pinned, ${referenced} referenced only; no skill files loaded.`,
    persona.soul.apps.length === 0
      ? 'Apps: none.'
      : `Apps: ${count(persona.soul.apps.length, 'app', 'apps')} declared only; connecting apps needs hosted Unisoul.`,
  ].join(' ');

  return {
    summary,
    soul: { delivery: 'full', file: persona.soulFile },
    knowledge: {
      delivery: hasKnowledge ? 'index_only' : 'none',
      entries: knowledge.entries,
      index_reduced: knowledge.reduced,
      loaded_entries: 0,
      next: knowledgeNext,
    },
    skills: { pinned, referenced, items },
    apps: {
      delivery: 'declared_only',
      note: 'Apps are named by the persona. This local server does not install or connect apps; connecting apps is part of hosted Unisoul.',
      items: persona.soul.apps.map((app) => ({
        slug: app.app_slug,
        relation: app.relation,
        note: app.note,
      })),
    },
  };
}
