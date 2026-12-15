import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export interface LocalMcpConfig {
  /** Library root. `UNISOUL_HOME`, or `~/.unisoul`. */
  home: string;
  directory: DirectoryConfig;
}

export type DirectoryConfig =
  { mode: 'none' } | { mode: 'fixtures' } | { mode: 'live'; baseUrl: string };

export type Env = Record<string, string | undefined>;

function expandHome(value: string, home: string): string {
  if (value === '~') {
    return home;
  }
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return join(home, value.slice(2));
  }
  return value;
}

/**
 * Read the server settings from environment variables.
 *
 * - `UNISOUL_HOME`: library root. Defaults to `~/.unisoul`. A leading `~` is expanded,
 *   because MCP host config files do not go through a shell.
 * - `UNISOUL_DIRECTORY_FIXTURES=1`: answer directory tools from the bundled fixtures.
 * - `UNISOUL_DIRECTORY_URL`: origin of a live directory.
 *
 * With neither directory setting, directory tools are not configured and make no network call.
 */
export function resolveConfig(env: Env, options: { homedir?: string } = {}): LocalMcpConfig {
  const userHome = options.homedir ?? homedir();
  const rawHome = env.UNISOUL_HOME?.trim();
  const home = resolve(rawHome ? expandHome(rawHome, userHome) : join(userHome, '.unisoul'));
  const baseUrl = env.UNISOUL_DIRECTORY_URL?.trim();
  const directory: DirectoryConfig =
    env.UNISOUL_DIRECTORY_FIXTURES === '1'
      ? { mode: 'fixtures' }
      : baseUrl
        ? { mode: 'live', baseUrl }
        : { mode: 'none' };
  return { home, directory };
}
