import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  assertKnowledgeStorable,
  FilesKnowledgeStore,
  KnowledgeService,
  type PersonaRef,
} from '@unisoul-ai/knowledge';
import { parseKnowledgeEntry } from '@unisoul-ai/persona-spec';
import { EngineError } from './errors.js';
import {
  createPersonaFolder,
  isPersonaFolder,
  personaFolderContents,
  pinSkillInFolder,
  readPersonaFolder,
  unpinSkillInFolder,
  updatePersonaFolder,
  validatePersonaFolder,
  writePersonaFolder,
  type CreateLocalPersonaInput,
  type LocalPersona,
  type PersonaFolderValidation,
  type UpdateLocalPersonaInput,
} from './folder.js';
import { assertValidSlug, KNOWLEDGE_INDEX_FILE, slugify } from './layout.js';
import {
  personaSearchTexts,
  rankPersonas,
  type PersonaSearchResult,
  type PersonaSearchText,
} from './search.js';
import type { SkillPinInput } from './skills.js';

export const DEFAULT_LOCAL_WORKSPACE = 'local';

export interface PersonaLibraryOptions {
  /** Library home, for example `~/.unisoul` or a reserved Obsidian vault subfolder. */
  root: string;
  /** Workspace folder name. Defaults to `local`. */
  workspace?: string;
}

export interface LocalPersonaSummary {
  slug: string;
  name: string | null;
  description: string | null;
  revision: number | null;
  skill_count: number;
  app_count: number;
  has_knowledge: boolean;
  dir: string;
  /** Set when the folder could not be read. */
  error?: { code: string; message: string };
}

export interface CreateLibraryPersonaInput extends CreateLocalPersonaInput {
  /** Knowledge entry markdown. Each entry passes the Knowledge Spec and sensitive-content checks. */
  knowledge?: string[];
}

/**
 * A folder of local personas. The layout matches `FilesKnowledgeStore` so knowledge
 * reads and writes land in the same persona folder:
 *
 * ```txt
 * <root>/workspaces/<workspace>/personas/<slug>/     SOUL.md, skills/, KNOWLEDGE.md, knowledge/
 * <root>/workspaces/<workspace>/private/<slug>/      private knowledge overlay and history
 * ```
 *
 * The private folder is never exported with a persona.
 */
export class PersonaLibrary {
  readonly root: string;
  readonly workspace: string;
  private readonly store: FilesKnowledgeStore;

  constructor(options: PersonaLibraryOptions) {
    this.root = resolve(options.root);
    this.workspace = assertValidSlug(options.workspace ?? DEFAULT_LOCAL_WORKSPACE, 'Workspace');
    this.store = new FilesKnowledgeStore(this.root);
  }

  personasDir(): string {
    return join(this.root, 'workspaces', this.workspace, 'personas');
  }

  personaDir(slug: string): string {
    return join(this.personasDir(), assertValidSlug(slug, 'Persona slug'));
  }

  private ref(slug: string): PersonaRef {
    return { workspaceId: this.workspace, personaId: `local:${slug}`, slug };
  }

  private async requirePersona(slug: string): Promise<string> {
    const dir = this.personaDir(slug);
    if (!(await isPersonaFolder(dir))) {
      throw new EngineError('persona_not_found', `No persona "${slug}" in ${this.personasDir()}.`);
    }
    return dir;
  }

  async list(): Promise<LocalPersonaSummary[]> {
    let names: string[];
    try {
      names = (await readdir(this.personasDir(), { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
    const rows: LocalPersonaSummary[] = [];
    for (const name of names) {
      const dir = join(this.personasDir(), name);
      if (!(await isPersonaFolder(dir))) {
        continue;
      }
      try {
        const persona = await readPersonaFolder(dir);
        rows.push({
          slug: persona.soul.slug,
          name: persona.soul.name,
          description: persona.soul.description,
          revision: persona.soul.revision,
          skill_count: persona.soul.skills.length,
          app_count: persona.soul.apps.length,
          has_knowledge: persona.knowledgeIndexMarkdown !== null,
          dir,
        });
      } catch (error) {
        if (!(error instanceof EngineError)) {
          throw error;
        }
        rows.push({
          slug: name,
          name: null,
          description: null,
          revision: null,
          skill_count: 0,
          app_count: 0,
          has_knowledge: false,
          dir,
          error: { code: error.code, message: error.message },
        });
      }
    }
    return rows;
  }

  /**
   * Find personas from what a person remembers: a name, a topic, a skill, a knowledge
   * title or a source. Private knowledge is searched too, because the library is the
   * person's own. Folders that do not read are skipped.
   */
  async search(query: string, options: { limit?: number } = {}): Promise<PersonaSearchResult> {
    const candidates = [];
    for (const row of await this.list()) {
      if (row.error) {
        continue;
      }
      const persona = await readPersonaFolder(row.dir);
      const { service, ref } = this.knowledge(persona.soul.slug);
      const overlay: PersonaSearchText[] = (
        await service.search(ref, { layer: 'overlay' })
      ).flatMap((hit) => [
        { field: 'knowledge' as const, text: hit.title },
        { field: 'knowledge' as const, text: hit.summary },
      ]);
      candidates.push({ persona, texts: personaSearchTexts(persona, overlay) });
    }
    return rankPersonas(query, candidates, options);
  }

  async get(slug: string): Promise<LocalPersona> {
    return readPersonaFolder(await this.requirePersona(slug));
  }

  async create(input: CreateLibraryPersonaInput): Promise<LocalPersona> {
    const { knowledge, ...rest } = input;
    const slug = assertValidSlug(rest.slug?.trim() || slugify(rest.name ?? ''), 'Persona slug');
    const dir = this.personaDir(slug);
    if (await isPersonaFolder(dir)) {
      throw new EngineError('persona_exists', `Persona "${slug}" already exists.`);
    }
    // Check every entry before anything is written, so a refused entry does not leave a
    // half-made persona behind.
    for (const markdown of knowledge ?? []) {
      const entry = parseKnowledgeEntry(markdown);
      assertKnowledgeStorable(entry, { publishing: entry.visibility === 'public' });
    }
    const created = await createPersonaFolder(dir, { ...rest, slug });
    if (knowledge && knowledge.length > 0) {
      await this.knowledge(slug).service.importEntries(this.ref(slug), knowledge);
      // Private entries go to the overlay outside the persona folder, so there may be
      // no KNOWLEDGE.md to point SOUL.md at.
      const persona = await readPersonaFolder(dir);
      return persona.knowledgeIndexMarkdown === null ? persona : this.linkKnowledge(slug);
    }
    return created;
  }

  async update(slug: string, patch: UpdateLocalPersonaInput): Promise<LocalPersona> {
    return updatePersonaFolder(await this.requirePersona(slug), patch);
  }

  async validate(slug: string): Promise<PersonaFolderValidation> {
    return validatePersonaFolder(this.personaDir(slug));
  }

  async pinSkill(slug: string, input: SkillPinInput): Promise<LocalPersona> {
    return pinSkillInFolder(await this.requirePersona(slug), input);
  }

  async unpinSkill(slug: string, skillSlug: string): Promise<LocalPersona> {
    return unpinSkillInFolder(await this.requirePersona(slug), skillSlug);
  }

  /**
   * Copy a persona folder into the library. The folder must validate without errors.
   * Files are copied as they are; SOUL.md is not re-rendered.
   */
  async importFolder(source: string, options: { overwrite?: boolean } = {}): Promise<LocalPersona> {
    const validation = await validatePersonaFolder(source);
    if (!validation.ok || !validation.persona) {
      throw new EngineError('persona_invalid', `${source} does not validate.`, {
        issues: validation.issues.filter((issue) => issue.severity === 'error'),
      });
    }
    const slug = validation.persona.soul.slug;
    const dir = this.personaDir(slug);
    if (!options.overwrite && (await isPersonaFolder(dir))) {
      throw new EngineError('persona_exists', `Persona "${slug}" already exists.`);
    }
    await writePersonaFolder(dir, personaFolderContents(validation.persona), {
      overwrite: options.overwrite,
    });
    return readPersonaFolder(dir);
  }

  /** Copy a persona out of the library. The private overlay is not included. */
  async exportFolder(
    slug: string,
    target: string,
    options: { overwrite?: boolean } = {},
  ): Promise<void> {
    const persona = await this.get(slug);
    await writePersonaFolder(target, personaFolderContents(persona), options);
  }

  /** The shared knowledge service, bound to this persona's folder. */
  knowledge(slug: string): { service: KnowledgeService; ref: PersonaRef } {
    assertValidSlug(slug, 'Persona slug');
    return { service: new KnowledgeService(this.store), ref: this.ref(slug) };
  }

  /**
   * After knowledge writes, make SOUL.md point at KNOWLEDGE.md with the current entry
   * count. This is an update, so the revision goes up by one.
   */
  async linkKnowledge(slug: string): Promise<LocalPersona> {
    const dir = await this.requirePersona(slug);
    const persona = await readPersonaFolder(dir);
    if (persona.knowledgeIndexMarkdown === null) {
      throw new EngineError(
        'knowledge_missing',
        `Persona "${slug}" has no ${KNOWLEDGE_INDEX_FILE}.`,
      );
    }
    return updatePersonaFolder(dir, {});
  }
}
