import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FetchLike } from './client.js';

/** One canned response. `body_file` is relative to the fixtures folder. */
export interface FixtureRoute {
  /** OpenAPI operationId this response belongs to. */
  operation: string;
  method: 'GET';
  path: string;
  /** Request query values that must match. Keys not listed are ignored. */
  query?: Record<string, string>;
  status: number;
  content_type: string;
  headers?: Record<string, string>;
  body_file: string;
}

export interface FixtureSet {
  dir: string;
  routes: FixtureRoute[];
}

/** Origin used with `createFixtureFetch`. Any URL works; this one makes fixture mode obvious in logs. */
export const FIXTURE_BASE_URL = 'https://directory.fixtures.invalid';

/** Folder of the contract fixtures shipped with this package. */
export function contractFixturesDir(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'public-v1');
}

export function loadFixtureSet(dir: string = contractFixturesDir()): FixtureSet {
  const manifest = JSON.parse(readFileSync(join(dir, 'routes.json'), 'utf8')) as {
    routes: FixtureRoute[];
  };
  return { dir, routes: manifest.routes };
}

function notFound(path: string): Response {
  return new Response(
    JSON.stringify({ error: { code: 'not_found', message: `No fixture for ${path}.` } }),
    { status: 404, headers: { 'content-type': 'application/json' } },
  );
}

/**
 * A `fetch` that answers `/public/v1` requests from fixture files, for offline use and
 * tests. Lists are returned as stored; search and filter parameters are not applied.
 */
export function createFixtureFetch(set: FixtureSet = loadFixtureSet()): FetchLike {
  return async (input, init) => {
    const url = new URL(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    let best: FixtureRoute | null = null;
    let bestScore = -1;
    for (const route of set.routes) {
      if (route.method !== method || route.path !== url.pathname) {
        continue;
      }
      const wanted = Object.entries(route.query ?? {});
      if (!wanted.every(([key, value]) => url.searchParams.get(key) === value)) {
        continue;
      }
      if (wanted.length > bestScore) {
        best = route;
        bestScore = wanted.length;
      }
    }
    if (!best) {
      return notFound(url.pathname);
    }
    const body = readFileSync(join(set.dir, best.body_file));
    return new Response(body, {
      status: best.status,
      headers: {
        'content-type': best.content_type,
        'x-request-id': `fixture-${best.operation}`,
        ...best.headers,
      },
    });
  };
}
