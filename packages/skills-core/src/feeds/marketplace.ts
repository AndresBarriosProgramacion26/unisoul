import type {
  DiscoveredSkillSource,
  SkillDiscoveryFeed,
  SkillDiscoveryFeedContext,
  SkillDiscoveryFeedId,
  SkillDiscoveryFeedResult,
} from './types.js';

const GITHUB_OWNER_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SHA_40_RE = /^[0-9a-f]{40}$/i;

export interface ParsedGithubRef {
  owner: string;
  repo: string;
}

/**
 * Parse a GitHub repository reference from either an HTTPS URL
 * (`https://github.com/owner/repo.git`, `https://github.com/owner/repo`)
 * or `owner/repo` shorthand. Non-GitHub URLs return null.
 */
export function parseGithubRepoRef(raw: string | null | undefined): ParsedGithubRef | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  if (GITHUB_OWNER_REPO_RE.test(trimmed)) {
    const [owner, repoRaw] = trimmed.split('/');
    const repo = (repoRaw ?? '').replace(/\.git$/i, '');
    if (owner && repo) {
      return { owner, repo };
    }
    return null;
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host !== 'github.com' && host !== 'www.github.com') {
    return null;
  }
  const parts = url.pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);
  if (parts.length < 2) {
    return null;
  }
  const owner = parts[0] ?? '';
  const repo = (parts[1] ?? '').replace(/\.git$/i, '');
  if (!owner || !repo || !GITHUB_OWNER_REPO_RE.test(`${owner}/${repo}`)) {
    return null;
  }
  return { owner, repo };
}

function normaliseSubpath(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const cleaned = raw
    .trim()
    .replace(/^\.\//, '')
    .replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned.includes('..')) {
    return null;
  }
  return cleaned;
}

function normaliseSha(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return SHA_40_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

interface MarketplacePluginEntry {
  name?: unknown;
  description?: unknown;
  homepage?: unknown;
  source?: unknown;
}

interface MarketplaceJson {
  name?: unknown;
  plugins?: MarketplacePluginEntry[];
}

export interface ParsedMarketplaceResult {
  items: DiscoveredSkillSource[];
  skipped: { ref: string; reason: string }[];
}

/**
 * Parse a Claude / Cursor / OpenAI `marketplace.json` manifest into
 * `DiscoveredSkillSource` entries pointing at the original GitHub repo
 * (and pinned commit SHA when provided).
 *
 * Multiple plugins from the same `owner/repo` at the same SHA are merged
 * into one `DiscoveredSkillSource` with deduplicated `paths`.
 */
export function parseMarketplaceManifest(
  rawText: string,
  options: {
    feedId: SkillDiscoveryFeedId;
    hostOwner: string;
    hostRepo: string;
    defaultCommunity: boolean;
    maxRepos?: number;
  },
): ParsedMarketplaceResult {
  let parsed: MarketplaceJson;
  try {
    parsed = JSON.parse(rawText) as MarketplaceJson;
  } catch {
    return {
      items: [],
      skipped: [{ ref: `${options.hostOwner}/${options.hostRepo}`, reason: 'invalid_json' }],
    };
  }
  const plugins = Array.isArray(parsed.plugins) ? parsed.plugins : [];
  const merged = new Map<string, DiscoveredSkillSource>();
  const skipped: { ref: string; reason: string }[] = [];

  for (const plugin of plugins) {
    const label = typeof plugin.name === 'string' ? plugin.name : 'unknown';
    const homepage = typeof plugin.homepage === 'string' ? plugin.homepage : null;
    const src = plugin.source;

    let owner: string | null = null;
    let repo: string | null = null;
    let pinnedSha: string | null = null;
    let subpath: string | null = null;

    if (typeof src === 'string') {
      const cleaned = normaliseSubpath(src);
      if (!cleaned) {
        skipped.push({ ref: label, reason: 'invalid_local_path' });
        continue;
      }
      owner = options.hostOwner;
      repo = options.hostRepo;
      subpath = cleaned;
    } else if (src && typeof src === 'object') {
      const obj = src as Record<string, unknown>;
      const kind = typeof obj.source === 'string' ? obj.source : '';
      if (kind === 'local') {
        const cleaned = normaliseSubpath(typeof obj.path === 'string' ? obj.path : null);
        if (!cleaned) {
          skipped.push({ ref: label, reason: 'invalid_local_path' });
          continue;
        }
        owner = options.hostOwner;
        repo = options.hostRepo;
        subpath = cleaned;
      } else if (kind === 'url' || kind === 'git-subdir' || kind === 'github') {
        const repoRef = parseGithubRepoRef(
          typeof obj.url === 'string' ? obj.url : typeof obj.repo === 'string' ? obj.repo : null,
        );
        if (!repoRef) {
          skipped.push({ ref: label, reason: 'non_github_source' });
          continue;
        }
        owner = repoRef.owner;
        repo = repoRef.repo;
        pinnedSha = normaliseSha(obj.sha);
        subpath = normaliseSubpath(typeof obj.path === 'string' ? obj.path : null);
      } else {
        skipped.push({ ref: label, reason: `unsupported_source_kind:${kind || 'empty'}` });
        continue;
      }
    } else {
      skipped.push({ ref: label, reason: 'missing_source' });
      continue;
    }

    const key = `${owner}/${repo}@${pinnedSha ?? 'head'}`.toLowerCase();
    const existing = merged.get(key);
    if (existing) {
      if (subpath) {
        const prefix = `${subpath}/`;
        if (existing.pathMode === 'prefix' && !existing.paths.includes(prefix)) {
          existing.paths.push(prefix);
        }
      } else {
        existing.pathMode = 'repo';
        existing.paths = [];
      }
      continue;
    }

    if (options.maxRepos !== undefined && merged.size >= options.maxRepos) {
      skipped.push({ ref: `${owner}/${repo}`, reason: 'max_repos_cap' });
      continue;
    }

    merged.set(key, {
      feedId: options.feedId,
      owner,
      repo,
      pinnedSha,
      paths: subpath ? [`${subpath}/`] : [],
      pathMode: subpath ? 'prefix' : 'repo',
      defaultCommunity: options.defaultCommunity,
      homepage,
      note: `discovered from ${options.feedId}`,
    });
  }

  return { items: [...merged.values()], skipped };
}

function createRawMarketplaceFeed(config: {
  id: SkillDiscoveryFeedId;
  label: string;
  hostOwner: string;
  hostRepo: string;
  manifestPath: string;
  branch?: string;
  defaultCommunity: boolean;
}): SkillDiscoveryFeed {
  const branch = config.branch ?? 'main';
  const rawUrl = `https://raw.githubusercontent.com/${config.hostOwner}/${config.hostRepo}/${branch}/${config.manifestPath}`;
  return {
    id: config.id,
    label: config.label,
    async discover(ctx: SkillDiscoveryFeedContext): Promise<SkillDiscoveryFeedResult> {
      const fetchImpl = ctx.fetchImpl ?? fetch;
      const response = await fetchImpl(rawUrl, {
        headers: { 'user-agent': 'UnisoulSkillsDiscovery/1.0' },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) {
        return {
          feedId: config.id,
          items: [],
          skipped: [{ ref: rawUrl, reason: `http_${response.status}` }],
          skippedReason: `fetch_failed:${response.status}`,
          requestsUsed: 0,
        };
      }
      const text = await response.text();
      const parsed = parseMarketplaceManifest(text, {
        feedId: config.id,
        hostOwner: config.hostOwner,
        hostRepo: config.hostRepo,
        defaultCommunity: config.defaultCommunity,
        maxRepos: ctx.maxRepos,
      });
      return {
        feedId: config.id,
        items: parsed.items,
        skipped: parsed.skipped,
        skippedReason: null,
        requestsUsed: 0,
      };
    },
  };
}

/** Anthropic community plugin marketplace (GitHub URLs + pinned SHAs). */
export function createAnthropicCommunityFeed(): SkillDiscoveryFeed {
  return createRawMarketplaceFeed({
    id: 'anthropic_community',
    label: 'Anthropic Community Marketplace',
    hostOwner: 'anthropics',
    hostRepo: 'claude-plugins-community',
    manifestPath: '.claude-plugin/marketplace.json',
    defaultCommunity: true,
  });
}

/** Cursor public plugin marketplace (.cursor-plugin/marketplace.json). */
export function createCursorMarketplaceFeed(): SkillDiscoveryFeed {
  return createRawMarketplaceFeed({
    id: 'cursor_marketplace',
    label: 'Cursor Plugin Marketplace',
    hostOwner: 'cursor',
    hostRepo: 'plugins',
    manifestPath: '.cursor-plugin/marketplace.json',
    defaultCommunity: false,
  });
}

/** OpenAI Codex plugin marketplace (.agents/plugins/marketplace.json). */
export function createOpenAiPluginsFeed(): SkillDiscoveryFeed {
  return createRawMarketplaceFeed({
    id: 'openai_plugins',
    label: 'OpenAI Codex Plugins',
    hostOwner: 'openai',
    hostRepo: 'plugins',
    manifestPath: '.agents/plugins/marketplace.json',
    defaultCommunity: false,
  });
}
