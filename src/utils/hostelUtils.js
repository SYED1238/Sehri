/**
 * Shared location category metadata & notes parsing helpers so Admin, Approvals,
 * Recipient Onboarding, and Rider portals can label any pinned spot (Hostel, PG,
 * Flat, House, Masjid, or custom name) without breaking existing database rows.
 */

export const LOCATION_CATEGORY_OPTIONS = [
  {
    id: 'hostel',
    label: 'Hostel',
    badge: 'Hostel',
    nameLabel: 'Hostel Name',
    placeholder: 'e.g. Al-Huda Scholars Hostel',
  },
  {
    id: 'pg',
    label: 'PG / Mess',
    badge: 'PG / Mess',
    nameLabel: 'PG / Residence Name',
    placeholder: 'e.g. Noor Residency PG',
  },
  {
    id: 'apartment',
    label: 'Flat / Apartment',
    badge: 'Flat / Apt',
    nameLabel: 'Apartment / Flat Name',
    placeholder: 'e.g. Green Park Flat 204',
  },
  {
    id: 'house',
    label: 'House / Room',
    badge: 'House / Room',
    nameLabel: 'House / Room Name',
    placeholder: 'e.g. 2nd Cross House No. 14',
  },
  {
    id: 'masjid',
    label: 'Masjid / Center',
    badge: 'Masjid',
    nameLabel: 'Masjid / Markaz Name',
    placeholder: 'e.g. Bilal Masjid Gate',
  },
  {
    id: 'other',
    label: 'Other / Custom',
    badge: 'Custom Spot',
    nameLabel: 'Custom Location Name',
    placeholder: 'e.g. Gate 3, Clinic, Shop, or Any Place',
  },
];

const TYPE_TAG_REGEX = /^\s*\[type:([^\]]{1,40})\]\s*/i;

/**
 * Extract structured category label + clean delivery notes from a hostel record.
 */
export function parseHostelMeta(hostel) {
  const rawNotes = String(hostel?.notes || '').trim();
  const match = rawNotes.match(TYPE_TAG_REGEX);
  const tagLabel = match ? match[1].trim() : '';
  const cleanNotes = match ? rawNotes.slice(match[0].length).trim() : rawNotes;

  if (!tagLabel) {
    return {
      categoryId: 'hostel',
      customType: '',
      badgeLabel: hostel?.parent_hostel_id ? 'Beside' : 'Hostel',
      cleanNotes,
    };
  }

  const preset = LOCATION_CATEGORY_OPTIONS.find(
    (opt) =>
      opt.id !== 'other' &&
      (opt.label.toLowerCase() === tagLabel.toLowerCase() ||
        opt.badge.toLowerCase() === tagLabel.toLowerCase() ||
        opt.id === tagLabel.toLowerCase())
  );

  if (preset) {
    return {
      categoryId: preset.id,
      customType: '',
      badgeLabel: preset.badge,
      cleanNotes,
    };
  }

  return {
    categoryId: 'other',
    customType: tagLabel,
    badgeLabel: tagLabel,
    cleanNotes,
  };
}

/**
 * Encode category + delivery notes cleanly into the single notes column without SQL changes.
 */
export function encodeHostelNotes(categoryId, customType, rawNotes) {
  const strippedNotes = String(rawNotes || '')
    .replace(TYPE_TAG_REGEX, '')
    .trim();

  let chosenLabel = '';
  if (categoryId === 'other') {
    const cleanCustom = String(customType || '')
      .replace(/[\[\]]/g, '')
      .trim()
      .slice(0, 32);
    chosenLabel = cleanCustom || 'Custom Spot';
  } else if (categoryId && categoryId !== 'hostel') {
    const preset = LOCATION_CATEGORY_OPTIONS.find((opt) => opt.id === categoryId);
    chosenLabel = preset?.label || '';
  }

  if (!chosenLabel) {
    return strippedNotes;
  }
  return strippedNotes ? `[type:${chosenLabel}] ${strippedNotes}` : `[type:${chosenLabel}]`;
}

/**
 * Build a clean full-screen map title without repeating the word "Location".
 */
export function formatPinTitle(categoryLabel) {
  const clean = String(categoryLabel || '').trim();
  if (!clean) return 'Pin Delivery Location';
  return /location$/i.test(clean) ? `Pin ${clean}` : `Pin ${clean} Location`;
}

export const GROUP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const GROUP_CODE_REGEX = /^MS-GRP-[A-HJ-NP-Z2-9]{8}$/;

export function normalizeGroupCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

export function isValidGroupCode(raw) {
  return GROUP_CODE_REGEX.test(normalizeGroupCode(raw));
}

export function generateLocalGroupCode(existingCodes = []) {
  const taken = new Set(existingCodes.map((c) => normalizeGroupCode(c)).filter(Boolean));
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = new Uint8Array(8);
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      throw new Error('Secure random generator unavailable for Group ID creation.');
    }
    let suffix = '';
    for (let i = 0; i < 8; i += 1) {
      suffix += GROUP_CODE_ALPHABET[bytes[i] % GROUP_CODE_ALPHABET.length];
    }
    const candidate = `MS-GRP-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error('Could not generate a unique Group ID.');
}

const STRICT_NUMBER_REGEX = /^-?[0-9]+(\.[0-9]+)?$/;

export function parseStrictCoord(value, min, max) {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < min || value > max) return null;
    return Number(value.toFixed(6));
  }
  const str = String(value).trim();
  if (!str || !STRICT_NUMBER_REGEX.test(str)) return null;
  const num = Number(str);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Number(num.toFixed(6));
}

export function isValidLatLng(lat, lng) {
  return parseStrictCoord(lat, -90, 90) !== null && parseStrictCoord(lng, -180, 180) !== null;
}

export function validateExactLocationPin({ coords, pinConfirmed } = {}) {
  const lat = parseStrictCoord(coords?.lat, -90, 90);
  const lng = parseStrictCoord(coords?.lng, -180, 180);
  if (lat === null || lng === null) {
    return {
      ok: false,
      error: 'Please drop the map pin on your exact delivery entrance before submitting.',
      coords: null,
    };
  }
  if (pinConfirmed !== true) {
    return {
      ok: false,
      error: 'Please inspect your selected map marker and click "Confirm Exact Pin" before submitting.',
      coords: { lat, lng },
    };
  }
  return {
    ok: true,
    error: '',
    coords: { lat, lng },
  };
}

export function isGroupPrivateLocation(hostel) {
  return hostel?.location_scope === 'group_private';
}

export function isLocationReviewed(hostel) {
  return Boolean(
    hostel?.location_reviewed_at && String(hostel?.location_reviewed_by || '').trim()
  );
}

export function formatExactCoords(lat, lng, decimals = 6) {
  const validLat = parseStrictCoord(lat, -90, 90);
  const validLng = parseStrictCoord(lng, -180, 180);
  if (validLat === null || validLng === null) return 'Invalid coordinates';
  return `${validLat.toFixed(decimals)}, ${validLng.toFixed(decimals)}`;
}
