export interface NbaSeason {
  /** Calendar year the season ends in, which is also ESPN's `season` query value (2027 = 2026-27). */
  endYear: number;
  /** Display label such as "2026-27". */
  label: string;
}

// The league year turns over in October. Through the summer offseason the season that just ended
// stays "current", because that is the stat line people still want to look at.
const SEASON_START_MONTH = 10;

/** The NBA season `now` belongs to, judged in US Eastern time like the rest of the schedule. */
export function getNbaSeason(now: Date = new Date()): NbaSeason {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? now.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? now.getUTCMonth() + 1);
  const endYear = month >= SEASON_START_MONTH ? year + 1 : year;
  return { endYear, label: `${endYear - 1}-${String(endYear).slice(-2)}` };
}

/** True for a real calendar date written as YYYYMMDD (the format ESPN's `dates=` expects). */
export function isValidEspnDateParam(value: string): boolean {
  if (!/^\d{8}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  const day = Number(value.slice(6, 8));
  if (year < 1946 || year > 2100) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}
