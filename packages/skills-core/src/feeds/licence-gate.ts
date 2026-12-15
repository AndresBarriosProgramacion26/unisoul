import { canonicalSpdx, isUseRestrictedLicense, spdxFromLicenseText } from '../licence.js';

/**
 * Open-source SPDX identifiers accepted for Community directory skills.
 * Repos with no licence, NOASSERTION, UNLICENSED, or use-restricted licences
 * (PolyForm, BUSL, SSPL, proprietary, etc.) are rejected.
 */
export const COMMUNITY_ALLOWED_SPDX = new Set<string>([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BSD-3-Clause-Clear',
  '0BSD',
  'BSD',
  'ISC',
  'CC-BY-4.0',
  'CC0-1.0',
  'Unlicense',
  'MPL-2.0',
  'GPL-2.0-only',
  'GPL-2.0-or-later',
  'GPL-3.0-only',
  'GPL-3.0-or-later',
  'LGPL-2.1-only',
  'LGPL-2.1-or-later',
  'LGPL-3.0-only',
  'LGPL-3.0-or-later',
  'AGPL-3.0-only',
  'AGPL-3.0-or-later',
  'EPL-2.0',
  'BSL-1.0',
  'Zlib',
]);

const ADDITIONAL_SPDX_ALIASES: [RegExp, string][] = [
  [/^unlicense$/i, 'Unlicense'],
  [/^cc0[-\s]*1(?:\.0)?$/i, 'CC0-1.0'],
  [/^cc[-\s]*by[-\s]*4(?:\.0)?$/i, 'CC-BY-4.0'],
  [/^mpl[-\s]*2(?:\.0)?$/i, 'MPL-2.0'],
  [/^gpl[-\s]*3(?:\.0)?(?:[-\s]*only)?$/i, 'GPL-3.0-only'],
  [/^gpl[-\s]*3(?:\.0)?[-\s]*or[-\s]*later$/i, 'GPL-3.0-or-later'],
  [/^gpl[-\s]*2(?:\.0)?(?:[-\s]*only)?$/i, 'GPL-2.0-only'],
  [/^lgpl[-\s]*3(?:\.0)?(?:[-\s]*only)?$/i, 'LGPL-3.0-only'],
  [/^lgpl[-\s]*2\.1(?:[-\s]*only)?$/i, 'LGPL-2.1-only'],
  [/^agpl[-\s]*3(?:\.0)?(?:[-\s]*only)?$/i, 'AGPL-3.0-only'],
  [/^epl[-\s]*2(?:\.0)?$/i, 'EPL-2.0'],
  [/^bsl[-\s]*1(?:\.0)?$/i, 'BSL-1.0'],
  [/^zlib$/i, 'Zlib'],
];

const MISSING_MARKERS = new Set(['NONE', 'NOASSERTION', 'UNKNOWN', 'MIXED', 'OTHER', '']);

export function normaliseCommunitySpdx(value: string | null | undefined): string | null {
  const base = canonicalSpdx(value);
  if (!base) {
    return null;
  }
  const upper = base.toUpperCase();
  if (MISSING_MARKERS.has(upper)) {
    return null;
  }
  if (COMMUNITY_ALLOWED_SPDX.has(base)) {
    return base;
  }
  for (const [pattern, mapped] of ADDITIONAL_SPDX_ALIASES) {
    if (pattern.test(base)) {
      return mapped;
    }
  }
  return base;
}

export interface CommunityLicenceVerdict {
  allowed: boolean;
  licenseSpdx: string | null;
  reason: 'ok' | 'missing_licence' | 'restrictive_licence' | 'unrecognised_licence';
}

/**
 * Evaluate whether a discovered skill or repository has a recorded, non-restrictive
 * open-source licence suitable for Community directory ingestion.
 */
export function evaluateCommunityLicence(input: {
  licenseSpdx: string | null | undefined;
  licenseFileText?: string | null;
}): CommunityLicenceVerdict {
  let raw = input.licenseSpdx?.trim() || null;
  if (!raw || MISSING_MARKERS.has(raw.toUpperCase())) {
    raw = spdxFromLicenseText(input.licenseFileText);
  }
  if (
    input.licenseFileText &&
    /polyform|proprietary|all rights reserved|source-available|business source license|server side public license/i.test(
      input.licenseFileText,
    )
  ) {
    return {
      allowed: false,
      licenseSpdx: normaliseCommunitySpdx(raw),
      reason: 'restrictive_licence',
    };
  }
  if (!raw || MISSING_MARKERS.has(raw.toUpperCase())) {
    return { allowed: false, licenseSpdx: null, reason: 'missing_licence' };
  }
  if (isUseRestrictedLicense(raw) || /non[-\s]?commercial|cc-by-nc|nc-sa|nc-nd/i.test(raw)) {
    return { allowed: false, licenseSpdx: raw, reason: 'restrictive_licence' };
  }
  const spdx = normaliseCommunitySpdx(raw);
  if (!spdx) {
    return { allowed: false, licenseSpdx: null, reason: 'missing_licence' };
  }
  if (COMMUNITY_ALLOWED_SPDX.has(spdx)) {
    return { allowed: true, licenseSpdx: spdx, reason: 'ok' };
  }
  return { allowed: false, licenseSpdx: spdx, reason: 'unrecognised_licence' };
}
