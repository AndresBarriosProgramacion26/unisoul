# Persona Spec v0

> **Status:** Draft v0 (`spec_version: "0.1"`). Published as `@unisoul-ai/persona-spec` (Apache-2.0).

## 1. Purpose

A **Persona** is a portable, host-neutral blueprint for an Agent:

- **Mission** — the outcome the Agent pursues, who it is for, context, outcomes, and constraints.
- **Soul & Instructions** — how the Agent behaves, orchestrates its skills, checks guardrails, and formats outputs.
- **Skills** — an ordered list of pinned skill slugs attached to the Persona.
- **Apps** — declared external apps (`requires` or `works_with`).
- **Knowledge** (optional) — a `KNOWLEDGE.md` index plus `knowledge/<category>/<entry>.md` entries. See §7.

Two invariants are enforced by design:

1. **No credentials or private memory.** A Persona declares the apps it needs; each recipient connects their own apps (via a managed host or a bring-your-own MCP endpoint).
2. **No schedules.** Personas do not embed cron expressions or schedules. The Agent and user agree on cadence directly.

## 2. Spec Versioning

Portable Persona documents carry a `spec_version` field:

```json
{
  "spec_version": "0.1"
}
```

The JSON Schema lives at `schema/persona.v0.schema.json` (JSON Schema Draft 2020-12, `$id: urn:persona-spec:v0:persona.schema.json`).

## 3. Portable `soul.md` Format

`soul.md` is a human-readable Markdown document with YAML frontmatter that round-trips via `renderPersonaSoulMarkdown` and `parsePersonaSoulMarkdown`.

Persona visibility is `private` or `public`. The renderer writes the canonical value. The parser also accepts the deprecated aliases `draft` and `incomplete` (`private`) and `published` (`public`). Knowledge entry visibility uses the same two words and is a separate field (§7). Persona status is not part of the persona hash.

### 3.1 Frontmatter

```yaml
---
spec_version: '0.1'
name: 'SEO Specialist'
slug: 'seo-specialist'
revision: 2
status: public
sha256: '...'
published_at: '2026-11-27T00:00:00.000Z'
skills:
  - seo-audit
apps:
  - slug: notion
    relation: works_with
    connectable: true
---
```

`spec_version` is optional in legacy exports and defaults to `"0.1"` for new spec v0 documents.

### 3.2 Markdown Sections

- `# <name>` followed by an optional description paragraph.
- `## Mission` — goal paragraph, optional `**Who it's for:**`, `**Context:**`, `### Outcomes`, and `### Constraints`.
- `## Soul & Instructions` — optional `### Summary` and `### Instructions` subheadings (emitted when `renderPersonaSoulMarkdown` is called with `{ explicitSoulSubheadings: true }`, or plain leading paragraphs in legacy exports), `### Objectives`, `### Skill orchestration` (``- `skill_slug` — when (apps: a, b)``), `### Guardrails`, `### Required inputs`, `**Output standard:**`, and `### Workflows`.
- `## Skills` — bulleted list of attached skills (``- Name (`slug`) — reason`` or ``- `slug` — reason``), or `_None attached._`.
- `## Apps` — bulleted list of declared apps (``- `slug` (relation, route) — note``), or `_No apps referenced._`.
- `## Knowledge` — present only when the persona has `KNOWLEDGE.md`. It tells an agent that the index is reference material, to consult it before acting on strategy, to load entries with `aa__knowledge`, to record evidence or refinements with `aa__knowledge_write`, and that knowledge must never contain sensitive information. `renderPersonaSoulMarkdown` emits this section when `knowledge` is set. `ensureSoulKnowledgeReference` inserts the frontmatter pin and the section once; a second call does not duplicate it. A persona with no knowledge omits the section.

### 3.3 Round-Trip Notes

- **Explicit subheadings (recommended for spec/standalone exports):** Pass `{ explicitSoulSubheadings: true }` to `renderPersonaSoulMarkdown` to emit explicit `### Summary` and `### Instructions` headings under `## Soul & Instructions`. `parsePersonaSoulMarkdown` always checks for `### Summary` and `### Instructions` first, enabling unambiguous round-tripping even for instructions-only personas or multi-paragraph summaries/instructions.
- **Legacy fallback:** When neither `### Summary` nor `### Instructions` is present under `## Soul & Instructions` (for example in existing hosted `soul.md` exports, where `explicitSoulSubheadings` defaults to `false`), `parsePersonaSoulMarkdown` falls back to the leading-paragraph heuristic: a single leading paragraph populates `soul.summary`; two or more paragraphs populate `soul.summary` with the first paragraph and `soul.instructions` with the remainder.
- `skills` and `apps` declared in frontmatter are merged with the Markdown sections so metadata (`name`, `reason`, `note`) is preserved while frontmatter remains authoritative for slugs and `connectable` flags.

## 4. Deterministic Hashing

`hashPersonaVersion(input)` computes `SHA-256` over a canonical JSON representation (sorted object keys, skills ordered by `sort_order`, apps ordered by `app_slug`). Two equivalent Persona versions always produce the same 64-character lowercase hex digest.

A `knowledge` array of `{ id, entry_sha256 }` is included only when it is non-empty, sorted by `id`. A persona with no knowledge, or with an empty knowledge list, hashes byte-identically to the payload from before Knowledge Spec v0.

## 5. Checklist & Publish Readiness

- `evaluatePersonaChecklist` requires a non-placeholder `mission.goal`, at least 1 pinned skill, and usable `soul` content (`summary`, `instructions`, `objectives`, or `skill_orchestration`).
- `evaluatePersonaPublishReadiness` adds the rule that no private/unsourced skills (`origin === 'user'`) may be attached to a public Persona until promoted or replaced.
- `assertValidSoulInput` rejects accidental stringified objects such as `"[object Object]"`.

## 6. Host Neutrality

Checklist formatters (`formatReadinessSummary`, `buildPersonaAppSetupInstructions`, `buildPersonaInstallInstructions`, `evaluatePersonaPublishReadiness`), author resolution (`resolvePersonaAuthor`), and `renderPersonaSoulMarkdown` default to host-neutral wording and accept optional host callbacks/options so hosted platforms can inject their own connection flows and tool names without coupling the spec to any specific host.

## 7. Knowledge Spec v0

Knowledge is an optional, first-class persona component alongside `soul.md`, skills, and apps. `KNOWLEDGE.md` is treated like `soul.md`: it is part of the persona manifest, the portable folder, export, publish, and fork, and the capped index is injected with the soul when a persona is applied. A persona with no knowledge stays valid, omits the Knowledge section, and hashes byte-identically to a persona from before this spec.

When `KNOWLEDGE.md` exists, `soul.md` links to it. The link is the `## Knowledge` section in §3.2 and a frontmatter pin. The pin may be the path alone or a mapping:

```yaml
knowledge: KNOWLEDGE.md
```

```yaml
knowledge:
  index: KNOWLEDGE.md
  entries: 4
  sha256: '<hash of the pinned public entry set>'
```

`renderPersonaSoulMarkdown` emits the pin and the section only when the caller sets `knowledge`. `validateSoulKnowledgeLink` warns when `KNOWLEDGE.md` exists and `soul.md` does not reference it, and when `soul.md` references knowledge but the index is absent. The section is not stored inside `soul.instructions`, so it does not change `hashPersonaVersion` by itself.

### 7.1 Files

```txt
KNOWLEDGE.md
knowledge/<category>/<entry>.md
```

Both are Markdown with YAML frontmatter that Obsidian can read (`aliases`, `tags`, ISO dates). Categories are one folder deep. The `category` field is authoritative; the folder is a convenience, so moving a file does not change `id`. Links in the body are ordinary relative Markdown links. Machine relationships live in `related` as stable ids.

The JSON Schemas are:

- `schema/knowledge-entry.v0.schema.json` (`$id: urn:persona-spec:v0:knowledge-entry.schema.json`)
- `schema/knowledge-index.v0.schema.json` (`$id: urn:persona-spec:v0:knowledge-index.schema.json`)

Parsers: `parseKnowledgeEntry`, `renderKnowledgeEntry`, `parseKnowledgeIndex`, `renderKnowledgeIndex`, `validateKnowledgeEntry`, `validateKnowledgeBundle`, `hashKnowledgeEntry`. Unknown frontmatter keys are kept and written back.

### 7.2 Entry fields

Required: `knowledge_spec` (`"0.1"`), `id`, `title`, `type`, `category`, `summary`, `status`, `confidence`, `created`, `updated`, `version`.

`summary` is the one line copied into the index. A frontmatter `description` fills `summary` when `summary` is absent. `modified` fills `updated`. `review_after` fills `review_by`. `rationale` is optional frontmatter; the body may also use `## Rationale`.

`type`: `strategy`, `framework`, `heuristic`, `policy`, `fact`, `research`, `example`, `observation`.

`status`: `untested`, `testing`, `supported`, `mixed`, `refuted`, `superseded`. `confidence`: `low`, `medium`, `high`. Status and confidence are independent.

Lifecycle, enforced by `validateKnowledgeEntry` and the entry schema:

- `testing` requires `review_by`.
- `supported` requires evidence whose outcome is `supports`.
- `mixed` requires evidence whose outcome is `mixed`.
- `refuted` requires `refuted_reason` and evidence whose outcome is `contradicts`.
- `superseded` requires `superseded_by`. Entries are not deleted.

`visibility` is `public` or `private`. Missing means `private`. The alias `published` normalizes to `public`.

`sources[]`: `title`, `url`, `author`, `publisher`, `published`, `accessed`, `licence`, and `use` (`summarised`, `quoted`, `adapted`, `linked`).

`evidence[]`: `date`, `kind`, `outcome` (`supports`, `contradicts`, `mixed`, `inconclusive`), `summary`, optional `ref`. A summary states the outcome in general terms (what was tested and which way it moved). It does not name the client, site, account, or absolute figures.

`related[]`: `{ id, rel }` with `rel` one of `supports`, `contradicts`, `refines`, `complements`, `depends_on`, `tested_by`, `supersedes`, `superseded_by`.

### 7.3 Published licence

Published knowledge (`visibility: public`) defaults to **CC-BY-4.0** when `licence` is omitted. The schema records that default. Creators may override it with another licence, including a stricter one. The override is stored as written. Private entries do not receive the default.

That default is the entry's own text. It does not rewrite a source's licence. `quoted` and `adapted` sources still fail closed when their licence is missing, `unknown`, no-derivatives, or unlicensed. `summarised` and `linked` stay open.

### 7.4 Index and injection

`KNOWLEDGE.md` frontmatter carries `knowledge_spec`, `persona`, `title`, `updated`, and an optional `entries` count that must match the body. Each bullet is:

```markdown
- [Title](knowledge/category/entry.md) — `category/entry` · supported · One-line summary.
```

A `review YYYY-MM-DD` segment is optional and must match the entry's `review_by`. The summary must match the entry summary. The validator checks that every indexed path exists and that id, status, and visibility agree. Private entries are not indexed. The private overlay lives outside the persona folder and is never part of this bundle.

The injected index cap is **1500** estimated tokens (`KNOWLEDGE_INDEX_INJECTED_TOKEN_CAP`, `ceil(characters / 4)`). On apply, the index is always available. Under the cap, the original index is injected. Over the cap, `knowledgeIndexForInjection` keeps `supported` and `testing` rows and adds per-category counts for the rest. Full entries load on demand. Knowledge is reference material and ranks below the host, the soul's hard lines, and the user.

### 7.5 Two layers and sharing

Layer A is the published, versioned, forkable bundle (`KNOWLEDGE.md` plus public entries). Layer B is the private per-instance overlay: new entries and local status. Layer B is never exported. Neither layer may hold sensitive information (§7.5.1).

A user's sanitised learnings publish only to that user's own fork. They are not suggested back to the original persona in v1.

### 7.5.1 Sensitive content (normative)

Knowledge **MUST NOT** contain sensitive information. This applies to public entries, private entries, evidence summaries, and observations. The private overlay is not a place to store material that would be unsafe to publish.

Sensitive information includes:

- secrets and credentials (API keys, tokens, passwords, private keys, connection strings)
- personal data (email addresses, phone numbers, and other direct identifiers)
- private client or business data (revenue, traffic, customer names, absolute site metrics, internal URLs)
- private memories

Specific outcomes and observations belong in an evidence `summary` written in general terms, so the entry stays reusable without exposing the source. `scanKnowledgeEntry` and `validateKnowledgeEntry` run these checks on every entry, including `visibility: private`. Secrets, credentials, and personal data are errors. Likely business data, internal URLs, and private-memory phrasing are warnings the writer must review and remove before the entry is stored. Prompt injection is an error on every entry. The source-licence gate still applies when an entry is public.

Aura may later implement an optional `KnowledgeIntelligence` hook. The hook is not required, and this package does not call it.

### 7.6 Fixture

`fixtures/andi-seo-aeo-cmo/` is a public Andi SEO/AEO CMO example: `SOUL.md`, an index, and four entries. `SOUL.md` includes the Knowledge reference. It contains no private client figures. The entry files omit `licence`, so parsing them shows the CC-BY-4.0 default.

### 7.7 Out of scope for this spec package

Database tables, MCP tools, gateway or web changes, importers, and Aura itself are later phases.
