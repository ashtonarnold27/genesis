import type { Year } from '../state/analytics.ts';

/** One number that sums up a history. */
export interface Outcome {
  title: string;
  unit: string;
  of: (years: readonly Year[]) => number;
  /** What to call it when there is more of it, and when there is less. */
  words: readonly [more: string, fewer: string];
  /** Differences are told as a share of the first side. */
  relative?: true;
}

/** Years at the end that an unsteady number is averaged over. */
const RECENT = 10;

const last = (years: readonly Year[]) => years.at(-1);
const total = (years: readonly Year[], of: (year: Year) => number) =>
  years.reduce((sum, year) => sum + of(year), 0);
/** Out of a thousand people, how many it takes in an ordinary year. */
const toll = (cause: 'war' | 'hunger') => (years: readonly Year[]) =>
  (1000 * total(years, (year) => year[cause])) /
  Math.max(
    1,
    total(years, (year) => year.alive),
  );

export const OUTCOMES: readonly Outcome[] = [
  {
    title: 'People',
    words: ['more people', 'fewer people'],
    unit: 'alive at the end',
    of: (years) => last(years)?.alive ?? 0,
    relative: true,
  },
  {
    title: 'Settlements',
    words: ['more settlements', 'fewer settlements'],
    unit: 'at the end',
    of: (years) => last(years)?.settlements ?? 0,
  },
  {
    title: 'First village',
    words: ['later villages', 'earlier villages'],
    unit: 'year',
    // A world without one is counted as if the next year had brought it.
    of: (years) => {
      const first = years.findIndex((year) => year.settlements > 0);
      return (first < 0 ? years.length : first) + 1;
    },
  },
  {
    title: 'Ideas',
    words: ['more ideas', 'fewer ideas'],
    unit: 'known at the end',
    of: (years) => last(years)?.ideas ?? 0,
  },
  {
    title: 'Realms',
    words: ['more realms', 'fewer realms'],
    unit: 'at the end',
    of: (years) => last(years)?.realms ?? 0,
  },
  {
    title: 'Trade',
    words: ['more trade', 'less trade'],
    unit: 'days of food a year, each',
    of: (years) => {
      const recent = years.slice(-RECENT);
      return (
        total(recent, (year) => year.traded) /
        Math.max(
          1,
          total(recent, (y) => y.alive),
        )
      );
    },
  },
  {
    title: 'Killed in war',
    words: ['more killed in war', 'fewer killed in war'],
    unit: 'of 1,000 people a year',
    of: toll('war'),
  },
  {
    title: 'Starved',
    words: ['more hunger', 'less hunger'],
    unit: 'of 1,000 people a year',
    of: toll('hunger'),
  },
];
