import { parse } from 'yaml';

export interface ParsedSkillFrontmatter {
  name: string | null;
  description: string | null;
  license: string | null;
  data: Record<string, string>;
  error: string | null;
}

const NAME_MAX = 80;
const DESCRIPTION_MAX = 4000;
const VALUE_MAX = 500;
const KEY_MAX = 20;

/** `>-`, `|`, and the other YAML block markers with no following text. */
export function isBareYamlBlockIndicator(value: string | null | undefined): boolean {
  return /^[>|][+-]?$/.test((value ?? '').trim());
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * YAML threw. Read the plain `name:` and `description:` lines. A heading-only
 * file never reaches this, because it has no frontmatter block.
 */
function plainFrontmatter(block: string): ParsedSkillFrontmatter {
  let name: string | null = null;
  let description: string | null = null;
  let license: string | null = null;
  for (const line of block.split('\n')) {
    const match = /^(name|description|license|licence):\s*(.+)$/.exec(line.trim());
    if (!match?.[1] || match[2] === undefined) {
      continue;
    }
    const value = unquote(match[2]);
    if (match[1] === 'name') {
      name = value;
    } else if (match[1] === 'description') {
      description = value;
    } else {
      license = value;
    }
  }
  const data: Record<string, string> = {};
  if (name) {
    data.name = name.slice(0, NAME_MAX);
  }
  if (description) {
    data.description = description.slice(0, DESCRIPTION_MAX);
  }
  if (license) {
    data.license = license.slice(0, VALUE_MAX);
  }
  if (!name || name.length > NAME_MAX || /[\r\n]/.test(name)) {
    return {
      name: null,
      description: description?.slice(0, DESCRIPTION_MAX) ?? null,
      license,
      data,
      error: 'invalid_frontmatter',
    };
  }
  if (!description) {
    return { name, description: null, license, data, error: 'invalid_frontmatter' };
  }
  return {
    name,
    description: description.slice(0, DESCRIPTION_MAX),
    license,
    data,
    error: null,
  };
}

function asFrontmatterString(value: unknown, limit: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || isBareYamlBlockIndicator(trimmed)) {
    return null;
  }
  return trimmed.slice(0, limit);
}

/**
 * Drop a BOM, leading whitespace, and leading HTML comments so a generated
 * `SKILL.md` can open with `<!-- ... -->` and still have YAML frontmatter.
 */
function frontmatterSource(markdown: string): string {
  let text = markdown.replace(/^\uFEFF/, '');
  for (;;) {
    text = text.trimStart();
    if (!text.startsWith('<!--')) {
      return text;
    }
    const end = text.indexOf('-->');
    if (end < 0) {
      return text;
    }
    text = text.slice(end + 3);
  }
}

/**
 * YAML frontmatter for Agent Skills. Uses the YAML failsafe schema so block
 * scalars (`>`, `>-`, `|`) and quotes become strings, and nothing is executed.
 */
export function parseSkillFrontmatter(markdown: string): ParsedSkillFrontmatter {
  const text = frontmatterSource(markdown);
  if (!text.startsWith('---')) {
    return { name: null, description: null, license: null, data: {}, error: 'invalid_frontmatter' };
  }
  const end = text.indexOf('\n---', 3);
  if (end < 0) {
    return { name: null, description: null, license: null, data: {}, error: 'invalid_frontmatter' };
  }
  const block = text.slice(text.indexOf('\n') + 1, end);
  let parsed: unknown;
  try {
    parsed = parse(block, { schema: 'failsafe', maxAliasCount: 0 });
  } catch {
    return plainFrontmatter(block);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { name: null, description: null, license: null, data: {}, error: 'invalid_frontmatter' };
  }
  const data: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (Object.keys(data).length >= KEY_MAX || !/^[A-Za-z0-9_-]+$/.test(key)) {
      continue;
    }
    const limit = key === 'description' ? DESCRIPTION_MAX : VALUE_MAX;
    const list =
      Array.isArray(value) && (key === 'tags' || key === 'category')
        ? value.filter((item): item is string => typeof item === 'string').join(', ')
        : null;
    const textValue = list ? list.slice(0, limit) : asFrontmatterString(value, limit);
    if (textValue) {
      data[key] = textValue;
    }
  }
  const name = data.name ?? '';
  const description = data.description ?? '';
  const license = data.license ?? data.licence ?? null;
  if (!name || name.length > NAME_MAX || /[\r\n]/.test(name)) {
    return {
      name: null,
      description: description || null,
      license,
      data,
      error: 'invalid_frontmatter_name',
    };
  }
  if (!description) {
    return { name, description: null, license, data, error: 'invalid_frontmatter_description' };
  }
  return {
    name,
    description: description.slice(0, DESCRIPTION_MAX),
    license,
    data,
    error: null,
  };
}
