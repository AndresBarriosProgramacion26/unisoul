import { describe, expect, it } from 'vitest';
import {
  assertPersonaPublishable,
  assertValidSoulInput,
  buildPersonaAppSetupInstructions,
  buildPersonaInstallInstructions,
  containsStringifiedObject,
  evaluatePersonaChecklist,
  evaluatePersonaPublishReadiness,
  formatReadinessSummary,
  isPlaceholderText,
  normalizeMission,
  normalizeSoul,
  PersonaError,
  resolvePersonaAuthor,
} from '../src/index.js';

describe('persona-spec host-neutral checklist and readiness', () => {
  it('uses host-neutral wording by default', () => {
    const apps = [
      {
        app_slug: 'notion',
        relation: 'works_with' as const,
        connection_mode: 'reference' as const,
        desired_connection_mode: 'managed' as const,
        connectable: true,
        connect_ready: true,
      },
      {
        app_slug: 'ahrefs',
        relation: 'requires' as const,
        connection_mode: 'reference' as const,
        desired_connection_mode: 'managed' as const,
        connectable: false,
        connect_ready: false,
      },
    ];

    const summary = formatReadinessSummary(apps);
    expect(summary).not.toContain('Unisoul');
    expect(summary).toContain('1 of these 2 apps');

    const setup = buildPersonaAppSetupInstructions(apps);
    expect(setup[0]?.connect_via).toBe('managed');
    expect(setup[0]?.instruction).not.toContain('aa__');
    expect(setup[0]?.instruction).not.toContain('Unisoul');
    expect(setup[1]?.connect_via).toBe('native_or_vendor');
    expect(setup[1]?.instruction).not.toContain('Unisoul');

    const install = buildPersonaInstallInstructions('SEO Specialist', apps);
    expect(install).not.toContain('aa__');
    expect(install).not.toContain('Unisoul');
    expect(install).toContain('do not define a schedule');
  });

  it('supports custom host callbacks for Connect / platform branding', () => {
    const apps = [
      {
        app_slug: 'notion',
        relation: 'works_with' as const,
        connection_mode: 'reference' as const,
        connectable: true,
        connect_ready: true,
      },
    ];
    const setup = buildPersonaAppSetupInstructions(apps, {
      managedConnectVia: 'unisoul',
      formatAppSetupInstruction: (app) =>
        `Connect ${app.app_slug} via custom host flow (${app.relation}).`,
    });
    expect(setup[0]?.connect_via).toBe('unisoul');
    expect(setup[0]?.instruction).toBe('Connect notion via custom host flow (works_with).');
  });

  it('evaluates checklist and publish readiness with customizable private-skill blocker', () => {
    const empty = evaluatePersonaChecklist({
      mission: normalizeMission('TBD'),
      skills: [],
      soul: null,
    });
    expect(empty.complete).toBe(false);
    expect(empty.missing_items.map((item) => item.field)).toEqual(['mission', 'skills', 'soul']);

    const blocked = evaluatePersonaPublishReadiness({
      mission: normalizeMission({ goal: 'Audit SEO weekly' }),
      soul: normalizeSoul({ summary: 'Check crawl errors first.' }),
      skills: [{ skill_slug: 'my-private', origin: 'user' }],
    });
    expect(blocked.publishable).toBe(false);
    expect(blocked.blockers[0]).not.toContain('aa__publish_persona');

    expect(() =>
      assertPersonaPublishable({
        mission: normalizeMission({ goal: 'Audit SEO weekly' }),
        soul: normalizeSoul({ summary: 'Check crawl errors first.' }),
        skills: [{ skill_slug: 'my-private', origin: 'user' }],
      }),
    ).toThrow(PersonaError);
  });

  it('detects placeholders and rejects stringified objects', () => {
    expect(isPlaceholderText('TODO')).toBe(true);
    expect(isPlaceholderText('Ship weekly digest')).toBe(false);
    expect(containsStringifiedObject('[object Object]')).toBe(true);
    expect(() => assertValidSoulInput({ summary: '[object Object]' })).toThrow(PersonaError);
  });

  it('resolves author credit with host-neutral default and optional override', () => {
    expect(resolvePersonaAuthor({ ownerDisplayName: 'Ben', ownerIsAdmin: true })).toEqual({
      display_name: 'Official',
      is_official: true,
    });
    expect(
      resolvePersonaAuthor(
        { ownerDisplayName: 'Ben', ownerIsAdmin: true },
        { officialAuthorName: 'Unisoul' },
      ),
    ).toEqual({
      display_name: 'Unisoul',
      is_official: true,
    });
  });
});
