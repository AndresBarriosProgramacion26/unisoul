import { describe, expect, it } from 'vitest';
import {
  buildSkillBundle,
  evaluateCommunityAutoPublish,
  evaluateCommunityLicence,
  normalizeSkillMd,
  parseSkillFrontmatter,
  resolveSkillLicence,
  scanSkillFiles,
  skillTextDiff,
} from '../src/index.js';

describe('@unisoul-ai/skills-core standalone primitives', () => {
  it('parses frontmatter, scans files, and builds a user skill bundle', () => {
    const skillMd = `---
name: SEO Audit
description: Checks crawlability and indexation issues.
license: MIT
---

# SEO Audit

Inspect robots.txt and sitemaps first.
`;
    const fm = parseSkillFrontmatter(skillMd);
    expect(fm.name).toBe('SEO Audit');
    expect(fm.description).toBe('Checks crawlability and indexation issues.');

    const scan = scanSkillFiles([{ path: 'SKILL.md', bytes: Buffer.from(skillMd, 'utf8') }]);
    expect(scan.ok).toBe(true);

    const bundle = buildSkillBundle({
      slug: 'seo-audit',
      files: [{ path: 'SKILL.md', content: skillMd }],
    });
    expect(bundle.slug).toBe('seo-audit');
    expect(bundle.contentSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('evaluates licences, community auto-publish, normalization, and diffs', () => {
    expect(
      resolveSkillLicence({
        sourceLicense: 'MIT',
        frontmatterLicense: 'MIT',
        licenseFileText:
          'Permission is hereby granted, free of charge, to any person obtaining a copy',
      }).licenseSpdx,
    ).toBe('MIT');
    expect(evaluateCommunityLicence({ licenseSpdx: 'Apache-2.0' }).allowed).toBe(true);

    const skillMd = `---
name: SEO Audit
description: Audits technical SEO issues.
license: MIT
---

# SEO Audit

Inspect robots.txt and sitemaps first.
`;
    const fm = parseSkillFrontmatter(skillMd);
    const scan = scanSkillFiles([{ path: 'SKILL.md', bytes: Buffer.from(skillMd, 'utf8') }]);
    const policy = evaluateCommunityAutoPublish({
      frontmatter: fm,
      bodyText: skillMd,
      licenseSpdx: 'MIT',
      scan,
    });
    expect(policy.decision).toBe('auto_publish');

    expect(normalizeSkillMd('\uFEFFhello  \r\nworld\r\n')).toBe('hello\nworld');
    const diff = skillTextDiff('line 1\nline 2\n', 'line 1\nline 2 edited\n');
    expect(diff.added).toBe(1);
    expect(diff.removed).toBe(1);
    expect(diff.hunks.length).toBeGreaterThan(0);
  });
});
