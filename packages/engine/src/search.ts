import { parseKnowledgeEntry } from '@unisoul-ai/persona-spec';
import type { LocalPersona } from './folder.js';

/** Where a search term was found. Listed strongest first. */
export type PersonaMatchField =
  'name' | 'description' | 'mission' | 'skill' | 'knowledge' | 'source';

const FIELD_WEIGHT: Record<PersonaMatchField, number> = {
  name: 6,
  description: 4,
  mission: 4,
  skill: 3,
  knowledge: 2,
  source: 2,
};

const FIELD_LABEL: Record<PersonaMatchField, string> = {
  name: 'name',
  description: 'description',
  mission: 'mission',
  skill: 'skill',
  knowledge: 'knowledge entry',
  source: 'source',
};

/** Words that say nothing about which persona is meant. */
const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'about',
  'based',
  'by',
  'for',
  'from',
  'in',
  'like',
  'my',
  'of',
  'on',
  'one',
  'or',
  'our',
  'persona',
  'personas',
  'that',
  'the',
  'to',
  'with',
]);

export interface PersonaMatchReason {
  field: PersonaMatchField;
  /** The text that matched, shortened. */
  text: string;
  terms: string[];
}

export interface PersonaSearchMatch {
  slug: string;
  name: string;
  description: string | null;
  revision: number | null;
  /** Local personas are files the person owns. Hosted uses owned, fork or saved here. */
  library: 'local';
  score: number;
  matched_terms: string[];
  missed_terms: string[];
  /** One line an Agent can repeat, for example `skill "postiz-shorts"`. */
  matched_because: string;
  reasons: PersonaMatchReason[];
}

export interface PersonaSearchResult {
  query: string;
  /** The words searched for, after dropping filler such as "the persona based on". */
  terms: string[];
  /**
   * strong: one persona clearly leads, by matching every term or a name no other persona
   * has. weak: something matched, but check with the person before adopting it. none:
   * nothing matched.
   */
  confidence: 'strong' | 'weak' | 'none';
  matches: PersonaSearchMatch[];
}

/** One piece of searchable text from a persona. */
export interface PersonaSearchText {
  field: PersonaMatchField;
  text: string;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’]s\b/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Search terms for a query: lower-case words, without filler and single letters. */
export function searchTerms(query: string): string[] {
  const all = [...new Set(words(query))];
  const useful = all.filter((word) => word.length > 1 && !STOPWORDS.has(word));
  // "the one for on-call" should still search for something.
  return useful.length > 0 ? useful : all.filter((word) => word.length > 1);
}

/**
 * Terms the person wrote as a name: capitalised, and not just the first word of a
 * sentence. A name such as "Postiz" says more about which persona is meant than a
 * common word such as "market", so it counts double.
 */
export function nameTerms(query: string): string[] {
  const raw = query.split(/\s+/).filter(Boolean);
  const names = new Set<string>();
  raw.forEach((word, index) => {
    if (/^[A-Z]/.test(word) && (index > 0 || raw.length <= 2)) {
      for (const term of words(word)) {
        names.add(term);
      }
    }
  });
  return searchTerms(query).filter((term) => names.has(term));
}

function shorten(text: string, max = 90): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

/** A term matches a word it starts, so "market" finds "marketing" but "go" does not find "google". */
function matchedTerms(text: string, terms: readonly string[]): string[] {
  const found = words(text);
  return terms.filter((term) =>
    found.some((word) => word === term || (term.length >= 4 && word.startsWith(term))),
  );
}

/** Everything about a persona that a person might remember it by. */
export function personaSearchTexts(
  persona: LocalPersona,
  extra: readonly PersonaSearchText[] = [],
): PersonaSearchText[] {
  const soul = persona.soul;
  const texts: PersonaSearchText[] = [
    { field: 'name', text: soul.name },
    { field: 'name', text: soul.slug },
  ];
  if (soul.description) {
    texts.push({ field: 'description', text: soul.description });
  }
  for (const text of [soul.mission.goal, soul.mission.context, soul.mission.audience]) {
    if (text) {
      texts.push({ field: 'mission', text });
    }
  }
  for (const skill of soul.skills) {
    texts.push({ field: 'skill', text: skill.skill_slug });
    if (skill.name) {
      texts.push({ field: 'skill', text: skill.name });
    }
    const pin = persona.skillsLock?.skills[skill.skill_slug];
    for (const text of [pin?.source, pin?.attribution]) {
      if (text && text !== 'fixtures') {
        texts.push({ field: 'source', text });
      }
    }
  }
  for (const file of persona.knowledgeFiles) {
    try {
      const entry = parseKnowledgeEntry(file.markdown);
      texts.push({ field: 'knowledge', text: entry.title });
      texts.push({ field: 'knowledge', text: entry.summary });
      for (const source of entry.sources ?? []) {
        for (const text of [source.title, source.publisher, source.author, source.url]) {
          if (text) {
            texts.push({ field: 'source', text });
          }
        }
      }
    } catch {
      // A broken entry is reported by validate, not by search.
    }
  }
  return [...texts, ...extra];
}

/**
 * Rank personas for a query by plain word matching, weighted by where the word was found.
 * No model is involved, so the result and its explanation are the same every time.
 */
export function rankPersonas(
  query: string,
  candidates: ReadonlyArray<{ persona: LocalPersona; texts: readonly PersonaSearchText[] }>,
  options: { limit?: number } = {},
): PersonaSearchResult {
  const terms = searchTerms(query);
  const names = new Set(nameTerms(query));
  const matches: PersonaSearchMatch[] = [];
  for (const { persona, texts } of candidates) {
    // For each term keep the strongest place it was found.
    const best = new Map<string, PersonaMatchReason>();
    for (const { field, text } of texts) {
      for (const term of matchedTerms(text, terms)) {
        const current = best.get(term);
        if (!current || FIELD_WEIGHT[field] > FIELD_WEIGHT[current.field]) {
          best.set(term, { field, text: shorten(text), terms: [term] });
        }
      }
    }
    if (best.size === 0) {
      continue;
    }
    const merged = new Map<string, PersonaMatchReason>();
    let score = 0;
    for (const [term, reason] of best) {
      score += FIELD_WEIGHT[reason.field] * (names.has(term) ? 2 : 1);
      const key = `${reason.field}\0${reason.text}`;
      const existing = merged.get(key);
      if (existing) {
        existing.terms.push(term);
      } else {
        merged.set(key, { ...reason });
      }
    }
    const reasons = [...merged.values()].sort(
      (a, b) => FIELD_WEIGHT[b.field] - FIELD_WEIGHT[a.field] || a.text.localeCompare(b.text),
    );
    matches.push({
      slug: persona.soul.slug,
      name: persona.soul.name,
      description: persona.soul.description,
      revision: persona.soul.revision,
      library: 'local',
      score,
      matched_terms: terms.filter((term) => best.has(term)),
      missed_terms: terms.filter((term) => !best.has(term)),
      matched_because: reasons
        .slice(0, 3)
        .map((reason) => `${FIELD_LABEL[reason.field]} "${reason.text}"`)
        .join('; '),
      reasons,
    });
  }
  matches.sort(
    (a, b) =>
      b.matched_terms.length - a.matched_terms.length ||
      b.score - a.score ||
      a.slug.localeCompare(b.slug),
  );
  const [first, ...rest] = matches;
  const second = rest[0];
  const leads =
    first !== undefined &&
    (second === undefined ||
      first.matched_terms.length > second.matched_terms.length ||
      first.score > second.score);
  // A name only the top match has settles it, even when filler words went unmatched.
  const ownsName =
    first !== undefined &&
    first.matched_terms.some(
      (term) => names.has(term) && rest.every((other) => !other.matched_terms.includes(term)),
    );
  const confidence = !first
    ? 'none'
    : leads && (first.missed_terms.length === 0 || ownsName)
      ? 'strong'
      : 'weak';
  return { query, terms, confidence, matches: matches.slice(0, options.limit ?? 5) };
}
