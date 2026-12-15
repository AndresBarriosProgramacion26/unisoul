# @unisoul-ai/cli

Small CLI on [`@unisoul-ai/engine`](../engine), [`@unisoul-ai/directory-client`](../directory-client) and [`@unisoul-ai/mcp-local`](../mcp-local).

## Install

```sh
npm install -g @unisoul-ai/cli      # or run it without installing: npx -y @unisoul-ai/cli --help
```

Node.js 22.14 or later. Licensed under Apache-2.0.

## Quickstart: use it from Claude Code or Cursor

`unisoul mcp` starts a local MCP server on stdin/stdout. Point your Agent at it:

```sh
# Claude Code
claude mcp add unisoul --env UNISOUL_DIRECTORY_FIXTURES=1 -- npx -y @unisoul-ai/cli mcp
```

```jsonc
// Cursor: .cursor/mcp.json in the project, or ~/.cursor/mcp.json
{
  "mcpServers": {
    "unisoul": {
      "command": "npx",
      "args": ["-y", "@unisoul-ai/cli", "mcp"],
      "env": { "UNISOUL_DIRECTORY_FIXTURES": "1" },
    },
  },
}
```

Your personas live under `~/.unisoul` (override with `UNISOUL_HOME`). Ask the Agent to list or create a persona to check it works.

## Commands

```sh
unisoul init launch-desk --name "Launch Desk" --mission "Ship each launch with a clear story." \
  --soul "Agree the date first." --skill launch-plan --app notion:works_with
unisoul validate launch-desk            # exit 0 when there are no errors; --json for machines

unisoul personas list --fixtures
unisoul personas fetch launch-desk --fixtures              # writes ./launch-desk/SOUL.md
unisoul skills fetch release-notes-writer --persona launch-desk --fixtures
unisoul listings list --fixtures

unisoul mcp                             # local MCP server on stdin/stdout for an Agent
```

`unisoul mcp` reads `UNISOUL_HOME` (default `~/.unisoul`) and the directory settings below, and also takes `--home <dir>`. Host config snippets for Claude Code and Cursor are in the [`@unisoul-ai/mcp-local` README](../mcp-local/README.md).

Directory commands need `--fixtures` (bundled contract fixtures, offline) or a live directory origin through `--base-url` / `UNISOUL_DIRECTORY_URL`. The public directory API is not served yet. `UNISOUL_DIRECTORY_FIXTURES=1` turns fixture mode on.

Exit codes: `0` success, `1` failure (validation errors, revoked version, source-fetch-only skill), `2` usage error.

From a checkout: `pnpm --filter @unisoul-ai/cli build && node packages/cli/dist/bin.js --help`.
