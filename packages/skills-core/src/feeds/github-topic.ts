import { evaluateCommunityLicence } from './licence-gate.js';
import type {
  DiscoveredSkillSource,
  SkillDiscoveryFeed,
  SkillDiscoveryFeedContext,
  SkillDiscoveryFeedResult,
} from './types.js';

export const DEFAULT_GITHUB_TOPIC_MIN_STARS = 10;
export const DEFAULT_GITHUB_TOPIC_PUSHED_DAYS = 365;
export const DEFAULT_GITHUB_TOPIC_MAX_REPOS = 150;
const PER_PAGE = 100;
/** GitHub repository search caps accessible results at 1000 per query. */
const GITHUB_SEARCH_MAX_PAGES = 10;

interface GithubSearchRepoItem {
  name?: string;
  full_name?: string;
  fork?: boolean;
  archived?: boolean;
  disabled?: boolean;
  stargazers_count?: number;
  forks_count?: number;
  pushed_at?: string;
  html_url?: string;
  owner?: { login?: string };
  license?: { spdx_id?: string | null } | null;
}

interface GithubSearchReposResponse {
  total_count?: number;
  items?: GithubSearchRepoItem[];
}

export function buildGithubTopicQuery(options: {
  topic?: string;
  minStars: number;
  pushedSinceIso: string;
}): string {
  const topic = options.topic ?? 'agent-skills';
  return `topic:${topic} fork:false archived:false stars:>=${options.minStars} pushed:>=${options.pushedSinceIso}`;
}

export function createGithubTopicFeed(
  defaults: {
    topic?: string;
    minStars?: number;
    pushedWithinDays?: number;
    maxRepos?: number;
  } = {},
): SkillDiscoveryFeed {
  return {
    id: 'github_topic',
    label: `GitHub topic:${defaults.topic ?? 'agent-skills'}`,
    async discover(ctx: SkillDiscoveryFeedContext): Promise<SkillDiscoveryFeedResult> {
      const fetchImpl = ctx.fetchImpl ?? fetch;
      const now = ctx.now ?? Date.now;
      const sleep = ctx.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
      const minStars = Math.max(
        0,
        ctx.minStars ?? defaults.minStars ?? DEFAULT_GITHUB_TOPIC_MIN_STARS,
      );
      const pushedWithinDays = Math.max(
        1,
        ctx.pushedWithinDays ?? defaults.pushedWithinDays ?? DEFAULT_GITHUB_TOPIC_PUSHED_DAYS,
      );
      const maxRepos = Math.max(
        1,
        ctx.maxRepos ?? defaults.maxRepos ?? DEFAULT_GITHUB_TOPIC_MAX_REPOS,
      );
      const spacingMs = ctx.searchSpacingMs ?? 2500;

      const cutoffMs = now() - pushedWithinDays * 24 * 60 * 60 * 1000;
      const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);
      const q = buildGithubTopicQuery({
        topic: defaults.topic,
        minStars,
        pushedSinceIso: cutoffDate,
      });

      const items: DiscoveredSkillSource[] = [];
      const skipped: { ref: string; reason: string }[] = [];
      const seen = new Set<string>();
      let requestsUsed = 0;

      const headers: Record<string, string> = {
        accept: 'application/vnd.github+json',
        'user-agent': 'UnisoulSkillsDiscovery/1.0',
        'x-github-api-version': '2022-11-28',
      };
      if (ctx.githubToken) {
        headers.authorization = `Bearer ${ctx.githubToken}`;
      }

      for (let page = 1; page <= GITHUB_SEARCH_MAX_PAGES && items.length < maxRepos; page += 1) {
        if (page > 1 && spacingMs > 0) {
          await sleep(spacingMs);
        }
        const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${PER_PAGE}&page=${page}`;
        const response = await fetchImpl(url, {
          headers,
          signal: AbortSignal.timeout(20_000),
        });
        requestsUsed += 1;
        if (response.status === 403 || response.status === 429) {
          skipped.push({ ref: `page:${page}`, reason: `github_rate_limit:${response.status}` });
          break;
        }
        if (!response.ok) {
          skipped.push({ ref: `page:${page}`, reason: `http_${response.status}` });
          break;
        }
        const remaining = Number(response.headers.get('x-ratelimit-remaining') ?? '');
        const body = (await response.json()) as GithubSearchReposResponse;
        const pageItems = Array.isArray(body.items) ? body.items : [];
        if (pageItems.length === 0) {
          break;
        }

        for (const repo of pageItems) {
          if (items.length >= maxRepos) {
            break;
          }
          const owner = repo.owner?.login?.trim();
          const name = repo.name?.trim();
          if (!owner || !name) {
            continue;
          }
          const ref = `${owner}/${name}`;
          const key = ref.toLowerCase();
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);

          if (repo.fork) {
            skipped.push({ ref, reason: 'fork' });
            continue;
          }
          if (repo.archived || repo.disabled) {
            skipped.push({ ref, reason: 'archived_or_disabled' });
            continue;
          }
          const stars = typeof repo.stargazers_count === 'number' ? repo.stargazers_count : 0;
          if (stars < minStars) {
            skipped.push({ ref, reason: 'below_min_stars' });
            continue;
          }
          if (repo.pushed_at) {
            const pushedMs = Date.parse(repo.pushed_at);
            if (Number.isFinite(pushedMs) && pushedMs < cutoffMs) {
              skipped.push({ ref, reason: 'stale_push' });
              continue;
            }
          }

          // Pre-filter repos with explicitly missing or restrictive licences at discovery
          // time. NOASSERTION and other are allowed through so the repo LICENSE file
          // can still be read.
          const rawSpdx = repo.license?.spdx_id?.trim() ?? null;
          if (!rawSpdx) {
            skipped.push({ ref, reason: 'missing_licence' });
            continue;
          }
          if (
            rawSpdx &&
            rawSpdx.toUpperCase() !== 'NOASSERTION' &&
            rawSpdx.toUpperCase() !== 'OTHER'
          ) {
            const verdict = evaluateCommunityLicence({ licenseSpdx: rawSpdx });
            if (!verdict.allowed) {
              skipped.push({ ref, reason: verdict.reason });
              continue;
            }
          }

          items.push({
            feedId: 'github_topic',
            owner,
            repo: name,
            pinnedSha: null,
            paths: [],
            pathMode: 'repo',
            defaultCommunity: true,
            stars,
            forks: typeof repo.forks_count === 'number' ? repo.forks_count : null,
            pushedAt: repo.pushed_at ?? null,
            licenseSpdx:
              rawSpdx &&
              rawSpdx.toUpperCase() !== 'NOASSERTION' &&
              rawSpdx.toUpperCase() !== 'OTHER'
                ? rawSpdx
                : null,
            homepage: repo.html_url ?? `https://github.com/${owner}/${name}`,
            note: `discovered from github_topic (${stars} stars)`,
          });
        }

        if (pageItems.length < PER_PAGE) {
          break;
        }
        if (Number.isFinite(remaining) && remaining <= 2) {
          skipped.push({ ref: `page:${page}`, reason: 'github_search_headroom' });
          break;
        }
      }

      return {
        feedId: 'github_topic',
        items,
        skipped,
        skippedReason: null,
        requestsUsed,
      };
    },
  };
}
