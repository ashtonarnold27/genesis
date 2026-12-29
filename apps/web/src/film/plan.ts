import { DAYS_PER_YEAR } from '@genesis/protocol';

export interface Plan {
  /** The day that each picture shows. */
  ticks: number[];
  /** Pictures a second. */
  pace: number;
}

/** Longer than this, and nobody watches to the end. */
const SECONDS = 24;
const SMOOTH = 30;
/** The slowest that pictures may follow each other. */
const SLOWEST = 10;
/** Early summer, when the land looks its best. */
const SUMMER = 100;

/**
 * Chooses the days to show between two of them.
 *
 * A short history is shown with its seasons. In a long one they would flicker,
 * so it is seen on the same day of every year, or of every few years.
 */
export function planFilm(first: number, last: number): Plan {
  const span = last - first;
  const month = DAYS_PER_YEAR / 12;
  if (span / month <= SECONDS * SMOOTH) {
    const step = Math.max(1, Math.min(month, span / (SMOOTH * 4)));
    return { ticks: stepped(first, last, step), pace: SMOOTH };
  }
  const years = span / DAYS_PER_YEAR;
  const apart = Math.ceil(years / (SECONDS * SMOOTH));
  const ticks: number[] = [first];
  const summer = Math.ceil((first - SUMMER) / DAYS_PER_YEAR) * DAYS_PER_YEAR + SUMMER;
  for (let day = summer; day < last; day += apart * DAYS_PER_YEAR) {
    if (day > first) ticks.push(day);
  }
  ticks.push(last);
  const pace = Math.max(SLOWEST, Math.min(SMOOTH, Math.round(ticks.length / SECONDS)));
  return { ticks, pace };
}

function stepped(first: number, last: number, step: number): number[] {
  const count = Math.max(1, Math.round((last - first) / step));
  return Array.from({ length: count + 1 }, (_, i) =>
    Math.round(first + ((last - first) * i) / count),
  );
}
