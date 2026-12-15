import { DirectoryIntegrityError } from './errors.js';

/**
 * Minimal runtime checks on the fields the contract marks required. The client fails
 * closed when a response drifts from the contract instead of passing bad data on.
 */
type Json = Record<string, unknown>;

export function asObject(value: unknown, where: string): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DirectoryIntegrityError(`${where} must be an object.`);
  }
  return value as Json;
}

export function requireString(obj: Json, key: string, where: string): string {
  const value = obj[key];
  if (typeof value !== 'string') {
    throw new DirectoryIntegrityError(`${where}.${key} must be a string.`);
  }
  return value;
}

export function requireNullableString(obj: Json, key: string, where: string): void {
  if (!(key in obj) || (obj[key] !== null && typeof obj[key] !== 'string')) {
    throw new DirectoryIntegrityError(`${where}.${key} must be a string or null.`);
  }
}

export function requireBoolean(obj: Json, key: string, where: string): void {
  if (typeof obj[key] !== 'boolean') {
    throw new DirectoryIntegrityError(`${where}.${key} must be a boolean.`);
  }
}

export function requireRevision(obj: Json, key: string, where: string): number {
  const value = obj[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new DirectoryIntegrityError(`${where}.${key} must be a positive integer.`);
  }
  return value;
}

export function requireArray(obj: Json, key: string, where: string): unknown[] {
  const value = obj[key];
  if (!Array.isArray(value)) {
    throw new DirectoryIntegrityError(`${where}.${key} must be an array.`);
  }
  return value;
}

export function requireSha256(obj: Json, key: string, where: string): string {
  const value = requireString(obj, key, where);
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new DirectoryIntegrityError(`${where}.${key} must be a SHA-256 hex digest.`);
  }
  return value;
}

export function requireSlug(obj: Json, key: string, where: string): string {
  const value = requireString(obj, key, where);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    throw new DirectoryIntegrityError(`${where}.${key} must be a slug.`);
  }
  return value;
}

export function checkPage(
  value: unknown,
  where: string,
  item: (entry: unknown, at: string) => void,
): void {
  const page = asObject(value, where);
  requireArray(page, 'items', where).forEach((entry, index) =>
    item(entry, `${where}.items[${index}]`),
  );
  requireNullableString(page, 'next_cursor', where);
}

export function checkListing(value: unknown, where: string): void {
  const listing = asObject(value, where);
  requireSlug(listing, 'slug', where);
  requireString(listing, 'name', where);
  requireBoolean(listing, 'official', where);
  requireString(listing, 'auth_class', where);
  requireBoolean(listing, 'connect_ready', where);
  requireArray(listing, 'use_case_tags', where);
}

export function checkRevocation(value: unknown, where: string): void {
  requireBoolean(asObject(value, where), 'revoked', where);
}

export function checkPersonaSummary(value: unknown, where: string): void {
  const persona = asObject(value, where);
  requireSlug(persona, 'slug', where);
  requireString(persona, 'name', where);
  requireString(persona, 'spec_version', where);
  requireRevision(persona, 'revision', where);
  asObject(persona.creator, `${where}.creator`);
  requireArray(persona, 'skills', where).forEach((skill, index) =>
    requireSlug(
      asObject(skill, `${where}.skills[${index}]`),
      'skill_slug',
      `${where}.skills[${index}]`,
    ),
  );
  requireArray(persona, 'apps', where).forEach((app, index) => {
    const at = `${where}.apps[${index}]`;
    const row = asObject(app, at);
    requireSlug(row, 'app_slug', at);
    requireString(row, 'relation', at);
    requireBoolean(row, 'connectable', at);
  });
  requireNullableString(persona, 'published_at', where);
}

export function checkPersonaVersion(value: unknown, where: string): void {
  checkPersonaSummary(value, where);
  const persona = asObject(value, where);
  requireSha256(persona, 'sha256', where);
  asObject(persona.mission, `${where}.mission`);
  requireString(persona, 'soul_md', where);
  checkRevocation(persona.revocation, `${where}.revocation`);
}

export function checkLicence(value: unknown, where: string): void {
  const licence = asObject(value, where);
  requireNullableString(licence, 'license_spdx', where);
  requireBoolean(licence, 'redistributable', where);
  requireString(licence, 'distribution', where);
  requireNullableString(licence, 'attribution', where);
}

export function checkSkillSummary(value: unknown, where: string): void {
  const skill = asObject(value, where);
  requireSlug(skill, 'slug', where);
  requireString(skill, 'name', where);
  requireRevision(skill, 'revision', where);
  requireString(skill, 'publisher_kind', where);
  checkLicence(skill.licence, `${where}.licence`);
  asObject(skill.scan, `${where}.scan`);
  asObject(skill.moderation, `${where}.moderation`);
}

export function checkSkillVersion(value: unknown, where: string): void {
  checkSkillSummary(value, where);
  const skill = asObject(value, where);
  requireSha256(skill, 'manifest_sha256', where);
  requireArray(skill, 'files', where).forEach((file, index) => {
    const at = `${where}.files[${index}]`;
    const row = asObject(file, at);
    requireString(row, 'path', at);
    requireSha256(row, 'sha256', at);
  });
  checkRevocation(skill.revocation, `${where}.revocation`);
}

export function checkBundle(value: unknown, where: string): void {
  const bundle = asObject(value, where);
  requireSlug(bundle, 'slug', where);
  requireRevision(bundle, 'revision', where);
  requireSha256(bundle, 'manifest_sha256', where);
  checkLicence(bundle.licence, `${where}.licence`);
  asObject(bundle.scan, `${where}.scan`);
  requireArray(bundle, 'files', where).forEach((file, index) => {
    const at = `${where}.files[${index}]`;
    const row = asObject(file, at);
    requireString(row, 'path', at);
    requireSha256(row, 'sha256', at);
    requireString(row, 'content', at);
    const encoding = requireString(row, 'encoding', at);
    if (encoding !== 'utf-8' && encoding !== 'base64') {
      throw new DirectoryIntegrityError(`${at}.encoding must be utf-8 or base64.`);
    }
  });
}
