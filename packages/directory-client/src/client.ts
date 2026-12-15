import { createHash } from 'node:crypto';
import {
  DirectoryError,
  DirectoryIntegrityError,
  DirectoryRateLimitError,
  DirectoryRevokedError,
  DirectorySourceFetchError,
} from './errors.js';
import {
  asObject,
  checkBundle,
  checkListing,
  checkPage,
  checkPersonaSummary,
  checkPersonaVersion,
  checkSkillSummary,
  checkSkillVersion,
} from './guards.js';
import type {
  LicenceAttribution,
  ListListingsParams,
  ListPersonasParams,
  ListSkillsParams,
  Page,
  PublicListingDetail,
  PublicListingSummary,
  PublicPersonaSummary,
  PublicPersonaVersion,
  PublicSkillSummary,
  PublicSkillVersion,
  RevocationInfo,
  SkillBundleDownload,
} from './types.js';

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<Response>;

export interface DirectoryClientOptions {
  /**
   * Directory origin, without `/public/v1`. Required: the contract's host is provisional
   * and nothing serves `/public/v1` yet, so the caller names the directory explicitly.
   */
  baseUrl: string;
  /** Defaults to `globalThis.fetch`. Pass `createFixtureFetch()` to work offline. */
  fetch?: FetchLike;
  /** Sent as `User-Agent` where the runtime allows it. */
  userAgent?: string;
}

export interface RequestOptions {
  signal?: AbortSignal;
}

export interface VerifiedSkillBundle extends SkillBundleDownload {
  /** `X-Manifest-Sha256` from the response, when sent. Always equal to `manifest_sha256`. */
  manifest_sha256_header: string | null;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function slugPath(slug: string): string {
  if (!SLUG.test(slug)) {
    throw new DirectoryError(400, 'invalid_slug', `"${slug}" is not a valid slug.`);
  }
  return slug;
}

function revisionPath(revision: number): string {
  if (!Number.isInteger(revision) || revision < 1) {
    throw new DirectoryError(400, 'invalid_revision', 'revision must be a positive integer.');
  }
  return String(revision);
}

function query(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') {
      continue;
    }
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Read-only client for `/public/v1`. Every JSON response is shape-checked against the
 * fields the contract requires, and bundle downloads are hash-checked file by file.
 */
export class DirectoryClient {
  readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly userAgent: string | undefined;

  constructor(options: DirectoryClientOptions) {
    let parsed: URL;
    try {
      parsed = new URL(options.baseUrl);
    } catch {
      throw new DirectoryError(0, 'invalid_base_url', `"${options.baseUrl}" is not a valid URL.`);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new DirectoryError(0, 'invalid_base_url', 'The directory URL must use https or http.');
    }
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (!fetchImpl) {
      throw new DirectoryError(0, 'no_fetch', 'No fetch implementation is available.');
    }
    this.fetchImpl = fetchImpl;
    this.userAgent = options.userAgent;
  }

  private async request(
    path: string,
    accept: string,
    options: RequestOptions = {},
  ): Promise<Response> {
    const headers: Record<string, string> = { accept };
    if (this.userAgent) {
      headers['user-agent'] = this.userAgent;
    }
    const response = await this.fetchImpl(`${this.baseUrl}/public/v1${path}`, {
      method: 'GET',
      headers,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (!response.ok) {
      throw await this.toError(response);
    }
    return response;
  }

  private async toError(response: Response): Promise<DirectoryError> {
    const requestId = response.headers.get('x-request-id');
    let body: Record<string, unknown> | null = null;
    try {
      body = asObject(await response.json(), 'error response');
    } catch {
      body = null;
    }
    const error =
      body && typeof body.error === 'object' && body.error
        ? (body.error as Record<string, unknown>)
        : null;
    const code = typeof error?.code === 'string' ? error.code : `http_${response.status}`;
    const message =
      typeof error?.message === 'string'
        ? error.message
        : `Directory request failed with HTTP ${response.status}.`;
    if (response.status === 410 && body && typeof body.revocation === 'object' && body.revocation) {
      return new DirectoryRevokedError(message, body.revocation as RevocationInfo, requestId);
    }
    if (response.status === 403 && body && typeof body.licence === 'object' && body.licence) {
      return new DirectorySourceFetchError(message, body.licence as LicenceAttribution, requestId);
    }
    if (response.status === 429) {
      const retry = Number(response.headers.get('retry-after'));
      return new DirectoryRateLimitError(
        message,
        Number.isFinite(retry) && retry >= 0 ? retry : null,
        requestId,
      );
    }
    const details =
      error?.details && typeof error.details === 'object'
        ? (error.details as Record<string, unknown>)
        : undefined;
    return new DirectoryError(response.status, code, message, {
      requestId,
      ...(details ? { details } : {}),
    });
  }

  private async json<T>(
    path: string,
    check: (value: unknown, where: string) => void,
    options?: RequestOptions,
  ): Promise<T> {
    const response = await this.request(path, 'application/json', options);
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      throw new DirectoryIntegrityError(`GET ${path} did not return JSON.`);
    }
    check(value, `GET ${path.split('?')[0]}`);
    return value as T;
  }

  async listListings(
    params: ListListingsParams = {},
    options?: RequestOptions,
  ): Promise<Page<PublicListingSummary>> {
    return this.json(
      `/listings${query(params)}`,
      (value, where) => checkPage(value, where, checkListing),
      options,
    );
  }

  async getListing(slug: string, options?: RequestOptions): Promise<PublicListingDetail> {
    return this.json(`/listings/${slugPath(slug)}`, checkListing, options);
  }

  async listPersonas(
    params: ListPersonasParams = {},
    options?: RequestOptions,
  ): Promise<Page<PublicPersonaSummary>> {
    return this.json(
      `/personas${query(params)}`,
      (value, where) => checkPage(value, where, checkPersonaSummary),
      options,
    );
  }

  /** Latest published version, or one immutable revision when `revision` is set. */
  async getPersona(
    slug: string,
    opts: { revision?: number } & RequestOptions = {},
  ): Promise<PublicPersonaVersion> {
    const path =
      opts.revision === undefined
        ? `/personas/${slugPath(slug)}`
        : `/personas/${slugPath(slug)}/versions/${revisionPath(opts.revision)}`;
    return this.json(path, checkPersonaVersion, opts);
  }

  /** Portable soul.md text (Persona Spec v0). */
  async getPersonaSoulMd(
    slug: string,
    opts: { revision?: number } & RequestOptions = {},
  ): Promise<string> {
    const params = opts.revision === undefined ? '' : `?revision=${revisionPath(opts.revision)}`;
    const response = await this.request(
      `/personas/${slugPath(slug)}/soul.md${params}`,
      'text/markdown',
      opts,
    );
    return response.text();
  }

  async listSkills(
    params: ListSkillsParams = {},
    options?: RequestOptions,
  ): Promise<Page<PublicSkillSummary>> {
    return this.json(
      `/skills${query(params)}`,
      (value, where) => checkPage(value, where, checkSkillSummary),
      options,
    );
  }

  /** Latest published version metadata, or one immutable revision when `revision` is set. */
  async getSkill(
    slug: string,
    opts: { revision?: number } & RequestOptions = {},
  ): Promise<PublicSkillVersion> {
    const path =
      opts.revision === undefined
        ? `/skills/${slugPath(slug)}`
        : `/skills/${slugPath(slug)}/versions/${revisionPath(opts.revision)}`;
    return this.json(path, checkSkillVersion, opts);
  }

  /**
   * Download a whole skill revision as JSON and check every file against its SHA-256.
   * Throws `DirectorySourceFetchError` when the licence only allows fetching from the
   * publisher, and `DirectoryRevokedError` when the revision was revoked.
   */
  async downloadSkillBundle(
    slug: string,
    revision: number,
    options?: RequestOptions,
  ): Promise<VerifiedSkillBundle> {
    const path = `/skills/${slugPath(slug)}/versions/${revisionPath(revision)}/bundle?format=json`;
    const response = await this.request(path, 'application/json', options);
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      throw new DirectoryIntegrityError(`GET ${path} did not return JSON.`);
    }
    checkBundle(value, 'skill bundle');
    const bundle = value as SkillBundleDownload;
    if (bundle.slug !== slug || bundle.revision !== revision) {
      throw new DirectoryIntegrityError(
        `Asked for ${slug}@${revision} but the bundle is ${bundle.slug}@${bundle.revision}.`,
      );
    }
    const header = response.headers.get('x-manifest-sha256');
    if (header !== null && header !== bundle.manifest_sha256) {
      throw new DirectoryIntegrityError(
        'X-Manifest-Sha256 does not match the bundle manifest_sha256.',
      );
    }
    const seen = new Set<string>();
    for (const file of bundle.files) {
      if (seen.has(file.path)) {
        throw new DirectoryIntegrityError(`Bundle lists ${file.path} more than once.`);
      }
      seen.add(file.path);
      const bytes = Buffer.from(file.content, file.encoding === 'base64' ? 'base64' : 'utf8');
      if (sha256Hex(bytes) !== file.sha256) {
        throw new DirectoryIntegrityError(`Bundle file ${file.path} does not match its SHA-256.`, {
          path: file.path,
        });
      }
    }
    return { ...bundle, manifest_sha256_header: header };
  }
}

export function createDirectoryClient(options: DirectoryClientOptions): DirectoryClient {
  return new DirectoryClient(options);
}
