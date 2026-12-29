import { type Branch, YEAR_FIELDS, type YearField } from '@genesis/protocol';

export type Year = Record<YearField, number>;

const WIDTH = YEAR_FIELDS.length;
/** Years that a noisy measure is averaged over. */
const SMOOTH = 5;

export const CAUSES = [
  'hunger',
  'thirst',
  'cold',
  'injury',
  'illness',
  'age',
  'plague',
  'disaster',
  'war',
  'sea',
] as const satisfies readonly YearField[];

export function readYears(numbers: ArrayLike<number>): Year[] {
  return Array.from(
    { length: Math.floor(numbers.length / WIDTH) },
    (_, i) =>
      Object.fromEntries(
        YEAR_FIELDS.map((field, k) => [field, numbers[i * WIDTH + k] ?? 0]),
      ) as Year,
  );
}

export const deathsIn = (year: Year) => CAUSES.reduce((sum, cause) => sum + year[cause], 0);

export interface Measure {
  title: string;
  /** What one step of the scale is. */
  unit: string;
  of: (year: Year) => number;
  /** Goes up and down from year to year, so the line is an average. */
  noisy?: true;
}

export const MEASURES: readonly Measure[] = [
  { title: 'People', unit: 'alive', of: (year) => year.alive },
  { title: 'Births', unit: 'a year, over five years', of: (year) => year.births, noisy: true },
  { title: 'Deaths', unit: 'a year, over five years', of: deathsIn, noisy: true },
  { title: 'Settlements', unit: 'places', of: (year) => year.settlements },
  {
    title: 'Can farm',
    unit: '% of everyone',
    of: (year) => (year.alive > 0 ? (100 * year.farmers) / year.alive : 0),
  },
  { title: 'Known for a craft', unit: 'people', of: (year) => year.crafters },
  {
    title: 'Trade',
    unit: 'days of food a year',
    of: (year) => year.traded,
    noisy: true,
  },
  { title: 'Voyages', unit: 'a year, over five years', of: (year) => year.voyages, noisy: true },
  { title: 'Realms', unit: 'standing', of: (year) => year.realms },
  { title: 'Ideas', unit: 'known', of: (year) => year.ideas },
];

/** One value for each year. */
export function valuesOf({ of, noisy }: Measure, years: Year[]): number[] {
  const raw = years.map(of);
  if (!noisy) return raw;
  return raw.map((_, i) => {
    const recent = raw.slice(Math.max(0, i - SMOOTH + 1), i + 1);
    return recent.reduce((sum, value) => sum + value, 0) / recent.length;
  });
}

/** A round number at or a little above this one, for the top of a scale. */
export function roundUp(value: number): number {
  if (value <= 5) return Math.max(1, Math.ceil(value));
  const size = 10 ** Math.floor(Math.log10(value));
  const step = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((n) => n * size >= value) ?? 10;
  return step * size;
}

export interface Landmark {
  text: string;
  /** Counted from 0. */
  year: number;
}

/** The years in which something began or stood out. */
export function landmarks(years: Year[]): Landmark[] {
  const found: Landmark[] = [];
  const first = (text: string, field: YearField) => {
    const year = years.findIndex((one) => one[field] > 0);
    if (year >= 0) found.push({ text, year });
  };
  first('The first farmers', 'farmers');
  first('The first village', 'settlements');
  first('The first trade', 'traded');
  first('The first idea', 'ideas');
  first('The first realm', 'realms');
  first('The first war dead', 'war');
  first('The first voyage', 'voyages');
  first('The first lost at sea', 'sea');
  const shares = years.map((year) => deathsIn(year) / Math.max(1, year.alive + deathsIn(year)));
  const worst = Math.max(...shares);
  if (worst > 0) {
    const text = `The hardest year, when ${Math.round(100 * worst)}% died`;
    found.push({ text, year: shares.indexOf(worst) });
  }
  return found.sort((a, b) => a.year - b.year);
}

/** What people died of, most common first, without causes that took nobody. */
export function causesOf(years: Year[]): { cause: (typeof CAUSES)[number]; count: number }[] {
  return CAUSES.map((cause) => ({
    cause,
    count: years.reduce((sum, year) => sum + year[cause], 0),
  }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
}

/** The timelines to begin with: the watched one, and what it is best held against. */
export function toCompare(branches: Branch[], watched: number): number[] {
  const parent = branches.find(({ id }) => id === watched)?.parent;
  const others = branches.filter(({ id }) => id !== watched && id !== parent).map(({ id }) => id);
  return [watched, ...(parent == null ? [] : [parent]), ...others].slice(0, MOST_COMPARED);
}

/** More lines than this could no longer be told apart by everyone. */
export const MOST_COMPARED = 3;

/** All years as text that a spreadsheet can open. */
export function toCsv(years: Year[]): string {
  const rows = years.map((year, i) => [i + 1, ...YEAR_FIELDS.map((field) => year[field])]);
  return `${[['year', ...YEAR_FIELDS], ...rows].map((row) => row.join(',')).join('\n')}\n`;
}
