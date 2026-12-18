// Bengali numeral mapping
const BENGALI_DIGITS: { [key: string]: string } = {
  '0': '০',
  '1': '১',
  '2': '২',
  '3': '৩',
  '4': '৪',
  '5': '৫',
  '6': '৬',
  '7': '৭',
  '8': '৮',
  '9': '৯',
};

export function toBengaliDigits(val: number | string | undefined | null): string {
  if (val === undefined || val === null) return '';
  return val.toString().replace(/[0-9]/g, (match) => BENGALI_DIGITS[match] || match);
}

export function formatTaka(amount: number | string | undefined | null): string {
  if (amount === undefined || amount === null) return '৳০';
  const num = typeof amount === 'string' ? parseFloat(amount) || 0 : amount;
  return `৳${toBengaliDigits(num.toLocaleString('en-US'))}`;
}

export function getTodayDhakaDate(): string {
  const now = new Date();
  // Dhaka is UTC+6
  const dhakaTime = new Date(now.getTime() + 6 * 3600 * 1000);
  return dhakaTime.toISOString().split('T')[0];
}

export function getTomorrowDhakaDate(): string {
  const now = new Date();
  // Dhaka is UTC+6 + 1 day
  const tomorrowDhaka = new Date(now.getTime() + (6 + 24) * 3600 * 1000);
  return tomorrowDhaka.toISOString().split('T')[0];
}

/**
 * Formats any YYYY-MM-DD, DD-MM-YYYY, or ISO string as dd-mm-yyyy (Asia/Dhaka for ISO timestamps)
 */
export function formatDateDMY(dateStr?: string, bengaliDigits: boolean = true): string {
  if (!dateStr) return '';
  const trimmed = dateStr.trim();
  const fmt = (val: string) => (bengaliDigits ? toBengaliDigits(val) : val);

  try {
    // Match YYYY-MM-DD (standalone or date prefix before T)
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (ymdMatch) {
      const year = ymdMatch[1];
      const month = ymdMatch[2].padStart(2, '0');
      const day = ymdMatch[3].padStart(2, '0');
      return fmt(`${day}-${month}-${year}`);
    }

    // Already DD-MM-YYYY
    const dmyMatch = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (dmyMatch) {
      const day = dmyMatch[1].padStart(2, '0');
      const month = dmyMatch[2].padStart(2, '0');
      const year = dmyMatch[3];
      return fmt(`${day}-${month}-${year}`);
    }

    // ISO timestamp or Date-parseable string -> format in Asia/Dhaka (UTC+6)
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      const dhaka = new Date(d.getTime() + 6 * 3600 * 1000);
      const day = String(dhaka.getUTCDate()).padStart(2, '0');
      const month = String(dhaka.getUTCMonth() + 1).padStart(2, '0');
      const year = String(dhaka.getUTCFullYear());
      return fmt(`${day}-${month}-${year}`);
    }
  } catch {
    // fall through
  }

  return fmt(trimmed);
}

export function formatBengaliDate(dateStr?: string): string {
  return formatDateDMY(dateStr, true);
}

export function getBengaliDayName(dateStr?: string): string {
  if (!dateStr) return '';
  const days = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
  try {
    const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return '';
    const dt = new Date(Date.UTC(y, m - 1, d));
    return days[dt.getUTCDay()] || '';
  } catch {
    return '';
  }
}

/**
 * Formats any time string ("19:14", "07:14 PM", "7:14 AM") or ISO timestamp into 12-hour format (hh:mm AM/PM)
 */
export function formatTime12Hour(timeOrIso?: string, bengaliDigits: boolean = true): string {
  if (!timeOrIso) return '';
  const trimmed = timeOrIso.trim();
  const fmt = (val: string) => (bengaliDigits ? toBengaliDigits(val) : val);

  try {
    // 1. Explicit 12h string (e.g. "7:14 PM" or "07:14:30 AM")
    const match12 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
    if (match12) {
      let h = parseInt(match12[1], 10);
      if (h < 1 || h > 12) h = ((h % 12) || 12);
      const m = match12[2].padStart(2, '0');
      const s = match12[3] ? `:${match12[3].padStart(2, '0')}` : '';
      const period = match12[4].toUpperCase();
      return fmt(`${String(h).padStart(2, '0')}:${m}${s} ${period}`);
    }

    // 2. 24h time string (e.g. "19:14" or "19:14:15" or "00:30")
    const match24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*BST)?$/i);
    if (match24) {
      let h24 = parseInt(match24[1], 10);
      const m = match24[2].padStart(2, '0');
      const s = match24[3] ? `:${match24[3].padStart(2, '0')}` : '';
      const period = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 || 12;
      return fmt(`${String(h12).padStart(2, '0')}:${m}${s} ${period}`);
    }

    // 3. Full ISO timestamp -> Asia/Dhaka (UTC+6)
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
      const dhaka = new Date(d.getTime() + 6 * 3600 * 1000);
      const h24 = dhaka.getUTCHours();
      const m = String(dhaka.getUTCMinutes()).padStart(2, '0');
      const period = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 || 12;
      return fmt(`${String(h12).padStart(2, '0')}:${m} ${period}`);
    }
  } catch {
    // fall through
  }

  return fmt(trimmed);
}

/**
 * Current Asia/Dhaka live clock in 12-hour format
 */
export function getNowDhakaTime12h(includeSeconds: boolean = true, bengaliDigits: boolean = true): string {
  const now = new Date();
  const dhaka = new Date(now.getTime() + 6 * 3600 * 1000);
  const h24 = dhaka.getUTCHours();
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = String(h24 % 12 || 12).padStart(2, '0');
  const m = String(dhaka.getUTCMinutes()).padStart(2, '0');
  const s = includeSeconds ? `:${String(dhaka.getUTCSeconds()).padStart(2, '0')}` : '';
  const out = `${h12}:${m}${s} ${period}`;
  return bengaliDigits ? toBengaliDigits(out) : out;
}

export function formatBengaliDateTime(isoString?: string): string {
  if (!isoString) return '';
  try {
    const dateFormatted = formatDateDMY(isoString, true);
    const timeFormatted = formatTime12Hour(isoString, true);
    if (dateFormatted && timeFormatted) {
      return `${dateFormatted}, ${timeFormatted}`;
    }
    return dateFormatted || timeFormatted || isoString;
  } catch {
    return isoString;
  }
}

/**
 * Maps a departure time string (12h/24h/ISO, English or Bengali digits) to Bengali day period (প্রহর):
 * 4:30 AM – 6:59 AM   => ভোর
 * 7:00 AM – 9:59 AM   => সকাল
 * 10:00 AM – 11:59 AM => বেলা
 * 12:00 PM – 3:00 PM  => দুপুর
 * 3:01 PM – 4:59 PM   => বিকাল
 * 5:00 PM – 6:59 PM   => সন্ধ্যা
 * 7:00 PM – 4:29 AM   => রাত
 */
export function getBengaliDayPeriod(timeOrIso?: string): string {
  if (!timeOrIso) return '-';
  const ascii = String(timeOrIso)
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .trim();

  let totalMinutes: number | null = null;
  const m12 = ascii.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (m12) {
    let h = parseInt(m12[1], 10);
    const min = parseInt(m12[2], 10);
    const p = m12[3].toUpperCase();
    if (p === 'AM') {
      if (h === 12) h = 0;
    } else if (h !== 12) {
      h += 12;
    }
    totalMinutes = h * 60 + min;
  } else {
    const m24 = ascii.match(/^(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*BST)?$/i);
    if (m24) {
      const h = parseInt(m24[1], 10);
      const min = parseInt(m24[2], 10);
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        totalMinutes = h * 60 + min;
      }
    } else {
      const dt = new Date(ascii);
      if (!isNaN(dt.getTime())) {
        const dhaka = new Date(dt.getTime() + 6 * 3600 * 1000);
        totalMinutes = dhaka.getUTCHours() * 60 + dhaka.getUTCMinutes();
      }
    }
  }

  if (totalMinutes === null) return '-';
  const mins = ((totalMinutes % 1440) + 1440) % 1440;

  if (mins >= 270 && mins < 420) return 'ভোর';       // 04:30 AM - 06:59 AM
  if (mins >= 420 && mins < 600) return 'সকাল';      // 07:00 AM - 09:59 AM
  if (mins >= 600 && mins < 720) return 'বেলা';       // 10:00 AM - 11:59 AM
  if (mins >= 720 && mins <= 900) return 'দুপুর';     // 12:00 PM - 03:00 PM
  if (mins > 900 && mins < 1020) return 'বিকাল';     // 03:01 PM - 04:59 PM
  if (mins >= 1020 && mins < 1140) return 'সন্ধ্যা'; // 05:00 PM - 06:59 PM
  return 'রাত';                                       // 07:00 PM - 04:29 AM
}

