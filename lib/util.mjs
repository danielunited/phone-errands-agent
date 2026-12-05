// Pure helpers: no environment, no I/O, so they are easy to unit-test.

/** Time zone for the calling window and recording file names. */
export const TIMEZONE = 'Asia/Jerusalem';
/** Country code added to local numbers written with a leading 0 (e.g. 050-1234567). */
export const COUNTRY_CODE = '972';

/** "+972 50-123-4567" or a local "050-1234567" → E.164. Returns '' for empty input. */
export function normalizePhone(raw, countryCode = COUNTRY_CODE) {
  const s = String(raw ?? '').replace(/[\s().-]/g, '');
  if (!s) return '';
  return s.startsWith('+') ? s : s.replace(/^0/, `+${countryCode}`);
}

export const isE164 = (s) => /^\+[1-9]\d{7,14}$/.test(s ?? '');

/**
 * Israeli business hours: Sun–Thu 09:00–20:00, Fri 09:00–15:00, never on Saturday
 * (Shabbat, conservatively the whole day).
 */
export function inCallingWindow(now = new Date(), timeZone = TIMEZONE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const hour = Number(parts.hour);
  if (parts.weekday === 'Sat') return false;
  if (parts.weekday === 'Fri' && hour >= 15) return false;
  return hour >= 9 && hour < 20;
}

/** Split argv into positional args and `--flag` / `--key=value` options. */
export function parseArgs(argv) {
  const flags = {};
  const args = [];
  for (const a of argv) {
    if (!a.startsWith('--')) { args.push(a); continue; }
    const i = a.indexOf('=');
    if (i < 0) flags[a.slice(2)] = true;
    else flags[a.slice(2, i)] = a.slice(i + 1);
  }
  return { flags, args };
}

/** An integer option within [min, max], or `fallback` when absent. Throws on anything else. */
export function intOption(name, value, fallback, { min, max }) {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (value === true || !Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name} must be a whole number between ${min} and ${max} (got ${JSON.stringify(value)})`);
  }
  return n;
}

/** Milliseconds → "mm:ss". */
export function fmtClock(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** YYYY-MM-DD in TIMEZONE. */
export function localDate(ms = Date.now(), timeZone = TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
}

/** Short date + time in TIMEZONE, for logs and transcripts. */
export function localTime(ms = Date.now(), timeZone = TIMEZONE) {
  return new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'short', timeStyle: 'medium' }).format(ms);
}
