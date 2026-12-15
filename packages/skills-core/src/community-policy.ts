import { evaluateCommunityLicence } from './feeds/licence-gate.js';
import type { ParsedSkillFrontmatter } from './frontmatter.js';
import type { ScanReport } from './types.js';

export type CommunityPublishDecision = 'auto_publish' | 'hold_for_review' | 'reject';

export interface CommunityAutoPublishEvaluation {
  decision: CommunityPublishDecision;
  reasons: string[];
  licenseSpdx: string | null;
}

/**
 * Safe Community auto-publish policy:
 * - Reject when SKILL.md violates the agentskills.io frontmatter spec, has an empty body,
 *   lacks a recognised open-source licence, uses a restrictive licence, or fails the
 *   security scan (secrets, blocking prompt injection, binary, or oversize).
 * - Hold for admin review when the skill is clean and validly licensed but ships
 *   executable scripts (`containsScripts`) or network-call findings (`network:*`), or
 *   when it is marked as a duplicate of an upstream skill.
 * - Auto-publish pure markdown instruction skills that pass spec, licence, and scan checks.
 */
export function evaluateCommunityAutoPublish(input: {
  frontmatter: ParsedSkillFrontmatter;
  bodyText: string;
  licenseSpdx: string | null | undefined;
  licenseFileText?: string | null;
  scan: ScanReport;
  duplicateOfSkillId?: string | null;
}): CommunityAutoPublishEvaluation {
  const rejectReasons: string[] = [];
  const holdReasons: string[] = [];

  if (input.frontmatter.error || !input.frontmatter.name || !input.frontmatter.description) {
    rejectReasons.push(input.frontmatter.error ?? 'invalid_frontmatter');
  }
  if (!input.bodyText.trim()) {
    rejectReasons.push('empty_skill_body');
  }

  const licence = evaluateCommunityLicence({
    licenseSpdx: input.licenseSpdx,
    licenseFileText: input.licenseFileText,
  });
  if (!licence.allowed) {
    rejectReasons.push(licence.reason);
  }

  if (!input.scan.ok) {
    rejectReasons.push(input.scan.rejectReason ?? 'scan_failed');
  }

  if (rejectReasons.length > 0) {
    return {
      decision: 'reject',
      reasons: rejectReasons,
      licenseSpdx: licence.licenseSpdx,
    };
  }

  if (input.duplicateOfSkillId) {
    holdReasons.push('duplicate_of_upstream');
  }
  if (input.scan.containsScripts) {
    holdReasons.push('contains_scripts_review_required');
  }
  const hasNetworkFindings = input.scan.findings.some((finding) =>
    finding.code.startsWith('network:'),
  );
  if (hasNetworkFindings) {
    holdReasons.push('network_calls_review_required');
  }

  if (holdReasons.length > 0) {
    return {
      decision: 'hold_for_review',
      reasons: holdReasons,
      licenseSpdx: licence.licenseSpdx,
    };
  }

  return {
    decision: 'auto_publish',
    reasons: [],
    licenseSpdx: licence.licenseSpdx,
  };
}
