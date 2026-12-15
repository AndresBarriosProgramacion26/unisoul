import type {
  DiscoveredSkillSource,
  SkillDiscoveryFeed,
  SkillDiscoveryFeedContext,
  SkillDiscoveryFeedResult,
  SkillsShAuditRecord,
  SkillsShCatalogEntry,
} from './types.js';

/** Returned when the Worker has no proxy URL or shared secret. */
export const SKILLS_SH_PROXY_UNCONFIGURED = 'skills_sh_proxy_unconfigured';

/** Must match the proxy allowlist header. */
export const SKILLS_SH_PROXY_HEADER = 'x-skills-sh-proxy-secret';

export const SKILLS_SH_PER_PAGE = 500;

/** Stay under the authenticated 600/min skills.sh ceiling. */
const RATE_PER_MINUTE = 480;
const RATE_WINDOW_MS = 60_000;
const MAX_LIST_PAGES = 220;
const MAX_RANK_PAGES = 20;
const DEFAULT_ENRICH_BUDGET = 400;
const HARD_REQUEST_CAP = 1_600;
const MAX_RETRIES = 4;

const GITHUB_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const AUDIT_STATUS = new Set(['pass', 'warn', 'fail']);

interface ListedSkill {
  id?: unknown;
  slug?: unknown;
  name?: unknown;
  source?: unknown;
  installs?: unknown;
  sourceType?: unknown;
  installUrl?: unknown;
  isDuplicate?: unknown;
}

interface ListPage {
  data?: ListedSkill[];
  pagination?: { hasMore?: boolean; perPage?: number };
}

interface DetailBody {
  hash?: unknown;
}

interface AuditBody {
  audits?: Array<{
    provider?: unknown;
    slug?: unknown;
    status?: unknown;
    summary?: unknown;
    auditedAt?: unknown;
    riskLevel?: unknown;
  }>;
}

type FetchOutcome =
  { kind: 'ok'; json: unknown } | { kind: 'missing' } | { kind: 'stop'; reason: string };

function blank(value: string | null | undefined): boolean {
  return !value?.trim();
}

export function skillsShProxyConfigured(ctx: SkillDiscoveryFeedContext): boolean {
  return !blank(ctx.skillsShProxyUrl) && !blank(ctx.skillsShProxySecret);
}

export function parseSkillsShGithubRepo(skill: {
  source?: string | null;
  sourceType?: string | null;
  installUrl?: string | null;
}): { owner: string; repo: string } | null {
  if (skill.sourceType && skill.sourceType !== 'github') {
    return null;
  }
  const source = skill.source?.trim() ?? '';
  if (GITHUB_REPO.test(source) && !source.includes('..')) {
    const [owner, repo] = source.split('/');
    if (owner && repo) {
      return { owner, repo };
    }
  }
  if (!skill.installUrl) {
    return null;
  }
  try {
    const url = new URL(skill.installUrl);
    if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') {
      return null;
    }
    const parts = url.pathname.split('/').filter(Boolean);
    const owner = parts[0];
    const repo = parts[1]?.replace(/\.git$/, '');
    if (!owner || !repo || !GITHUB_REPO.test(`${owner}/${repo}`)) {
      return null;
    }
    return { owner, repo };
  } catch {
    return null;
  }
}

function retryAfterMs(header: string | null, now: number): number {
  if (!header) {
    return 2_000;
  }
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 60_000);
  }
  const date = Date.parse(header);
  if (Number.isFinite(date)) {
    return Math.min(Math.max(date - now, 0), 60_000);
  }
  return 2_000;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, max);
}

function catalogIdOf(owner: string, repo: string, slug: string): string {
  return `${owner}/${repo}/${slug}`;
}

export function createSkillsShFeed(): SkillDiscoveryFeed {
  return {
    id: 'skills_sh',
    label: 'skills.sh catalog',
    async discover(ctx: SkillDiscoveryFeedContext): Promise<SkillDiscoveryFeedResult> {
      const empty = (skippedReason: string | null, requestsUsed = 0): SkillDiscoveryFeedResult => ({
        feedId: 'skills_sh',
        items: [],
        skipped: [],
        skippedReason,
        requestsUsed,
        catalog: [],
      });

      if (!skillsShProxyConfigured(ctx)) {
        return empty(SKILLS_SH_PROXY_UNCONFIGURED);
      }

      let proxy: URL;
      try {
        proxy = new URL(ctx.skillsShProxyUrl!.trim());
      } catch {
        return empty('skills_sh_proxy_url_invalid');
      }
      if (proxy.protocol !== 'https:') {
        return empty('skills_sh_proxy_url_invalid');
      }

      const fetchImpl = ctx.fetchImpl ?? fetch;
      const now = ctx.now ?? Date.now;
      const sleep =
        ctx.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
      const secret = ctx.skillsShProxySecret!.trim();
      const maxRepos = Math.max(1, ctx.maxRepos ?? 50);
      const enrichBudget = Math.max(0, ctx.skillsShEnrichBudget ?? DEFAULT_ENRICH_BUDGET);
      const skipEnrich = ctx.skillsShSkipEnrichIds ?? new Set<string>();
      const source = ctx.skillsShSource?.trim() || null;
      if (source && !GITHUB_REPO.test(source)) {
        return {
          ...empty('skills_sh_source_invalid'),
          skipped: [{ ref: source, reason: 'invalid_source' }],
        };
      }

      const stamps: number[] = [];
      let requestsUsed = 0;
      let stopped: string | null = null;
      const skipped: { ref: string; reason: string }[] = [];

      const pace = async (): Promise<void> => {
        const start = now();
        const live = stamps.filter((stamp) => start - stamp < RATE_WINDOW_MS);
        stamps.length = 0;
        stamps.push(...live);
        if (stamps.length < RATE_PER_MINUTE) {
          stamps.push(start);
          return;
        }
        const wait = RATE_WINDOW_MS - (start - (stamps[0] ?? start)) + 25;
        const before = now();
        await sleep(wait);
        if (now() <= before) {
          stamps.push(now());
        }
      };

      const fetchJson = async (
        path: string,
        query: Record<string, string>,
      ): Promise<FetchOutcome> => {
        const url = new URL(path, proxy.origin);
        for (const [key, value] of Object.entries(query)) {
          url.searchParams.set(key, value);
        }
        let lastStatus = 0;
        for (let attempt = 0; attempt < MAX_RETRIES; attempt += 1) {
          if (requestsUsed >= HARD_REQUEST_CAP) {
            stopped = 'skills_sh_request_budget';
            return { kind: 'stop', reason: stopped };
          }
          await pace();
          const response = await fetchImpl(url, {
            method: 'GET',
            headers: {
              accept: 'application/json',
              'user-agent': 'UnisoulSkillsSh/1.0',
              [SKILLS_SH_PROXY_HEADER]: secret,
            },
            signal: AbortSignal.timeout(20_000),
          });
          requestsUsed += 1;
          lastStatus = response.status;
          if (response.status === 401) {
            stopped = 'skills_sh_proxy_unauthorized';
            return { kind: 'stop', reason: stopped };
          }
          if (response.status === 404) {
            return { kind: 'missing' };
          }
          if (response.status === 429 || response.status === 503) {
            const retry = retryAfterMs(response.headers.get('retry-after'), now());
            await sleep(retry);
            continue;
          }
          if (!response.ok) {
            return { kind: 'stop', reason: `http_${response.status}` };
          }
          const remaining = Number(response.headers.get('x-ratelimit-remaining') ?? '');
          const reset = Number(response.headers.get('x-ratelimit-reset') ?? '');
          const json: unknown = await response.json();
          if (Number.isFinite(remaining) && remaining <= 1) {
            await sleep(
              Number.isFinite(reset) && reset > 0 ? Math.min(reset * 1000, 60_000) : 2_000,
            );
          }
          return { kind: 'ok', json };
        }
        stopped =
          lastStatus === 429 || lastStatus === 503
            ? 'skills_sh_rate_limited'
            : `http_${lastStatus}`;
        return { kind: 'stop', reason: stopped };
      };

      const byId = new Map<string, SkillsShCatalogEntry>();

      const ingestPage = (
        rows: ListedSkill[],
        view: 'all-time' | 'trending' | 'hot',
        page: number,
        perPage: number,
      ) => {
        rows.forEach((row, index) => {
          const slug = text(row.slug, 200);
          const id = text(row.id, 400);
          const repo = parseSkillsShGithubRepo({
            source: text(row.source, 300),
            sourceType: text(row.sourceType, 40),
            installUrl: text(row.installUrl, 500),
          });
          const ref =
            id ??
            (repo && slug
              ? catalogIdOf(repo.owner, repo.repo, slug)
              : (text(row.source, 300) ?? 'unknown'));
          if (!repo || !slug) {
            skipped.push({ ref, reason: 'not_github' });
            return;
          }
          const catalogId =
            id && id.startsWith(`${repo.owner}/${repo.repo}/`)
              ? id
              : catalogIdOf(repo.owner, repo.repo, slug);
          const rank = page * perPage + index + 1;
          const existing = byId.get(catalogId);
          const installs =
            typeof row.installs === 'number' && Number.isFinite(row.installs)
              ? Math.max(0, Math.floor(row.installs))
              : (existing?.installs ?? 0);
          const entry: SkillsShCatalogEntry = existing ?? {
            catalogId,
            owner: repo.owner,
            repo: repo.repo,
            slug,
            name: text(row.name, 200) ?? slug,
            installs,
            installUrl: text(row.installUrl, 500),
            contentSha256: null,
            isDuplicate: row.isDuplicate === true,
            allTimeRank: null,
            trendingRank: null,
            hotRank: null,
            audits: [],
            auditsFetched: false,
            detailFetched: false,
          };
          entry.installs = view === 'all-time' ? installs : entry.installs || installs;
          entry.name = text(row.name, 200) ?? entry.name;
          entry.installUrl = text(row.installUrl, 500) ?? entry.installUrl;
          if (row.isDuplicate === true) {
            entry.isDuplicate = true;
          }
          if (view === 'all-time') {
            entry.allTimeRank = rank;
          } else if (view === 'trending') {
            entry.trendingRank = rank;
          } else {
            entry.hotRank = rank;
          }
          byId.set(catalogId, entry);
        });
      };

      const listView = async (view: 'all-time' | 'trending' | 'hot', repoSource: string | null) => {
        const maxPages = view === 'all-time' ? MAX_LIST_PAGES : MAX_RANK_PAGES;
        for (let page = 0; page < maxPages && !stopped; page += 1) {
          const query: Record<string, string> = {
            view,
            page: String(page),
            per_page: String(SKILLS_SH_PER_PAGE),
          };
          if (repoSource) {
            query.source = repoSource;
          }
          const outcome = await fetchJson('/api/v1/skills', query);
          if (outcome.kind === 'stop') {
            stopped = stopped ?? outcome.reason;
            skipped.push({ ref: `${view}:page:${page}`, reason: outcome.reason });
            return;
          }
          if (outcome.kind === 'missing') {
            skipped.push({ ref: `${view}:page:${page}`, reason: 'http_404' });
            return;
          }
          const body = outcome.json as ListPage;
          const rows = Array.isArray(body.data) ? body.data : [];
          const perPage =
            typeof body.pagination?.perPage === 'number'
              ? body.pagination.perPage
              : SKILLS_SH_PER_PAGE;
          ingestPage(rows, view, page, perPage);
          if (rows.length === 0 || body.pagination?.hasMore !== true) {
            return;
          }
        }
      };

      await listView('all-time', source);
      if (!source && !stopped) {
        await listView('trending', null);
        await listView('hot', null);
      }

      const enrichQueue = [...byId.values()]
        .filter((entry) => !entry.isDuplicate && !skipEnrich.has(entry.catalogId))
        .sort(
          (left, right) =>
            right.installs - left.installs || left.catalogId.localeCompare(right.catalogId),
        );

      let enrichUsed = 0;
      for (const entry of enrichQueue) {
        if (stopped || enrichUsed >= enrichBudget) {
          break;
        }
        const audit = await fetchJson(
          `/api/v1/skills/audit/${encodeURIComponent(entry.owner)}/${encodeURIComponent(entry.repo)}/${encodeURIComponent(entry.slug)}`,
          {},
        );
        enrichUsed += 1;
        if (audit.kind === 'stop') {
          skipped.push({ ref: entry.catalogId, reason: audit.reason });
          break;
        }
        entry.auditsFetched = true;
        if (audit.kind === 'ok') {
          const rows = Array.isArray((audit.json as AuditBody).audits)
            ? (audit.json as AuditBody).audits!
            : [];
          entry.audits = rows.flatMap((row): SkillsShAuditRecord[] => {
            const status = text(row.status, 16);
            const provider = text(row.provider, 120);
            if (!status || !AUDIT_STATUS.has(status) || !provider) {
              return [];
            }
            return [
              {
                provider,
                providerSlug:
                  text(row.slug, 80) ?? provider.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
                status: status as SkillsShAuditRecord['status'],
                riskLevel: text(row.riskLevel, 32),
                summary: text(row.summary, 400),
                auditedAt: text(row.auditedAt, 40),
              },
            ];
          });
        }

        if (enrichUsed >= enrichBudget || stopped) {
          break;
        }
        const detail = await fetchJson(
          `/api/v1/skills/${encodeURIComponent(entry.owner)}/${encodeURIComponent(entry.repo)}/${encodeURIComponent(entry.slug)}`,
          {},
        );
        enrichUsed += 1;
        if (detail.kind === 'stop') {
          skipped.push({ ref: entry.catalogId, reason: detail.reason });
          break;
        }
        entry.detailFetched = true;
        if (detail.kind === 'ok') {
          const hash = text((detail.json as DetailBody).hash, 128);
          entry.contentSha256 = hash;
        }
      }

      const catalog = [...byId.values()];
      const repos = new Map<
        string,
        { owner: string; repo: string; installs: number; duplicateOnly: boolean }
      >();
      for (const entry of catalog) {
        const key = `${entry.owner}/${entry.repo}`.toLowerCase();
        const current = repos.get(key);
        if (!current) {
          repos.set(key, {
            owner: entry.owner,
            repo: entry.repo,
            installs: entry.installs,
            duplicateOnly: entry.isDuplicate,
          });
          continue;
        }
        current.installs = Math.max(current.installs, entry.installs);
        if (!entry.isDuplicate) {
          current.duplicateOnly = false;
        }
      }

      const items: DiscoveredSkillSource[] = [...repos.values()]
        .filter((repo) => {
          if (repo.duplicateOnly) {
            skipped.push({ ref: `${repo.owner}/${repo.repo}`, reason: 'duplicate' });
            return false;
          }
          return true;
        })
        .sort(
          (left, right) => right.installs - left.installs || left.owner.localeCompare(right.owner),
        )
        .slice(0, maxRepos)
        .map((repo) => ({
          feedId: 'skills_sh' as const,
          owner: repo.owner,
          repo: repo.repo,
          pinnedSha: null,
          paths: [],
          pathMode: 'repo' as const,
          defaultCommunity: true,
          homepage: `https://github.com/${repo.owner}/${repo.repo}`,
          note: `discovered from skills.sh (${repo.installs} installs)`,
        }));

      return {
        feedId: 'skills_sh',
        items,
        skipped,
        skippedReason: stopped && catalog.length === 0 ? stopped : null,
        requestsUsed,
        catalog,
      };
    },
  };
}
