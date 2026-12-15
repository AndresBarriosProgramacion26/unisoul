import { createHash } from 'node:crypto';
import type { PersonaMission, PersonaSoul } from './types.js';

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

export interface PersonaVersionHashInput {
  mission: PersonaMission;
  soul: PersonaSoul | null;
  skills: Array<{
    skill_id: string;
    skill_version_id: string;
    skill_slug: string;
    sort_order: number;
    reason?: string | null;
  }>;
  apps: Array<{
    app_slug: string;
    relation: string;
    connection_mode: string;
    desired_connection_mode: string;
    switch_to_managed_when_ready: boolean;
    note?: string | null;
  }>;
  /**
   * Pinned knowledge entries. Omitted from the canonical payload when missing or empty,
   * so a persona with no knowledge hashes byte-identically to the pre-knowledge payload.
   */
  knowledge?: Array<{
    id: string;
    entry_sha256: string;
  }>;
}

export function hashPersonaVersion(input: PersonaVersionHashInput): string {
  const payload: Record<string, unknown> = {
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
  };
  if (input.knowledge && input.knowledge.length > 0) {
    payload.knowledge = [...input.knowledge]
      .sort((left, right) => left.id.localeCompare(right.id))
      .map((item) => ({
        id: item.id,
        entry_sha256: item.entry_sha256,
      }));
  }
  return sha256Hex(canonicalJson(payload));
}
