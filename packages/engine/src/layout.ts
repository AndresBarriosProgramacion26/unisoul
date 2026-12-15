import { resolve, sep } from 'node:path';
import { EngineError } from './errors.js';

/** File written by the engine. `soul.md` (lower case) is accepted on read. */
export const SOUL_FILE = 'SOUL.md';
export const SOUL_FILE_ALIASES = [SOUL_FILE, 'soul.md'] as const;
export const KNOWLEDGE_INDEX_FILE = 'KNOWLEDGE.md';
export const KNOWLEDGE_DIR = 'knowledge';
export const SKILLS_DIR = 'skills';
export const SKILLS_LOCK_FILE = 'skills.lock.json';

/** Same slug rule as Persona Spec v0 and the public directory contract. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidSlug(value: string): boolean {
  return value.length > 0 && value.length <= 120 && SLUG_PATTERN.test(value);
}

export function assertValidSlug(value: string, label = 'slug'): string {
  if (!isValidSlug(value)) {
    throw new EngineError(
      'invalid_slug',
      `${label} "${value}" must be lower-case letters and numbers separated by single hyphens.`,
    );
  }
  return value;
}

/** Turn a display name into a slug. Returns an empty string when nothing usable remains. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** Resolve `relativePath` under `root`, refusing anything that escapes it. */
export function resolveInside(root: string, relativePath: string): string {
  const base = resolve(root);
  const target = resolve(base, relativePath);
  if (target !== base && !target.startsWith(base + sep)) {
    throw new EngineError('unsafe_path', `Path "${relativePath}" escapes the persona folder.`);
  }
  return target;
}
