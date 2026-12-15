import type { LicenceAttribution, RevocationInfo } from './types.js';

/** Any non-success answer from the directory, or a response the client could not trust. */
export class DirectoryError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;
  readonly requestId: string | null;

  constructor(
    status: number,
    code: string,
    message: string,
    options: { details?: Record<string, unknown>; requestId?: string | null } = {},
  ) {
    super(message);
    this.name = 'DirectoryError';
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.requestId = options.requestId ?? null;
  }
}

/** 410: the version was revoked and must not be installed or run. */
export class DirectoryRevokedError extends DirectoryError {
  readonly revocation: RevocationInfo;

  constructor(message: string, revocation: RevocationInfo, requestId: string | null) {
    super(410, 'revoked', message, { requestId });
    this.name = 'DirectoryRevokedError';
    this.revocation = revocation;
  }
}

/**
 * 403 on a bundle download: the skill's licence does not let the directory serve its files.
 * `licence` carries the upstream repository, commit and path to fetch from instead.
 */
export class DirectorySourceFetchError extends DirectoryError {
  readonly licence: LicenceAttribution;

  constructor(message: string, licence: LicenceAttribution, requestId: string | null) {
    super(403, 'source_fetch_required', message, { requestId });
    this.name = 'DirectorySourceFetchError';
    this.licence = licence;
  }
}

/** 429: wait `retryAfterSeconds` before trying again. */
export class DirectoryRateLimitError extends DirectoryError {
  readonly retryAfterSeconds: number | null;

  constructor(message: string, retryAfterSeconds: number | null, requestId: string | null) {
    super(429, 'rate_limited', message, { requestId });
    this.name = 'DirectoryRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The response did not match the contract, or a downloaded file did not match its hash. */
export class DirectoryIntegrityError extends DirectoryError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(0, 'integrity_error', message, { details });
    this.name = 'DirectoryIntegrityError';
  }
}
