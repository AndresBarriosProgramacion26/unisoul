import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  hashPersonaVersion,
  sha256Hex,
  type PersonaVersionHashInput,
} from '../src/index.js';

/** Canonical payload from before Knowledge Spec v0. Knowledge must not appear in it. */
function preKnowledgeCanonical(input: PersonaVersionHashInput): string {
  return canonicalJson({
    mission: input.mission,
    soul: input.soul,
    skills: [...input.skills]
      .sort((left, right) => left.sort_order - right.sort_order)
      .map((skill) => ({
        skill_id: skill.skill_id,
        skill_version_id: skill.skill_version_id,
        skill_slug: skill.skill_slug,
        sort_order: skill.sort_order,
        reason: skill.reason ?? null,
      })),
    apps: [...input.apps]
      .sort((left, right) => left.app_slug.localeCompare(right.app_slug))
      .map((app) => ({
        app_slug: app.app_slug,
        relation: app.relation,
        connection_mode: app.connection_mode,
        desired_connection_mode: app.desired_connection_mode,
        switch_to_managed_when_ready: app.switch_to_managed_when_ready,
        note: app.note ?? null,
      })),
  });
}

describe('persona-spec hashing', () => {
  it('canonicalizes object keys deterministically', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  it('produces identical sha256 regardless of app ordering', () => {
    const base = {
      mission: { goal: 'Grow organic traffic' },
      soul: { summary: 'Audit technical SEO.' },
      skills: [
        {
          skill_id: 'skill-1',
          skill_version_id: 'ver-1',
          skill_slug: 'seo-audit',
          sort_order: 0,
        },
      ],
    };
    const h1 = hashPersonaVersion({
      ...base,
      apps: [
        {
          app_slug: 'notion',
          relation: 'works_with',
          connection_mode: 'reference',
          desired_connection_mode: 'managed',
          switch_to_managed_when_ready: true,
        },
        {
          app_slug: 'ahrefs',
          relation: 'requires',
          connection_mode: 'reference',
          desired_connection_mode: 'native',
          switch_to_managed_when_ready: false,
        },
      ],
    });
    const h2 = hashPersonaVersion({
      ...base,
      apps: [
        {
          app_slug: 'ahrefs',
          relation: 'requires',
          connection_mode: 'reference',
          desired_connection_mode: 'native',
          switch_to_managed_when_ready: false,
        },
        {
          app_slug: 'notion',
          relation: 'works_with',
          connection_mode: 'reference',
          desired_connection_mode: 'managed',
          switch_to_managed_when_ready: true,
        },
      ],
    });
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  it('hashes a persona with no knowledge byte-identically to the pre-knowledge payload', () => {
    const input: PersonaVersionHashInput = {
      mission: { goal: 'Grow organic search and answer visibility' },
      soul: { summary: 'Judgment before tactics.', guardrails: ['Do not invent metrics.'] },
      skills: [
        {
          skill_id: 'skill-1',
          skill_version_id: 'ver-1',
          skill_slug: 'seo-article-writing',
          sort_order: 1,
          reason: 'Drafts the page',
        },
        {
          skill_id: 'skill-2',
          skill_version_id: 'ver-2',
          skill_slug: 'ai-answer-visibility',
          sort_order: 0,
        },
      ],
      apps: [
        {
          app_slug: 'google-search-console',
          relation: 'works_with',
          connection_mode: 'reference',
          desired_connection_mode: 'managed',
          switch_to_managed_when_ready: true,
          note: null,
        },
      ],
    };
    const before = sha256Hex(preKnowledgeCanonical(input));
    expect(preKnowledgeCanonical(input)).not.toContain('knowledge');
    expect(hashPersonaVersion(input)).toBe(before);
    expect(hashPersonaVersion({ ...input, knowledge: [] })).toBe(before);

    const withKnowledge = hashPersonaVersion({
      ...input,
      knowledge: [
        { id: 'measurement/21-day-complete-day-verdicts', entry_sha256: 'b'.repeat(64) },
        { id: 'content/house-product-same-hard-facts', entry_sha256: 'a'.repeat(64) },
      ],
    });
    expect(withKnowledge).not.toBe(before);
    expect(withKnowledge).toBe(
      sha256Hex(
        canonicalJson({
          ...JSON.parse(preKnowledgeCanonical(input)),
          knowledge: [
            { id: 'content/house-product-same-hard-facts', entry_sha256: 'a'.repeat(64) },
            { id: 'measurement/21-day-complete-day-verdicts', entry_sha256: 'b'.repeat(64) },
          ],
        }),
      ),
    );
  });
});
