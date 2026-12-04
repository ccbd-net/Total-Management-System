const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export function toAsciiDigits(val?: string | null): string {
  if (!val) return '';
  return String(val).replace(/[০-৯]/g, (d) => {
    const idx = BN_DIGITS.indexOf(d);
    return idx >= 0 ? String(idx) : d;
  });
}

/**
 * Extracts numeric parts from a vehicle registration string so numbers like
 * ০১৬৩, ০১৬৬, ১৫৫৩ sort strictly small-to-large regardless of Dhaka Metro prefixes.
 */
function extractVehicleSortKeys(regNo?: string | null): {
  primaryNumber: number;
  allNumbers: number[];
  asciiText: string;
} {
  const asciiText = toAsciiDigits(regNo).trim();
  const matches = asciiText.match(/\d+/g) || [];
  const allNumbers = matches.map((m) => parseInt(m, 10)).filter((n) => !Number.isNaN(n));
  // Use the final numeric block (the 4-digit bus number e.g. 0163, 0166, 1553) as primary sort key
  const primaryNumber = allNumbers.length > 0 ? allNumbers[allNumbers.length - 1] : Number.POSITIVE_INFINITY;
  return { primaryNumber, allNumbers, asciiText };
}

export function compareVehicleRegNo(aRegNo?: string | null, bRegNo?: string | null): number {
  const ka = extractVehicleSortKeys(aRegNo);
  const kb = extractVehicleSortKeys(bRegNo);

  if (ka.primaryNumber !== kb.primaryNumber) {
    return ka.primaryNumber - kb.primaryNumber;
  }

  const maxLen = Math.max(ka.allNumbers.length, kb.allNumbers.length);
  for (let i = 0; i < maxLen; i++) {
    const na = ka.allNumbers[i] ?? Number.POSITIVE_INFINITY;
    const nb = kb.allNumbers[i] ?? Number.POSITIVE_INFINITY;
    if (na !== nb) return na - nb;
  }

  return ka.asciiText.localeCompare(kb.asciiText, 'bn');
}

export function sortVehiclesAscending<T extends { regNo?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => compareVehicleRegNo(a?.regNo, b?.regNo));
}

// Strict Bengali Alphabet Order: Vowels (অ..ঔ) followed by Consonants (ক..হ, ড়, ঢ়, য়, ৎ)
const BENGALI_CHAR_RANK = new Map<string, number>();
const BENGALI_ORDER_LIST = [
  // স্বরবর্ণ (Vowels)
  'অ', 'আ', 'ই', 'ঈ', 'উ', 'ঊ', 'ঋ', 'ঌ', 'এ', 'ঐ', 'ও', 'ঔ',
  // ব্যঞ্জনবর্ণ (Consonants)
  'ক', 'খ', 'গ', 'ঘ', 'ঙ',
  'চ', 'ছ', 'জ', 'ঝ', 'ঞ',
  'ট', 'ঠ', 'ড', 'ঢ', 'ণ',
  'ত', 'থ', 'দ', 'ধ', 'ন',
  'প', 'ফ', 'ব', 'ভ', 'ম',
  'য', 'র', 'ল',
  'শ', 'ষ', 'স', 'হ',
  'ড়', 'ঢ়', 'য়', 'ৎ',
  // অনুস্বার, বিসর্গ, চন্দ্রবিন্দু ও কার-চিহ্ন
  'ং', 'ঃ', 'ঁ',
  'া', 'ি', 'ী', 'ু', 'ূ', 'ৃ', 'ে', 'ৈ', 'ো', 'ৌ', '্', 'ৗ',
];

BENGALI_ORDER_LIST.forEach((ch, idx) => {
  BENGALI_CHAR_RANK.set(ch, idx);
});

const bnCollator =
  typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator('bn', { sensitivity: 'variant', numeric: true })
    : null;

function isBengaliChar(ch: string): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 0x0980 && code <= 0x09ff;
}

export function compareBengaliAlphabetical(aRaw?: string | null, bRaw?: string | null): number {
  const a = String(aRaw || '').normalize('NFC').trim();
  const b = String(bRaw || '').normalize('NFC').trim();
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  // Put Bengali names before non-Bengali names, sorted strictly by Bengali vowels -> consonants
  const aFirst = a[0];
  const bFirst = b[0];
  const aIsBn = isBengaliChar(aFirst);
  const bIsBn = isBengaliChar(bFirst);
  if (aIsBn !== bIsBn) return aIsBn ? -1 : 1;

  if (aIsBn && bIsBn) {
    const aRank = BENGALI_CHAR_RANK.get(aFirst);
    const bRank = BENGALI_CHAR_RANK.get(bFirst);
    if (aRank !== undefined && bRank !== undefined && aRank !== bRank) {
      return aRank - bRank;
    }

    const minLen = Math.min(a.length, b.length);
    for (let i = 0; i < minLen; i++) {
      const ca = a[i];
      const cb = b[i];
      if (ca === cb) continue;
      const ra = BENGALI_CHAR_RANK.get(ca);
      const rb = BENGALI_CHAR_RANK.get(cb);
      if (ra !== undefined && rb !== undefined && ra !== rb) {
        return ra - rb;
      }
      break;
    }
  }

  if (bnCollator) {
    const cmp = bnCollator.compare(a, b);
    if (cmp !== 0) return cmp;
  }
  return a.localeCompare(b);
}

export function sortSupervisorsBengali<T extends { name?: string } | string>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const nameA = typeof a === 'string' ? a : a?.name || '';
    const nameB = typeof b === 'string' ? b : b?.name || '';
    return compareBengaliAlphabetical(nameA, nameB);
  });
}
