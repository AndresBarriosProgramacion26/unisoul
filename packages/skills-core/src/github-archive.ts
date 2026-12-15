import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

/**
 * Read selected files from a GitHub codeload tarball in one download instead of
 * one request per file. Only regular files whose repo path is in `wanted` are
 * kept. Symlinks, hard links, directories and device entries are never kept or
 * followed, and a path with `..`, a leading `/` or a backslash is ignored.
 */

export interface RepoArchiveLimits {
  /** Compressed download cap. */
  maxCompressedBytes: number;
  /** Cap on the whole decompressed tar stream, kept or skipped. */
  maxExtractedBytes: number;
  /** Cap on the bytes kept in memory across all wanted files. */
  maxKeptBytes: number;
  /** A single wanted file above this is left out (the caller treats it as unread). */
  maxEntryBytes: number;
}

export const DEFAULT_REPO_ARCHIVE_LIMITS: RepoArchiveLimits = {
  maxCompressedBytes: 200 * 1024 * 1024,
  maxExtractedBytes: 1024 * 1024 * 1024,
  maxKeptBytes: 256 * 1024 * 1024,
  maxEntryBytes: 16 * 1024 * 1024,
};

export class RepoArchiveLimitError extends Error {
  constructor(readonly limit: keyof RepoArchiveLimits) {
    super(`repo archive over ${limit}`);
    this.name = 'RepoArchiveLimitError';
  }
}

export function codeloadTarballUrl(owner: string, repo: string, commitSha: string): string {
  return `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tar.gz/${encodeURIComponent(commitSha)}`;
}

/**
 * Repo-relative path for a tar entry name. Codeload wraps every file in one
 * top-level `{repo}-{sha}/` folder, which is dropped. Unsafe names return null.
 */
export function archiveEntryRepoPath(name: string): string | null {
  if (!name || name.includes('\0') || name.includes('\\') || name.startsWith('/')) {
    return null;
  }
  const segments = name.split('/');
  segments.shift();
  const rest = segments.filter((segment) => segment !== '' && segment !== '.');
  if (rest.length === 0 || rest.some((segment) => segment === '..')) {
    return null;
  }
  return rest.join('/');
}

function readString(block: Buffer, offset: number, length: number): string {
  const slice = block.subarray(offset, offset + length);
  const end = slice.indexOf(0);
  return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8');
}

function readSize(block: Buffer): number {
  const field = block.subarray(124, 136);
  if ((field[0] ?? 0) & 0x80) {
    // Base-256: only sizes that fit a safe integer are accepted.
    let value = 0;
    for (let index = 1; index < field.length; index += 1) {
      value = value * 256 + (field[index] ?? 0);
      if (value > Number.MAX_SAFE_INTEGER) {
        return Number.MAX_SAFE_INTEGER;
      }
    }
    return value;
  }
  const text = readString(block, 124, 12).trim();
  const value = text ? Number.parseInt(text, 8) : 0;
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function paxPath(data: Buffer): string | null {
  let offset = 0;
  let path: string | null = null;
  while (offset < data.length) {
    const space = data.indexOf(0x20, offset);
    if (space === -1) {
      break;
    }
    const length = Number.parseInt(data.subarray(offset, space).toString('utf8'), 10);
    if (!Number.isFinite(length) || length <= 0) {
      break;
    }
    const record = data.subarray(space + 1, offset + length - 1).toString('utf8');
    const equals = record.indexOf('=');
    if (equals > 0 && record.slice(0, equals) === 'path') {
      path = record.slice(equals + 1);
    }
    offset += length;
  }
  return path;
}

/** Streaming tar reader. Keeps only wanted regular files. */
class TarCollector {
  readonly files = new Map<string, Buffer>();
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private state: 'header' | 'data' | 'done' = 'header';
  private remaining = 0;
  private padding = 0;
  private current: {
    path: string | null;
    keep: boolean;
    kind: 'file' | 'pax' | 'longname' | 'skip';
  } | null = null;
  private chunks: Buffer[] = [];
  private nextName: string | null = null;
  private extracted = 0;
  private entrySize = 0;
  private kept = 0;

  constructor(
    private readonly wanted: ReadonlySet<string>,
    private readonly limits: RepoArchiveLimits,
  ) {}

  get done(): boolean {
    return this.state === 'done';
  }

  push(chunk: Buffer): void {
    this.extracted += chunk.length;
    if (this.extracted > this.limits.maxExtractedBytes) {
      throw new RepoArchiveLimitError('maxExtractedBytes');
    }
    this.pending.push(chunk);
    this.pendingBytes += chunk.length;
    this.drain();
  }

  private take(count: number): Buffer {
    const joined = this.pending.length === 1 ? this.pending[0]! : Buffer.concat(this.pending);
    const head = joined.subarray(0, count);
    const tail = joined.subarray(count);
    this.pending = tail.length ? [tail] : [];
    this.pendingBytes = tail.length;
    return head;
  }

  private drain(): void {
    while (this.state !== 'done') {
      if (this.padding > 0) {
        if (this.pendingBytes === 0) {
          return;
        }
        const skip = Math.min(this.padding, this.pendingBytes);
        this.take(skip);
        this.padding -= skip;
        continue;
      }
      if (this.state === 'header') {
        if (this.pendingBytes < 512) {
          return;
        }
        this.startEntry(this.take(512));
        continue;
      }
      if (this.remaining > 0) {
        if (this.pendingBytes === 0) {
          return;
        }
        const piece = this.take(Math.min(this.remaining, this.pendingBytes));
        this.remaining -= piece.length;
        if (
          this.current?.keep ||
          this.current?.kind === 'pax' ||
          this.current?.kind === 'longname'
        ) {
          this.chunks.push(Buffer.from(piece));
        }
        continue;
      }
      this.finishEntry();
    }
  }

  private startEntry(block: Buffer): void {
    if (block.every((byte) => byte === 0)) {
      this.state = 'done';
      return;
    }
    const size = readSize(block);
    const type = String.fromCharCode(block[156] ?? 0);
    const prefix = readString(block, 345, 155);
    const baseName = readString(block, 0, 100);
    const name = this.nextName ?? (prefix ? `${prefix}/${baseName}` : baseName);
    this.nextName = null;
    this.remaining = size;
    this.entrySize = size;
    this.padding = 0;
    this.chunks = [];
    if (type === 'x' || type === 'L') {
      if (size > 64 * 1024) {
        throw new RepoArchiveLimitError('maxEntryBytes');
      }
      this.current = { path: null, keep: false, kind: type === 'x' ? 'pax' : 'longname' };
    } else if (type === '0' || type === '\0' || type === '7') {
      const path = archiveEntryRepoPath(name);
      const keep =
        path !== null &&
        this.wanted.has(path) &&
        size <= this.limits.maxEntryBytes &&
        !this.files.has(path);
      if (keep) {
        this.kept += size;
        if (this.kept > this.limits.maxKeptBytes) {
          throw new RepoArchiveLimitError('maxKeptBytes');
        }
      }
      this.current = { path, keep, kind: 'file' };
    } else {
      // Symlink (2), hard link (1), directory (5), global pax (g) and others.
      this.current = { path: null, keep: false, kind: 'skip' };
    }
    this.state = 'data';
    if (size === 0) {
      this.finishEntry();
    }
  }

  private finishEntry(): void {
    const current = this.current;
    const size = this.chunks.reduce((total, item) => total + item.length, 0);
    if (current?.kind === 'pax') {
      this.nextName = paxPath(Buffer.concat(this.chunks));
    } else if (current?.kind === 'longname') {
      this.nextName = readString(Buffer.concat(this.chunks), 0, size);
    } else if (current?.keep && current.path) {
      this.files.set(current.path, Buffer.concat(this.chunks));
    }
    this.chunks = [];
    this.current = null;
    this.state = 'header';
    // Padding follows the declared size, whether the bytes were kept or skipped.
    this.padding = this.entrySize % 512 === 0 ? 0 : 512 - (this.entrySize % 512);
  }
}

/** Extract the wanted files from a gzip-compressed tar stream. */
export async function extractWantedFromTarGz(
  body: AsyncIterable<Uint8Array>,
  wanted: ReadonlySet<string>,
  options: {
    limits?: RepoArchiveLimits;
    /** Called between chunks; throws to stop (the link-add deadline). */
    assertTime?: () => void;
  } = {},
): Promise<Map<string, Buffer>> {
  const limits = options.limits ?? DEFAULT_REPO_ARCHIVE_LIMITS;
  const collector = new TarCollector(wanted, limits);
  let compressed = 0;
  const checkTime = () => options.assertTime?.();
  async function* counted() {
    for await (const chunk of body) {
      checkTime();
      compressed += chunk.byteLength;
      if (compressed > limits.maxCompressedBytes) {
        throw new RepoArchiveLimitError('maxCompressedBytes');
      }
      yield chunk;
    }
  }
  await pipeline(
    Readable.from(counted()),
    createGunzip(),
    async (source: AsyncIterable<Buffer>) => {
      for await (const chunk of source) {
        checkTime();
        if (!collector.done) {
          collector.push(chunk);
        }
      }
    },
  );
  return collector.files;
}
