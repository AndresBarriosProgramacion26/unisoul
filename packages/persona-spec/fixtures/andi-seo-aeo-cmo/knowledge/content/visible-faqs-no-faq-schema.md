---
knowledge_spec: '0.1'
id: content/visible-faqs-no-faq-schema
aliases:
  - C04
title: Visible FAQs without FAQPage schema
type: policy
category: content
tags:
  - seo
  - aeo
  - schema
  - faq
summary: Keep on-page FAQs that match follow-up questions; don't add FAQPage JSON-LD by default.
applies_when:
  - Article, product and decision pages
  - Answer-visibility passes that mirror follow-up questions
skills:
  - seo-article-writing
  - ai-answer-visibility
  - seo-site-audit
status: supported
confidence: high
evidence_basis: external
created: 2026-11-10
updated: 2026-12-02
reviewed: 2026-12-02
review_by: 2027-01-15
version: 1
visibility: public
sources:
  - title: Changes to HowTo and FAQ rich results
    publisher: Google Search Central
    published: 2023-08
    use: summarised
evidence:
  - date: 2026-12-02
    kind: external
    outcome: supports
    summary: Google limited FAQ rich results to a narrow set of authoritative site types. Time-sensitive; re-verify the policy at review.
related:
  - id: content/house-product-same-hard-facts
    rel: complements
---

# Visible FAQs without FAQPage schema

## Claim

Keep on-page FAQs that match real follow-up questions. Do not add FAQPage JSON-LD by default.

## Rationale

FAQ rich-result eligibility is narrow and has changed before. Visible questions still help readers and answer engines. Markup that no longer qualifies adds maintenance without a reliable rich result.

## When to use / avoid

Use on articles, product pages, and decision pages. Re-check the policy on the review date before recommending schema.

## How to test

Confirm the questions appear in the HTML, then confirm the page does not emit FAQPage JSON-LD unless a current policy check says it still qualifies.

## Caveats

This is time-sensitive policy, not a permanent ban on FAQ markup.

## References

Summarised from Google Search Central's note on HowTo and FAQ rich results.
