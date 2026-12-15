import { createHash } from 'node:crypto';
import type { SkillReleaseManifest } from './types.js';

export function sha256Hex(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([left], [right]) =>
      left.localeCompare(right),
    );
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function manifestSha256(manifest: SkillReleaseManifest): string {
  return sha256Hex(canonicalJson(manifest));
}

export function officialSkillSlug(owner: string, repo: string, skillPath: string): string {
  const dir = skillPath.replace(/\/SKILL\.md$/i, '').replace(/^\.\//, '');
  const raw = `${owner}--${repo}--${dir || 'root'}`.toLowerCase();
  const slug = raw
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
  if (slug.length <= 120) {
    return slug;
  }
  return `${slug.slice(0, 109)}-${sha256Hex(raw).slice(0, 10)}`;
}

export function repositoryUrl(owner: string, repo: string): string {
  return `https://github.com/${owner}/${repo}`;
}

export function skillAttribution(input: {
  owner: string;
  repo: string;
  path: string;
  commitSha: string;
  licenseSpdx: string | null;
}): string {
  return `${input.owner}/${input.repo} @ ${input.commitSha} ${input.path} (${input.licenseSpdx ?? 'unknown'})`;
}
