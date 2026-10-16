/**
 * Small deterministic helpers. No I/O, no clock, no randomness.
 */

const formatterCache = new Map<string, Intl.DateTimeFormat | null>();

function getFormatter(timeZone: string): Intl.DateTimeFormat | null {
  if (formatterCache.has(timeZone)) return formatterCache.get(timeZone) ?? null;
  let formatter: Intl.DateTimeFormat | null = null;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      calendar: 'gregory',
      numberingSystem: 'latn',
    });
  } catch {
    formatter = null;
  }
  // The key is caller-supplied, so the cache is capped: a long-lived process fed many distinct bogus
  // zone strings would otherwise grow this map without bound.
  if (formatterCache.size >= 64) formatterCache.clear();
  formatterCache.set(timeZone, formatter);
  return formatter;
}

export interface ResolvedTimeZone {
  timeZone: string;
  valid: boolean;
}

/** Never throws. An unknown/empty timezone degrades to UTC and reports `valid: false`. */
export function resolveTimeZone(timeZone: unknown): ResolvedTimeZone {
  if (typeof timeZone === 'string' && timeZone.trim().length > 0) {
    const candidate = timeZone.trim();
    if (getFormatter(candidate) !== null) return { timeZone: candidate, valid: true };
  }
  return { timeZone: 'UTC', valid: false };
}

export interface LocalParts {
  hour: number;
  /** `YYYY-MM-DD` in the target timezone. */
  dateKey: string;
}

export function toLocalParts(ms: number, timeZone: string): LocalParts | null {
  // `formatToParts` throws a RangeError on an Invalid Date, so guard the range Date itself accepts.
  if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return null;
  const formatter = getFormatter(timeZone);
  if (formatter === null) return null;
  const parts = formatter.formatToParts(new Date(ms));
  let year = '';
  let month = '';
  let day = '';
  let hour = '';
  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = part.value;
        break;
      case 'month':
        month = part.value;
        break;
      case 'day':
        day = part.value;
        break;
      case 'hour':
        hour = part.value;
        break;
      default:
        break;
    }
  }
  const parsedHour = Number(hour);
  if (!Number.isFinite(parsedHour) || year === '' || month === '' || day === '') return null;
  return {
    // Some engines emit hour 24 for midnight even with hourCycle h23. Normalise rather than trust.
    hour: ((parsedHour % 24) + 24) % 24,
    dateKey: `${year}-${month}-${day}`,
  };
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

/** Rounds to `dp` decimals. Applied to every float in the output so results are stable. */
export function round(value: number, dp = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** dp;
  return Math.round(value * factor) / factor;
}

/** Share of `denominator`, rounded. A non-positive denominator yields 0 rather than Infinity/NaN. */
export function ratio(numerator: number, denominator: number): number {
  if (!Number.isFinite(denominator) || denominator <= 0) return 0;
  return round(numerator / denominator);
}

/** Median of an unsorted list. Sorts a copy. Even lengths average the two middle values. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    const value = sorted[mid];
    return value === undefined ? null : round(value);
  }
  const low = sorted[mid - 1];
  const high = sorted[mid];
  if (low === undefined || high === undefined) return null;
  return round((low + high) / 2);
}

/** Widest number of timestamps falling inside any window of `windowMs`. Input must be sorted ascending. */
export function maxCountInWindow(sortedMs: readonly number[], windowMs: number): number {
  let best = 0;
  let start = 0;
  for (let end = 0; end < sortedMs.length; end += 1) {
    const endValue = sortedMs[end];
    if (endValue === undefined) continue;
    while (start < end) {
      const startValue = sortedMs[start];
      if (startValue === undefined || endValue - startValue > windowMs) start += 1;
      else break;
    }
    best = Math.max(best, end - start + 1);
  }
  return best;
}

/** Thousands separators without `toLocaleString`, which is locale-dependent and not reproducible. */
export function fmtInt(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Rounded whole-number percentage of `whole`. A non-positive `whole` yields 0. */
export function percent(part: number, whole: number): number {
  if (!Number.isFinite(whole) || whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}
