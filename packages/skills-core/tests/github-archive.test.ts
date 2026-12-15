import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  archiveEntryRepoPath,
  codeloadTarballUrl,
  createGithubClient,
  extractWantedFromTarGz,
  RepoArchiveLimitError,
  SkillScanTimeout,
} from '../src/github.js';

/** Minimal tar writer for tests: ustar headers, optional pax `path`, symlinks. */
function tarEntry(
  name: string,
  body: Buffer | string,
  options: { type?: string; linkname?: string; pax?: boolean } = {},
): Buffer {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const blocks: Buffer[] = [];
  let headerName = name;
  if (options.pax) {
    const record = (key: string, value: string) => {
      const base = ` ${key}=${value}\n`;
      let length = base.length + 1;
      while (`${length}${base}`.length !== length) {
        length = `${length}${base}`.length;
      }
      return `${length}${base}`;
    };
    blocks.push(tarEntry('PaxHeader', record('path', name), { type: 'x' }));
    headerName = name.slice(-90);
  }
  const header = Buffer.alloc(512);
  header.write(headerName.slice(0, 100), 0, 'utf8');
  header.write('0000644\0', 100);
  header.write('0000000\0', 108);
  header.write('0000000\0', 116);
  header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124);
  header.write('00000000000\0', 136);
  header.write(options.type ?? '0', 156);
  if (options.linkname) {
    header.write(options.linkname, 157);
  }
  header.write('ustar\0', 257);
  header.write('00', 263);
  header.fill(0x20, 148, 156);
  let sum = 0;
  for (const byte of header) {
    sum += byte;
  }
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  return Buffer.concat(blocks);
}

function tarGz(entries: Buffer[]): Buffer {
  return gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
}

async function* chunks(buffer: Buffer, size = 777): AsyncIterable<Uint8Array> {
  for (let offset = 0; offset < buffer.length; offset += size) {
    yield buffer.subarray(offset, offset + size);
  }
}

const SHA = 'a'.repeat(40);
const ROOT = `sf-skills-${SHA}`;

describe('repo archive reader', () => {
  it('keeps only wanted regular files and drops the codeload top folder', async () => {
    const longPath = `skills/${'deep/'.repeat(30)}SKILL.md`;
    const archive = tarGz([
      tarEntry('pax_global_header', `52 comment=${SHA}\n`, { type: 'g' }),
      tarEntry(`${ROOT}/`, '', { type: '5' }),
      tarEntry(`${ROOT}/skills/a/SKILL.md`, '---\nname: a\n---\n'),
      tarEntry(`${ROOT}/skills/a/ref.md`, 'x'.repeat(1500)),
      tarEntry(`${ROOT}/skills/a/unwanted.md`, 'nope'),
      tarEntry(`${ROOT}/skills/b/SKILL.md`, '', { type: '2', linkname: '../a/SKILL.md' }),
      tarEntry(`${ROOT}/${longPath}`, 'long', { pax: true }),
      tarEntry(`${ROOT}/../escape/SKILL.md`, 'escape'),
    ]);
    const files = await extractWantedFromTarGz(
      chunks(archive),
      new Set([
        'skills/a/SKILL.md',
        'skills/a/ref.md',
        'skills/b/SKILL.md',
        longPath,
        'escape/SKILL.md',
        '../escape/SKILL.md',
      ]),
    );
    expect([...files.keys()].sort()).toEqual(['skills/a/SKILL.md', 'skills/a/ref.md', longPath]);
    expect(files.get('skills/a/ref.md')?.toString()).toBe('x'.repeat(1500));
    expect(files.get(longPath)?.toString()).toBe('long');
  });

  it('rejects unsafe entry names', () => {
    expect(archiveEntryRepoPath(`${ROOT}/skills/a/SKILL.md`)).toBe('skills/a/SKILL.md');
    expect(archiveEntryRepoPath(`${ROOT}/../x`)).toBeNull();
    expect(archiveEntryRepoPath('/etc/passwd')).toBeNull();
    expect(archiveEntryRepoPath(`${ROOT}/a\\b`)).toBeNull();
    expect(archiveEntryRepoPath(ROOT)).toBeNull();
  });

  it('enforces download, extraction and kept-byte limits', async () => {
    const archive = tarGz([tarEntry(`${ROOT}/a/SKILL.md`, 'y'.repeat(10_000))]);
    const limits = {
      maxCompressedBytes: 1_000_000,
      maxExtractedBytes: 1_000_000,
      maxKeptBytes: 1_000_000,
      maxEntryBytes: 1_000_000,
    };
    await expect(
      extractWantedFromTarGz(chunks(archive), new Set(['a/SKILL.md']), {
        limits: { ...limits, maxCompressedBytes: 10 },
      }),
    ).rejects.toBeInstanceOf(RepoArchiveLimitError);
    await expect(
      extractWantedFromTarGz(chunks(archive), new Set(['a/SKILL.md']), {
        limits: { ...limits, maxExtractedBytes: 2048 },
      }),
    ).rejects.toBeInstanceOf(RepoArchiveLimitError);
    await expect(
      extractWantedFromTarGz(chunks(archive), new Set(['a/SKILL.md']), {
        limits: { ...limits, maxKeptBytes: 100 },
      }),
    ).rejects.toBeInstanceOf(RepoArchiveLimitError);
    const skipped = await extractWantedFromTarGz(chunks(archive), new Set(['a/SKILL.md']), {
      limits: { ...limits, maxEntryBytes: 100 },
    });
    expect(skipped.size).toBe(0);
  });

  it('downloads the tarball pinned to the commit and stops at the deadline', async () => {
    const archive = tarGz([tarEntry(`${ROOT}/a/SKILL.md`, 'skill')]);
    const urls: string[] = [];
    const github = createGithubClient({
      fetchImpl: async (input) => {
        urls.push(String(input));
        return new Response(archive, { status: 200 });
      },
    });
    const files = await github.readArchive?.(
      'forcedotcom',
      'sf-skills',
      SHA,
      new Set(['a/SKILL.md']),
    );
    expect(files?.get('a/SKILL.md')?.toString()).toBe('skill');
    expect(urls).toEqual([codeloadTarballUrl('forcedotcom', 'sf-skills', SHA)]);
    expect(urls[0]).toBe(`https://codeload.github.com/forcedotcom/sf-skills/tar.gz/${SHA}`);

    // A branch name is not a pinned commit.
    expect(await github.readArchive?.('o', 'r', 'main', new Set(['a/SKILL.md']))).toBeNull();

    const failed = createGithubClient({
      fetchImpl: async () => new Response('nope', { status: 404 }),
    });
    expect(await failed.readArchive?.('o', 'r', SHA, new Set(['a/SKILL.md']))).toBeNull();

    let clock = 1_000;
    const late = createGithubClient({
      fetchImpl: async () => new Response(archive, { status: 200 }),
      now: () => clock,
      deadlineAt: 500,
    });
    await expect(late.readArchive?.('o', 'r', SHA, new Set(['a/SKILL.md']))).rejects.toBeInstanceOf(
      SkillScanTimeout,
    );
    clock = 0;
  });
});
