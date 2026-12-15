import { describe, expect, it } from 'vitest';
import {
  buildUserSkillUri,
  bundleManifest,
  isUserSkillUri,
  normaliseUserSkillUri,
  parseUserSkillUri,
  sameUserSkillUri,
} from '../src/index.js';

describe('user skill URIs', () => {
  it('emits the unisoul:// scheme for new links', () => {
    expect(buildUserSkillUri('ws-1', 'release-notes')).toBe('unisoul://skills/ws-1/release-notes');
  });

  it('bundleManifest writes unisoul:// upstream links', () => {
    const manifest = bundleManifest({
      slug: 'release-notes',
      name: 'Release notes',
      description: 'Write release notes',
      files: [],
      contentSha256: 'abc',
      containsScripts: false,
      frontmatter: {},
      revision: 1,
      workspaceId: 'ws-1',
    });
    expect(manifest.source.upstream_url).toBe('unisoul://skills/ws-1/release-notes');
  });

  it('parses new unisoul:// links', () => {
    expect(parseUserSkillUri('unisoul://skills/ws-1/release-notes')).toEqual({
      scheme: 'unisoul',
      workspaceId: 'ws-1',
      slug: 'release-notes',
    });
  });

  it('still parses legacy agent-anything:// links to the same skill', () => {
    const legacy = parseUserSkillUri('agent-anything://skills/ws-1/release-notes');
    const current = parseUserSkillUri('unisoul://skills/ws-1/release-notes');
    expect(legacy).toEqual({
      scheme: 'agent-anything',
      workspaceId: 'ws-1',
      slug: 'release-notes',
    });
    expect(legacy?.workspaceId).toBe(current?.workspaceId);
    expect(legacy?.slug).toBe(current?.slug);
    expect(normaliseUserSkillUri('agent-anything://skills/ws-1/release-notes')).toBe(
      'unisoul://skills/ws-1/release-notes',
    );
    expect(
      sameUserSkillUri(
        'agent-anything://skills/ws-1/release-notes',
        'unisoul://skills/ws-1/release-notes',
      ),
    ).toBe(true);
  });

  it('round-trips build → parse → build for both schemes', () => {
    const built = buildUserSkillUri('workspace', 'my-skill');
    const parsed = parseUserSkillUri(built)!;
    expect(buildUserSkillUri(parsed.workspaceId, parsed.slug)).toBe(built);
    const legacy = parseUserSkillUri('agent-anything://skills/workspace/my-skill')!;
    expect(buildUserSkillUri(legacy.workspaceId, legacy.slug)).toBe(built);
    expect(normaliseUserSkillUri(built)).toBe(built);
  });

  it('rejects other schemes and shapes', () => {
    for (const uri of [
      'https://skills/ws-1/x',
      'unisoul://skills/ws-1',
      'unisoul://skills/ws-1/x/extra',
      'agent-anything://workspace/ws-1/skills/x',
      '',
    ]) {
      expect(isUserSkillUri(uri)).toBe(false);
      expect(normaliseUserSkillUri(uri)).toBeNull();
    }
    expect(sameUserSkillUri('nope', 'nope')).toBe(false);
  });
});
