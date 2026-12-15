import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PERSONA_AVATAR_BG_COLORS,
  PERSONA_CURATED_ICON_IDS,
  PERSONA_SPEC_VERSION,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(here, '..', 'schema', 'persona.v0.schema.json');

describe('persona.v0.schema.json', () => {
  it('is valid JSON Schema Draft 2020-12 with spec_version matching PERSONA_SPEC_VERSION', () => {
    const raw = readFileSync(schemaPath, 'utf8');
    const schema = JSON.parse(raw) as Record<string, unknown>;

    expect(schema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(schema.type).toBe('object');
    expect(schema.required).toEqual([
      'spec_version',
      'slug',
      'name',
      'mission',
      'soul',
      'skills',
      'apps',
    ]);

    const properties = schema.properties as Record<string, Record<string, unknown>>;
    expect(properties.spec_version?.const).toBe(PERSONA_SPEC_VERSION);

    const defs = schema.$defs as Record<string, Record<string, unknown>>;
    const iconProps = (defs.iconAppearance?.properties ?? {}) as Record<
      string,
      Record<string, unknown>
    >;
    expect(iconProps.icon_id?.enum).toEqual([...PERSONA_CURATED_ICON_IDS]);
    expect(iconProps.bg?.enum).toEqual([...PERSONA_AVATAR_BG_COLORS]);
  });
});
