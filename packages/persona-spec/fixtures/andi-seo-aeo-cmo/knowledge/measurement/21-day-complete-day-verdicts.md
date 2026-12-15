---
knowledge_spec: '0.1'
id: measurement/21-day-complete-day-verdicts
aliases:
  - M01
title: 21-day verdicts on equal complete-day windows
type: framework
category: measurement
tags:
  - seo
  - search-console
  - measurement
  - experiments
summary: Judge a change about 21 days after it ships, on equal windows of finished Search Console days.
rationale: A partial final day pulls every total down and can flip a verdict. Equal windows of finished days keep the comparison honest.
applies_when:
  - Every before-and-after verdict on a shipped SEO change
skills:
  - seo-content-refresh
apps:
  - google-search-console
status: supported
confidence: high
evidence_basis: own
created: 2026-11-30
updated: 2026-12-02
reviewed: 2026-12-02
review_by: 2027-03-02
version: 1
visibility: public
evidence:
  - date: 2026-11-30
    kind: experiment
    outcome: supports
    summary: An after-window that included a partial day understated that day's clicks by roughly 4x and biased every total downward. Recasting onto equal complete-day windows fixed the verdicts. Site and absolute figures withheld.
related:
  - id: content/visible-faqs-no-faq-schema
    rel: complements
---

# 21-day verdicts on equal complete-day windows

## Claim

Judge a change about 21 days after it ships, on equal windows of finished Search Console days. Drop partial days. Name confounders.

## Rationale

Search Console days keep filling in after they appear. A window that ends on today compares a finished before-period with an unfinished after-period.

## When to use / avoid

Use for every before-and-after verdict on a shipped change. Do not use a partial day to declare a winner.

## How to test

Build two windows with the same number of complete days, then note any overlapping site change, season, or outage before writing the verdict.

## Caveats

The evidence is written in general terms. Named sites, accounts, absolute figures, and private memories are not stored in knowledge.

## Evidence log

The public summary records the direction of the bias only. The raw export is not part of this entry.

## References

Own experiment, sanitised before publish. No external passage is quoted.
