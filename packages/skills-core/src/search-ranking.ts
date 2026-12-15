import type { SkillPublisherKind } from './types.js';

/**
 * Shared ranking configuration and pure scoring logic for skill search.
 * Weights are tuned so keyword relevance always dominates over repository popularity.
 */
export const SKILL_SEARCH_RANKING_CONFIG = {
  keyword: {
    /** Base multiplier applied to normalised Postgres ts_rank_cd score (0..1). */
    weight: 1.0,
    /** Discount applied when a hit came only from the OR fallback (not AND). */
    orFallbackMultiplier: 0.55,
    /** Bonus for query tokens directly present in the skill name or slug. */
    nameSlugTokenBonus: 0.35,
    /** Bonus when the full normalised query matches the name or slug. */
    exactMatchBonus: 0.25,
    /** Penalty when the description explicitly disclaims the matched term (e.g. "Not for SEO"). */
    negativeContextPenalty: 0.3,
  },
  appMatch: {
    /** Boost when linked to an app named in the query or passed via the `app` filter. */
    queryAppBoost: 0.35,
    /** Boost when linked to an app connected in the caller's workspace. */
    connectedAppBoost: 0.2,
    /** Multiplier for suggested (unconfirmed) app links vs confirmed links. */
    suggestedLinkMultiplier: 0.75,
  },
  metrics: {
    /** Max contribution from GitHub repository stars (log-normalised). */
    starsWeight: 0.08,
    starsReference: 50_000,
    /** Max contribution from GitHub repository forks (log-normalised). */
    forksWeight: 0.03,
    forksReference: 10_000,
    /** Max contribution from active skill installs across agents/workspaces (log-normalised). */
    installsWeight: 0.1,
    installsReference: 500,
    /** Max contribution from 30-day gateway usage calls (log-normalised). */
    usage30dWeight: 0.09,
    usage30dReference: 500,
    /** Rolling window in days for `skill_usage_daily`. */
    usageWindowDays: 30,
  },
  publisher: {
    /** Small tie-breaking boost for official vendor-published skills (never hides community skills). */
    officialBoost: 0.06,
    /** Small tie-breaking boost for Unisoul first-party skills. */
    byAgentAnythingBoost: 0.06,
  },
} as const;

export type SkillSearchRankingConfig = typeof SKILL_SEARCH_RANKING_CONFIG;

export interface SkillSearchAppLinkSignal {
  slug: string;
  name: string;
  confirmed: boolean;
}

export interface SkillSearchMetricsSignal {
  stars: number;
  forks: number;
  installs: number;
  usage30d: number;
}

export interface SkillSearchCandidateInput {
  query: string;
  queryTokens: readonly string[];
  name: string;
  slug: string;
  description: string | null;
  tags: readonly string[];
  category: string | null;
  /** Postgres ts_rank_cd(..., 32) normalised into [0, 1). */
  ftsRank: number;
  /** True when the candidate matched via the OR fallback rather than the AND query. */
  usedOrFallback: boolean;
  /** App links attached to this skill (relations + legacy links + source app_keys). */
  linkedApps: readonly SkillSearchAppLinkSignal[];
  /** App slugs matched by the search query or explicit `app` parameter. */
  queryAppSlugs: ReadonlySet<string>;
  /** App slugs currently connected in the caller's workspace. */
  connectedAppSlugs: ReadonlySet<string>;
  metrics: SkillSearchMetricsSignal;
  /** Publisher tier for tie-breaking boost. Omit or 'community' for no boost. */
  publisherKind?: SkillPublisherKind | null;
}

export interface SkillSearchScoreResult {
  score: number;
  reason: string;
  components: {
    keyword: number;
    appMatch: number;
    metrics: number;
    publisher: number;
  };
}

/** Tokenise a search string into lowercase alphanumeric words. */
export function tokenizeSearchText(value: string): string[] {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

/** Log-normalise a non-negative metric into [0, 1] using ln(1 + value) / ln(1 + reference). */
export function logNormalizeMetric(value: number, reference: number): number {
  if (!Number.isFinite(value) || value <= 0 || reference <= 0) {
    return 0;
  }
  return Math.min(1, Math.log1p(value) / Math.log1p(reference));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasNegativeDisclaimer(description: string | null, tokens: readonly string[]): boolean {
  if (!description || tokens.length === 0) {
    return false;
  }
  const lower = description.toLowerCase();
  for (const token of tokens) {
    if (token.length < 2) {
      continue;
    }
    const pattern = new RegExp(
      `\\b(?:not for|instead of|not intended for)\\b[^.]{0,60}\\b${escapeRegex(token)}\\b`,
      'i',
    );
    if (pattern.test(lower)) {
      return true;
    }
  }
  return false;
}

function compactCount(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(value);
}

function roundScore(value: number): number {
  return Math.round(Math.max(0, value) * 1000) / 1000;
}

/** Compute the composite search score and a concise human-readable reason for one skill hit. */
export function scoreSkillSearchHit(
  input: SkillSearchCandidateInput,
  config: SkillSearchRankingConfig = SKILL_SEARCH_RANKING_CONFIG,
): SkillSearchScoreResult {
  const uniqueTokens = [...new Set(input.queryTokens)];
  const nameSlugWords = new Set([
    ...tokenizeSearchText(input.name),
    ...tokenizeSearchText(input.slug),
  ]);
  const descWords = new Set([
    ...tokenizeSearchText(input.description ?? ''),
    ...tokenizeSearchText(input.category ?? ''),
    ...input.tags.flatMap((tag) => tokenizeSearchText(tag)),
  ]);

  const matchedNameSlugTokens = uniqueTokens.filter((token) => nameSlugWords.has(token));
  const matchedDescTokens = uniqueTokens.filter((token) => descWords.has(token));

  const normalizedQuery = uniqueTokens.join(' ');
  const normalizedName = tokenizeSearchText(input.name).join(' ');
  const normalizedSlug = tokenizeSearchText(input.slug).join(' ');
  const exactMatch =
    normalizedQuery.length > 0 &&
    (normalizedName === normalizedQuery ||
      normalizedSlug === normalizedQuery ||
      normalizedName.includes(normalizedQuery) ||
      normalizedSlug.includes(normalizedQuery));

  const fallbackFactor = input.usedOrFallback ? config.keyword.orFallbackMultiplier : 1.0;
  const ftsBase = Math.max(0, input.ftsRank) * config.keyword.weight * fallbackFactor;
  const nameSlugRatio =
    uniqueTokens.length > 0 ? matchedNameSlugTokens.length / uniqueTokens.length : 0;
  const nameSlugBonus = nameSlugRatio * config.keyword.nameSlugTokenBonus;
  const exactBonus = exactMatch ? config.keyword.exactMatchBonus : 0;

  const disclaimedOnly =
    matchedNameSlugTokens.length === 0 &&
    matchedDescTokens.length > 0 &&
    hasNegativeDisclaimer(input.description, matchedDescTokens);
  const penalty = disclaimedOnly ? config.keyword.negativeContextPenalty : 0;

  const keywordScore = Math.max(0, ftsBase + nameSlugBonus + exactBonus - penalty);

  // App match boost: query/filter app match + caller connected app match.
  let queryAppBoost = 0;
  let connectedAppBoost = 0;
  let matchedQueryApp: SkillSearchAppLinkSignal | null = null;
  let matchedConnectedApp: SkillSearchAppLinkSignal | null = null;

  for (const link of input.linkedApps) {
    const mult = link.confirmed ? 1.0 : config.appMatch.suggestedLinkMultiplier;
    if (input.queryAppSlugs.has(link.slug)) {
      const candidateBoost = config.appMatch.queryAppBoost * mult;
      if (candidateBoost > queryAppBoost) {
        queryAppBoost = candidateBoost;
        matchedQueryApp = link;
      }
    }
    if (input.connectedAppSlugs.has(link.slug)) {
      const candidateBoost = config.appMatch.connectedAppBoost * mult;
      if (candidateBoost > connectedAppBoost) {
        connectedAppBoost = candidateBoost;
        matchedConnectedApp = link;
      }
    }
  }
  const appMatchScore = queryAppBoost + connectedAppBoost;

  // Normalised metrics boost.
  const starsScore =
    logNormalizeMetric(input.metrics.stars, config.metrics.starsReference) *
    config.metrics.starsWeight;
  const forksScore =
    logNormalizeMetric(input.metrics.forks, config.metrics.forksReference) *
    config.metrics.forksWeight;
  const installsScore =
    logNormalizeMetric(input.metrics.installs, config.metrics.installsReference) *
    config.metrics.installsWeight;
  const usageScore =
    logNormalizeMetric(input.metrics.usage30d, config.metrics.usage30dReference) *
    config.metrics.usage30dWeight;
  const metricsScore = starsScore + forksScore + installsScore + usageScore;

  const publisherScore =
    input.publisherKind === 'official'
      ? config.publisher.officialBoost
      : input.publisherKind === 'by_agent_anything'
        ? config.publisher.byAgentAnythingBoost
        : 0;

  // Build concise reason string.
  const reasons: string[] = [];
  if (matchedNameSlugTokens.length > 0) {
    const prefix = input.usedOrFallback ? 'partial match in name/slug' : 'matched name/slug';
    reasons.push(`${prefix} (${matchedNameSlugTokens.slice(0, 3).join(', ')})`);
  } else if (input.ftsRank > 0) {
    const terms = matchedDescTokens.slice(0, 3);
    const prefix = input.usedOrFallback ? 'partial match in description' : 'matched description';
    reasons.push(terms.length > 0 ? `${prefix} (${terms.join(', ')})` : prefix);
  } else if (matchedQueryApp) {
    reasons.push(`linked to ${matchedQueryApp.name}`);
  }

  if (matchedQueryApp && !reasons.some((item) => item.includes(matchedQueryApp!.name))) {
    reasons.push(`app match: ${matchedQueryApp.name}`);
  }
  if (
    matchedConnectedApp &&
    matchedConnectedApp.slug !== matchedQueryApp?.slug &&
    !reasons.some((item) => item.includes(matchedConnectedApp!.name))
  ) {
    reasons.push(`connected app: ${matchedConnectedApp.name}`);
  }
  if (input.metrics.installs >= 1) {
    reasons.push(
      `${compactCount(input.metrics.installs)} ${input.metrics.installs === 1 ? 'install' : 'installs'}`,
    );
  } else if (input.metrics.usage30d >= 5) {
    reasons.push(`${compactCount(input.metrics.usage30d)} recent uses`);
  } else if (input.metrics.stars >= 100) {
    reasons.push(`${compactCount(input.metrics.stars)} stars`);
  }

  const total = roundScore(keywordScore + appMatchScore + metricsScore + publisherScore);
  return {
    score: total,
    reason: reasons.length > 0 ? reasons.join('; ') : 'matched query',
    components: {
      keyword: roundScore(keywordScore),
      appMatch: roundScore(appMatchScore),
      metrics: roundScore(metricsScore),
      publisher: roundScore(publisherScore),
    },
  };
}
