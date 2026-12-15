import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

/**
 * Just enough JSON Schema (as used in the public directory OpenAPI file) to check
 * fixtures against the contract: $ref, allOf, type (with null), required, properties,
 * items, enum, const, pattern, minimum, minItems, maxItems.
 */
type Schema = Record<string, unknown>;

export const CONTRACT_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  'docs',
  'api',
  'public-directory.openapi.yaml',
);

export interface OpenApiDoc {
  paths: Record<string, Record<string, Schema>>;
  components: { schemas: Record<string, Schema>; responses: Record<string, Schema> };
}

export function loadContract(): OpenApiDoc {
  return parse(readFileSync(CONTRACT_PATH, 'utf8')) as OpenApiDoc;
}

export function resolveRef(doc: OpenApiDoc, ref: string): Schema {
  const parts = ref.replace(/^#\//, '').split('/');
  let node: unknown = doc;
  for (const part of parts) {
    node = (node as Record<string, unknown>)[part];
  }
  if (!node) {
    throw new Error(`Unresolved $ref ${ref}`);
  }
  return node as Schema;
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

export function validateSchema(
  doc: OpenApiDoc,
  schema: Schema,
  value: unknown,
  at = '$',
): string[] {
  if (typeof schema.$ref === 'string') {
    return validateSchema(doc, resolveRef(doc, schema.$ref), value, at);
  }
  const errors: string[] = [];
  if (Array.isArray(schema.allOf)) {
    for (const part of schema.allOf as Schema[]) {
      errors.push(...validateSchema(doc, part, value, at));
    }
  }
  if (schema.type !== undefined) {
    const allowed = Array.isArray(schema.type)
      ? (schema.type as string[])
      : [schema.type as string];
    const actual = typeOf(value);
    const ok = allowed.includes(actual) || (actual === 'integer' && allowed.includes('number'));
    if (!ok) {
      return [...errors, `${at}: expected ${allowed.join('|')}, got ${actual}`];
    }
  }
  if (Array.isArray(schema.enum) && !(schema.enum as unknown[]).includes(value)) {
    errors.push(`${at}: ${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}`);
  }
  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${at}: expected const ${JSON.stringify(schema.const)}`);
  }
  if (
    typeof value === 'string' &&
    typeof schema.pattern === 'string' &&
    !new RegExp(schema.pattern).test(value)
  ) {
    errors.push(`${at}: "${value}" does not match ${schema.pattern}`);
  }
  if (typeof value === 'number' && typeof schema.minimum === 'number' && value < schema.minimum) {
    errors.push(`${at}: ${value} < minimum ${schema.minimum}`);
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const key of (schema.required as string[] | undefined) ?? []) {
      if (!(key in record)) {
        errors.push(`${at}: missing required "${key}"`);
      }
    }
    const props = (schema.properties as Record<string, Schema> | undefined) ?? {};
    for (const [key, child] of Object.entries(props)) {
      if (key in record) {
        errors.push(...validateSchema(doc, child, record[key], `${at}.${key}`));
      }
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errors.push(`${at}: fewer than ${schema.minItems} items`);
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      errors.push(`${at}: more than ${schema.maxItems} items`);
    }
    if (schema.items) {
      value.forEach((item, index) =>
        errors.push(...validateSchema(doc, schema.items as Schema, item, `${at}[${index}]`)),
      );
    }
  }
  return errors;
}

/** Find the operation for `operationId`, returning its path template. */
export function findOperation(
  doc: OpenApiDoc,
  operationId: string,
): { template: string; operation: Schema } {
  for (const [template, item] of Object.entries(doc.paths)) {
    for (const operation of Object.values(item)) {
      if (operation && (operation as Schema).operationId === operationId) {
        return { template, operation: operation as Schema };
      }
    }
  }
  throw new Error(`No operation ${operationId} in the contract`);
}

export function templateMatches(template: string, path: string): boolean {
  const pattern = template.replace(/[.]/g, '\\.').replace(/\{[^}]+\}/g, '[^/]+');
  return new RegExp(`^${pattern}$`).test(path);
}

/** The response object for a status, with `$ref`s to components/responses resolved. */
export function responseFor(doc: OpenApiDoc, operation: Schema, status: number): Schema {
  const responses = operation.responses as Record<string, Schema>;
  const response = responses[String(status)];
  if (!response) {
    throw new Error(`Operation ${String(operation.operationId)} has no ${status} response`);
  }
  return typeof response.$ref === 'string' ? resolveRef(doc, response.$ref) : response;
}
