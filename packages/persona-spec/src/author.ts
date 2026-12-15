export const DEFAULT_OFFICIAL_PERSONA_AUTHOR_NAME = 'Official';
export const FALLBACK_PERSONA_AUTHOR_NAME = 'Community creator';

export interface PersonaAuthorCredit {
  display_name: string;
  is_official: boolean;
}

export interface ResolvePersonaAuthorOptions {
  /** Display name used when `ownerIsAdmin === true`. Defaults to `'Official'`. */
  officialAuthorName?: string;
  /** Display name used when a non-admin owner has no display name. Defaults to `'Community creator'`. */
  fallbackAuthorName?: string;
}

/**
 * Resolve the public credit for a persona from its owner's official/admin flag.
 */
export function resolvePersonaAuthor(
  input: {
    ownerDisplayName?: string | null;
    ownerIsAdmin?: boolean | null;
  },
  options?: ResolvePersonaAuthorOptions,
): PersonaAuthorCredit {
  const officialName = options?.officialAuthorName ?? DEFAULT_OFFICIAL_PERSONA_AUTHOR_NAME;
  const fallbackName = options?.fallbackAuthorName ?? FALLBACK_PERSONA_AUTHOR_NAME;
  if (input.ownerIsAdmin === true) {
    return {
      display_name: officialName,
      is_official: true,
    };
  }
  return {
    display_name: input.ownerDisplayName?.trim() || fallbackName,
    is_official: false,
  };
}
