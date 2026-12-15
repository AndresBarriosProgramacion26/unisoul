import { describe, expect, it } from 'vitest';
import {
  PERSONA_SPEC_VERSION,
  PersonaError,
  parsePersonaSoulMarkdown,
  renderPersonaSoulMarkdown,
  type RenderPersonaSoulInput,
} from '../src/index.js';

describe('persona soul.md renderer and parser', () => {
  const fullInput: RenderPersonaSoulInput = {
    spec_version: PERSONA_SPEC_VERSION,
    slug: 'seo-specialist',
    name: 'SEO Specialist',
    description: 'Audits technical SEO and tracks organic rankings.',
    status: 'public',
    revision: 2,
    sha256: 'a'.repeat(64),
    published_at: '2026-11-27T00:00:00.000Z',
    mission: {
      goal: 'Grow organic search traffic across marketing pages',
      audience: 'B2B SaaS founders',
      context: 'Focus on high-intent product and comparison pages.',
      success_criteria: ['Fix crawl blockers', 'Increase non-brand clicks by 20%'],
      constraints: ['Never modify production DNS', 'Prefer existing landing pages'],
    },
    soul: {
      summary: 'Run technical audits before recommending content updates.',
      instructions: 'Always cite Search Console metrics before proposing rewrites.',
      objectives: ['Identify indexation issues', 'Prioritise top revenue pages'],
      skill_orchestration: [
        {
          skill_slug: 'seo-audit',
          when: 'Start every engagement with a crawl check',
          order: 0,
          apps: ['google-search-console', 'notion'],
        },
        {
          skill_slug: 'keyword-research',
          when: 'Run after technical blockers are cleared',
          order: 1,
        },
      ],
      guardrails: ['Never edit production DNS without approval.'],
      required_inputs: ['Primary domain URL', 'Target regions'],
      output_standard: 'Concise Markdown report with prioritized action items.',
      routines: ['Review weekly impressions delta', 'Check sitemap status'],
    },
    skills: [
      {
        skill_slug: 'seo-audit',
        name: 'SEO Audit',
        description: 'Technical SEO checks',
        reason: 'Core audit workflow',
      },
      {
        skill_slug: 'keyword-research',
        name: null,
        description: null,
        reason: 'Find high-intent queries',
      },
    ],
    apps: [
      {
        app_slug: 'notion',
        relation: 'works_with',
        connectable: true,
        note: 'Store weekly reports',
      },
      {
        app_slug: 'ahrefs',
        relation: 'requires',
        connectable: false,
        note: 'Backlink profile analysis',
      },
    ],
  };

  it('round-trips a full persona through renderPersonaSoulMarkdown and parsePersonaSoulMarkdown', () => {
    const rendered = renderPersonaSoulMarkdown(fullInput);
    expect(rendered).toContain('spec_version: "0.1"');
    expect(rendered).toContain('`notion` (works_with, managed connection)');
    expect(rendered).toContain('`ahrefs` (requires, native plugin or vendor route)');
    expect(rendered).not.toMatch(/schedule:/i);

    const parsed = parsePersonaSoulMarkdown(rendered);
    expect(parsed.spec_version).toBe('0.1');
    expect(parsed.slug).toBe('seo-specialist');
    expect(parsed.name).toBe('SEO Specialist');
    expect(parsed.description).toBe('Audits technical SEO and tracks organic rankings.');
    expect(parsed.status).toBe('public');
    expect(parsed.revision).toBe(2);
    expect(parsed.sha256).toBe('a'.repeat(64));
    expect(parsed.published_at).toBe('2026-11-27T00:00:00.000Z');
    expect(parsed.mission).toEqual(fullInput.mission);
    expect(parsed.soul).toEqual(fullInput.soul);
    expect(parsed.skills).toEqual([
      {
        skill_slug: 'seo-audit',
        name: 'SEO Audit',
        description: null,
        reason: 'Core audit workflow',
      },
      {
        skill_slug: 'keyword-research',
        name: null,
        description: null,
        reason: 'Find high-intent queries',
      },
    ]);
    expect(parsed.apps).toEqual(fullInput.apps);

    // Re-rendering the parsed output produces byte-for-byte identical markdown
    const rerendered = renderPersonaSoulMarkdown(parsed);
    expect(rerendered).toBe(rendered);
  });

  it('round-trips a minimal persona with no apps, no description, and a single-paragraph soul', () => {
    const minimal: RenderPersonaSoulInput = {
      slug: 'code-reviewer',
      name: 'Code Reviewer',
      mission: { goal: 'Catch correctness and security bugs before merge' },
      soul: { summary: 'Review diffs systematically for edge cases.' },
      skills: [{ skill_slug: 'diff-review', name: null, description: null, reason: null }],
      apps: [],
    };
    const rendered = renderPersonaSoulMarkdown(minimal);
    const parsed = parsePersonaSoulMarkdown(rendered);

    expect(parsed.spec_version).toBeUndefined();
    expect(parsed.slug).toBe('code-reviewer');
    expect(parsed.name).toBe('Code Reviewer');
    expect(parsed.description).toBeNull();
    expect(parsed.mission).toEqual({ goal: 'Catch correctness and security bugs before merge' });
    expect(parsed.soul).toEqual({ summary: 'Review diffs systematically for edge cases.' });
    expect(parsed.skills).toEqual([
      { skill_slug: 'diff-review', name: null, description: null, reason: null },
    ]);
    expect(parsed.apps).toEqual([]);
    expect(renderPersonaSoulMarkdown(parsed)).toBe(rendered);
  });

  it('supports custom connectable route labels and parses them cleanly', () => {
    const rendered = renderPersonaSoulMarkdown(fullInput, {
      connectableRouteLabel: 'connectable via Unisoul',
    });
    expect(rendered).toContain('`notion` (works_with, connectable via Unisoul)');
    const parsed = parsePersonaSoulMarkdown(rendered);
    expect(parsed.apps[0]?.connectable).toBe(true);
    expect(parsed.apps[1]?.connectable).toBe(false);
  });

  it('round-trips explicit ### Summary and ### Instructions subheadings without ambiguity', () => {
    const rendered = renderPersonaSoulMarkdown(fullInput, { explicitSoulSubheadings: true });
    expect(rendered).toContain('### Summary\n\nRun technical audits');
    expect(rendered).toContain('### Instructions\n\nAlways cite Search Console');

    const parsed = parsePersonaSoulMarkdown(rendered);
    expect(parsed.soul).toEqual(fullInput.soul);
    expect(renderPersonaSoulMarkdown(parsed, { explicitSoulSubheadings: true })).toBe(rendered);

    // Instructions-only persona with multiple paragraphs (no summary) round-trips cleanly
    const instructionsOnly: RenderPersonaSoulInput = {
      spec_version: PERSONA_SPEC_VERSION,
      slug: 'incident-commander',
      name: 'Incident Commander',
      mission: { goal: 'Coordinate production incident response' },
      soul: {
        instructions:
          'First verify customer impact.\n\nSecond open an incident channel and assign a scribe.',
        output_standard: 'Timestamped status updates every 15 minutes.',
      },
      skills: [{ skill_slug: 'incident-triage', name: null, description: null, reason: null }],
      apps: [],
    };
    const renderedInstructions = renderPersonaSoulMarkdown(instructionsOnly, {
      explicitSoulSubheadings: true,
    });
    expect(renderedInstructions).not.toContain('### Summary');
    expect(renderedInstructions).toContain('### Instructions');

    const parsedInstructions = parsePersonaSoulMarkdown(renderedInstructions);
    expect(parsedInstructions.soul).toEqual(instructionsOnly.soul);
    expect(renderPersonaSoulMarkdown(parsedInstructions, { explicitSoulSubheadings: true })).toBe(
      renderedInstructions,
    );

    // Summary-only persona with explicit subheading round-trips cleanly
    const summaryOnly: RenderPersonaSoulInput = {
      spec_version: PERSONA_SPEC_VERSION,
      slug: 'release-notes',
      name: 'Release Notes Writer',
      mission: { goal: 'Draft clear customer-facing release notes' },
      soul: {
        summary: 'Focus on user-visible changes and upgrade notes.',
      },
      skills: [{ skill_slug: 'changelog-draft', name: null, description: null, reason: null }],
      apps: [],
    };
    const renderedSummary = renderPersonaSoulMarkdown(summaryOnly, {
      explicitSoulSubheadings: true,
    });
    expect(renderedSummary).toContain('### Summary');
    expect(renderedSummary).not.toContain('### Instructions');
    const parsedSummary = parsePersonaSoulMarkdown(renderedSummary);
    expect(parsedSummary.soul).toEqual(summaryOnly.soul);
    expect(renderPersonaSoulMarkdown(parsedSummary, { explicitSoulSubheadings: true })).toBe(
      renderedSummary,
    );
  });

  it('handles CRLF line endings and BOM prefix', () => {
    const crlf = '\uFEFF' + renderPersonaSoulMarkdown(fullInput).replace(/\n/g, '\r\n');
    const parsed = parsePersonaSoulMarkdown(crlf);
    expect(parsed.slug).toBe('seo-specialist');
    expect(parsed.mission.goal).toBe(fullInput.mission.goal);
  });

  it('maps the deprecated draft status onto private', () => {
    const rendered = renderPersonaSoulMarkdown({ ...fullInput, status: 'draft' });
    expect(rendered).toContain('status: private');
    expect(parsePersonaSoulMarkdown(rendered).status).toBe('private');

    const published = renderPersonaSoulMarkdown(fullInput).replace(
      'status: public',
      'status: published',
    );
    expect(parsePersonaSoulMarkdown(published).status).toBe('public');

    const incomplete = renderPersonaSoulMarkdown(fullInput).replace(
      'status: public',
      'status: incomplete',
    );
    expect(parsePersonaSoulMarkdown(incomplete).status).toBe('private');
  });

  it('throws PersonaError on missing or malformed frontmatter', () => {
    expect(() => parsePersonaSoulMarkdown('# No Frontmatter')).toThrow(PersonaError);
    expect(() => parsePersonaSoulMarkdown('---\nname: "Broken"\n# Missing closing fence')).toThrow(
      PersonaError,
    );
    expect(() => parsePersonaSoulMarkdown('---\nname: "No Slug"\n---\n# No Slug\n')).toThrow(
      PersonaError,
    );
  });
});
