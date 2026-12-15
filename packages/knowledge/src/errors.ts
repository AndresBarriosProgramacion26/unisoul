import type { KnowledgePublishFinding } from '@unisoul-ai/persona-spec';

export class KnowledgeServiceError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, status = 400, details?: Record<string, unknown>) {
    super(message);
    this.name = 'KnowledgeServiceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export class KnowledgeContentError extends KnowledgeServiceError {
  readonly disposition: 'blocked' | 'review';
  readonly findings: KnowledgePublishFinding[];

  constructor(disposition: 'blocked' | 'review', findings: KnowledgePublishFinding[]) {
    super(
      disposition === 'blocked' ? 'knowledge_sensitive_blocked' : 'knowledge_needs_review',
      disposition === 'blocked'
        ? 'Knowledge must not contain secrets, credentials, or personal data.'
        : 'This knowledge looks like private business data or a private memory. Rewrite it in general terms, without the customer, site, or absolute figures, then try again.',
      400,
      { disposition, findings },
    );
    this.disposition = disposition;
    this.findings = findings;
  }
}
