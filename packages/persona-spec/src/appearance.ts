import { PersonaError, type PersonaAppearance } from './types.js';

/** Brand token backgrounds allowed for persona icon/emoji avatars. */
export const PERSONA_AVATAR_BG_COLORS = [
  '#7FE3C5',
  '#37C6A4',
  '#121826',
  '#F5FBF8',
  '#78A9FF',
] as const;

export type PersonaAvatarBgColor = (typeof PERSONA_AVATAR_BG_COLORS)[number];

export const DEFAULT_PERSONA_AVATAR_BG: PersonaAvatarBgColor = '#37C6A4';

/** Curated icon set rendered across Web UI and persona OG images. */
export const PERSONA_CURATED_ICON_IDS = [
  'sparkles',
  'compass',
  'code',
  'pen',
  'megaphone',
  'chart',
  'briefcase',
  'book',
  'shield',
  'rocket',
  'bolt',
  'globe',
] as const;

export type PersonaCuratedIconId = (typeof PERSONA_CURATED_ICON_IDS)[number];

const BG_SET = new Set<string>(PERSONA_AVATAR_BG_COLORS);
const ICON_ID_SET = new Set<string>(PERSONA_CURATED_ICON_IDS);

/** Matches strings containing at least one Unicode Extended Pictographic emoji (allows ZWJ / variation selectors / skin tones). */
const HAS_EMOJI_RE = /\p{Extended_Pictographic}/u;
const MAX_EMOJI_LENGTH = 16;
const MAX_IMAGE_URL_LENGTH = 2048;

export interface PersonaIconInput {
  emoji?: string | null;
  icon_id?: string | null;
  bg?: string | null;
}

export interface PersonaAppearanceInputFields {
  appearance?: PersonaAppearance | null;
  icon?: PersonaIconInput | null;
  image_url?: string | null;
}

export function normalizePersonaAvatarBg(raw: unknown): PersonaAvatarBgColor {
  if (raw === undefined || raw === null || raw === '') {
    return DEFAULT_PERSONA_AVATAR_BG;
  }
  if (typeof raw !== 'string') {
    throw new PersonaError(
      'invalid_appearance',
      `Avatar background must be one of: ${PERSONA_AVATAR_BG_COLORS.join(', ')}.`,
      400,
    );
  }
  const normalized = raw.trim().toUpperCase();
  if (!BG_SET.has(normalized)) {
    throw new PersonaError(
      'invalid_appearance',
      `Unsupported avatar background "${raw}". Allowed brand tokens: ${PERSONA_AVATAR_BG_COLORS.join(', ')}.`,
      400,
    );
  }
  return normalized as PersonaAvatarBgColor;
}

export function normalizePersonaEmoji(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new PersonaError('invalid_appearance', 'Avatar emoji must be a string.', 400);
  }
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_EMOJI_LENGTH ||
    /\s/.test(trimmed) ||
    !HAS_EMOJI_RE.test(trimmed)
  ) {
    throw new PersonaError(
      'invalid_appearance',
      'Avatar emoji must be a single emoji character.',
      400,
    );
  }
  return trimmed;
}

export function normalizePersonaIconId(raw: unknown): PersonaCuratedIconId {
  if (typeof raw !== 'string') {
    throw new PersonaError('invalid_appearance', 'Avatar icon_id must be a string.', 400);
  }
  const normalized = raw.trim().toLowerCase();
  if (!ICON_ID_SET.has(normalized)) {
    throw new PersonaError(
      'invalid_appearance',
      `Unknown icon_id "${raw}". Allowed icons: ${PERSONA_CURATED_ICON_IDS.join(', ')}.`,
      400,
    );
  }
  return normalized as PersonaCuratedIconId;
}

export function normalizePersonaImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') {
    throw new PersonaError('invalid_appearance', 'Avatar image_url must be an HTTPS URL.', 400);
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_IMAGE_URL_LENGTH) {
    throw new PersonaError(
      'invalid_appearance',
      'Avatar image_url must be a valid HTTPS URL.',
      400,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new PersonaError(
      'invalid_appearance',
      'Avatar image_url must be a valid HTTPS URL.',
      400,
    );
  }
  if (parsed.protocol !== 'https:') {
    throw new PersonaError('invalid_appearance', 'Avatar image_url must use https://.', 400);
  }
  return parsed.toString();
}

function normalizeIconObject(icon: PersonaIconInput): PersonaAppearance {
  const hasEmoji =
    icon.emoji !== undefined && icon.emoji !== null && String(icon.emoji).trim() !== '';
  const hasIconId =
    icon.icon_id !== undefined && icon.icon_id !== null && String(icon.icon_id).trim() !== '';
  if (hasEmoji && hasIconId) {
    throw new PersonaError(
      'invalid_appearance',
      'Provide either icon.emoji or icon.icon_id, not both.',
      400,
    );
  }
  if (!hasEmoji && !hasIconId) {
    throw new PersonaError('invalid_appearance', 'Provide either icon.emoji or icon.icon_id.', 400);
  }
  const bg = normalizePersonaAvatarBg(icon.bg);
  if (hasEmoji) {
    return { kind: 'icon', emoji: normalizePersonaEmoji(icon.emoji), bg };
  }
  return { kind: 'icon', icon_id: normalizePersonaIconId(icon.icon_id), bg };
}

/**
 * Normalize persona appearance from either canonical `appearance` or MCP/REST
 * shorthand `icon` / `image_url`.
 *
 * Returns:
 * - `undefined` when no appearance fields were provided (caller keeps existing value)
 * - `null` when explicitly cleared (caller resets to default initial avatar)
 * - `PersonaAppearance` when valid
 */
export function resolvePersonaAppearanceInput(
  input: PersonaAppearanceInputFields,
): PersonaAppearance | null | undefined {
  const hasAppearance = input.appearance !== undefined;
  const hasIcon = input.icon !== undefined;
  const hasImageUrl = input.image_url !== undefined;

  if (!hasAppearance && !hasIcon && !hasImageUrl) {
    return undefined;
  }

  if (
    hasIcon &&
    input.icon !== null &&
    hasImageUrl &&
    input.image_url !== null &&
    input.image_url !== ''
  ) {
    throw new PersonaError(
      'invalid_appearance',
      'Provide either icon or image_url, not both.',
      400,
    );
  }

  if (hasAppearance) {
    if (input.appearance === null) {
      return null;
    }
    if (typeof input.appearance !== 'object') {
      throw new PersonaError(
        'invalid_appearance',
        'Persona appearance must be an object or null.',
        400,
      );
    }
    const raw = input.appearance as unknown as Record<string, unknown>;
    if (raw.kind === 'icon') {
      return normalizeIconObject({
        emoji: raw.emoji as string | undefined,
        icon_id: raw.icon_id as string | undefined,
        bg: raw.bg as string | undefined,
      });
    }
    if (raw.kind === 'image') {
      return { kind: 'image', image_url: normalizePersonaImageUrl(raw.image_url) };
    }
    throw new PersonaError(
      'invalid_appearance',
      'Persona appearance.kind must be "icon" or "image".',
      400,
    );
  }

  if (hasIcon) {
    if (input.icon === null) {
      return null;
    }
    if (typeof input.icon !== 'object') {
      throw new PersonaError('invalid_appearance', 'Persona icon must be an object or null.', 400);
    }
    return normalizeIconObject(input.icon);
  }

  if (hasImageUrl) {
    if (input.image_url === null || input.image_url === '') {
      return null;
    }
    return { kind: 'image', image_url: normalizePersonaImageUrl(input.image_url) };
  }

  return undefined;
}
