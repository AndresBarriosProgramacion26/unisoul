import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadFixtureSet } from '../src/index.js';
import {
  findOperation,
  loadContract,
  responseFor,
  templateMatches,
  validateSchema,
} from './openapi.js';

const doc = loadContract();
const set = loadFixtureSet();

/** Read operations this client covers. Each needs at least one fixture. */
const CLIENT_OPERATIONS = [
  'listDirectoryListings',
  'getDirectoryListing',
  'listPublicPersonas',
  'getPublicPersona',
  'getPublicPersonaVersion',
  'getPublicPersonaSoulMd',
  'listPublicSkills',
  'getPublicSkill',
  'getPublicSkillVersion',
  'downloadSkillVersionBundle',
];

describe('fixtures match the public directory OpenAPI contract', () => {
  it('has a fixture for every read operation the client calls', () => {
    const covered = new Set(set.routes.map((route) => route.operation));
    expect(CLIENT_OPERATIONS.filter((operation) => !covered.has(operation))).toEqual([]);
  });

  for (const route of set.routes) {
    it(`${route.operation} ${route.status} ${route.path}`, () => {
      const { template, operation } = findOperation(doc, route.operation);
      expect(templateMatches(template, route.path)).toBe(true);
      const response = responseFor(doc, operation, route.status);
      const content = response.content as Record<string, { schema: Record<string, unknown> }>;
      const mediaType = route.content_type.split(';')[0]?.trim() ?? '';
      const key = Object.keys(content).find((type) => type.split(';')[0]?.trim() === mediaType);
      expect(key).toBeDefined();
      const body = readFileSync(join(set.dir, route.body_file), 'utf8');
      if (mediaType === 'application/json') {
        const errors = validateSchema(
          doc,
          (content[key as string] as { schema: Record<string, unknown> }).schema,
          JSON.parse(body),
        );
        expect(errors).toEqual([]);
      } else {
        expect(body.length).toBeGreaterThan(0);
      }
      const declared = Object.keys((response.headers as Record<string, unknown> | undefined) ?? {});
      for (const header of Object.keys(route.headers ?? {})) {
        expect(declared).toContain(header);
      }
    });
  }

  it('the schema checker catches drift', () => {
    const { operation } = findOperation(doc, 'getPublicPersona');
    const response = responseFor(doc, operation, 200);
    const schema =
      (response.content as Record<string, { schema: Record<string, unknown> }>)['application/json']
        ?.schema ?? {};
    const body = JSON.parse(
      readFileSync(join(set.dir, 'personas.launch-desk.json'), 'utf8'),
    ) as Record<string, unknown>;
    delete body.soul_md;
    body.revision = 0;
    body.sha256 = 'not-a-hash';
    const errors = validateSchema(doc, schema, body);
    expect(errors.some((error) => error.includes('soul_md'))).toBe(true);
    expect(errors.some((error) => error.includes('minimum'))).toBe(true);
    expect(errors.some((error) => error.includes('sha256'))).toBe(true);
  });
});
