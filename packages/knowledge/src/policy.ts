import {
  knowledgeFindingDisposition,
  scanKnowledgeEntry,
  sourceLicenceBlocksPublish,
  validateKnowledgeEntry,
  type KnowledgeEntry,
  type KnowledgePublishFinding,
  type KnowledgeSource,
} from '@unisoul-ai/persona-spec';
import { canonicalSpdx, isUseRestrictedLicense } from '@unisoul-ai/skills-core';
import { KnowledgeContentError, KnowledgeServiceError } from './errors.js';

const REVIEW_CODES = new Set(['business_info', 'internal_url', 'private_memory']);

/**
 * Secrets, credentials, and personal data block the write.
 * Likely business data is flagged and not stored until the text is rewritten.
 * Runs for private and public entries.
 */
export function assertKnowledgeStorable(
  entry: KnowledgeEntry,
  options?: { publishing?: boolean },
): void {
  const findings = scanKnowledgeEntry(entry).filter(
    (finding) => options?.publishing || finding.code !== 'source_licence',
  );
  const blocking = findings.filter((finding) => knowledgeFindingDisposition(finding) === 'block');
  const review = findings.filter((finding) => knowledgeFindingDisposition(finding) === 'review');
  if (blocking.length > 0) {
    throw new KnowledgeContentError('blocked', blocking);
  }
  if (review.length > 0) {
    throw new KnowledgeContentError('review', review);
  }

  const structural = validateKnowledgeEntry(entry).filter((issue) => {
    if (issue.severity !== 'error') {
      return false;
    }
    if (!options?.publishing && issue.code === 'source_licence') {
      return false;
    }
    if (
      issue.code === 'secret' ||
      issue.code === 'email' ||
      issue.code === 'phone' ||
      issue.code === 'injection' ||
      REVIEW_CODES.has(issue.code)
    ) {
      return false;
    }
    return true;
  });
  if (structural.length > 0) {
    throw new KnowledgeServiceError(
      structural[0]?.code ?? 'invalid_knowledge',
      structural[0]?.message ?? 'Knowledge entry is not valid.',
      400,
      { issues: structural },
    );
  }
}

export function sourceLicenceFinding(source: KnowledgeSource): KnowledgePublishFinding | null {
  const blocked =
    sourceLicenceBlocksPublish(source) ||
    ((source.use === 'quoted' || source.use === 'adapted') &&
      (canonicalSpdx(source.licence) === null || isUseRestrictedLicense(source.licence)));
  if (!blocked) {
    return null;
  }
  return {
    severity: 'error',
    code: 'source_licence',
    message: `Source "${source.title}" is ${source.use ?? 'used'} without a licence that allows that use.`,
    path: 'sources',
  };
}

export function assertPublishableEntry(entry: KnowledgeEntry): void {
  assertKnowledgeStorable(entry, { publishing: true });
  const licenceFindings = (entry.sources ?? [])
    .map((source) => sourceLicenceFinding(source))
    .filter((finding): finding is KnowledgePublishFinding => Boolean(finding));
  if (licenceFindings.length > 0) {
    throw new KnowledgeContentError('blocked', licenceFindings);
  }
}

/**
 * True when the text holds a likely secret or credential (the scan's `secret`
 * code only). Shared Agent memory reuses this without the
 * business-information, contact or internal-URL rules.
 */
export function containsSecret(text: string): boolean {
  return findingsForProse(text).some((finding) => finding.code === 'secret');
}

export function findingsForProse(text: string): KnowledgePublishFinding[] {
  const stub: KnowledgeEntry = {
    knowledge_spec: '0.1',
    id: 'content/scan',
    title: 'Scan',
    type: 'fact',
    category: 'content',
    summary: 'Scan',
    status: 'untested',
    confidence: 'low',
    created: '2026-12-02',
    updated: '2026-12-02',
    version: 1,
    visibility: 'private',
    extras: {},
    body: text,
  };
  return scanKnowledgeEntry(stub).filter((finding) => finding.path === 'body');
}
