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
