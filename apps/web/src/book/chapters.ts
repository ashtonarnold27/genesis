import type { Annal } from '@genesis/protocol';
import { dateFromTick } from '@genesis/protocol';
import { deathsIn, type Year } from '../state/analytics';

/** A stretch of history. Years count from 0, and `to` is not part of it. */
export interface Chapter {
  from: number;
  to: number;
  years: Year[];
  annals: Annal[];
}

/** Years that sudden things, such as deaths, are averaged over. */
const SMOOTH = 5;
/** No chapter is shorter than this many years, or than this share of an even one. */
const SHORTEST = 6;
const SHARE = 0.45;
const MOST = 7;

/**
 * What tells one time from another, and how much it counts. Sizes are taken as
 * logarithms, so doubling always looks the same. What jumps about from year to
 * year counts for less, or every bad winter would begin a chapter.
 */
const SIGNS: readonly { of: (year: Year) => number; weight: number }[] = [
  { of: ({ alive }) => Math.log1p(alive), weight: 1 },
  { of: ({ settlements }) => Math.log1p(settlements), weight: 1 },
  { of: ({ realms }) => Math.log1p(realms), weight: 1 },
  { of: ({ ideas }) => ideas, weight: 1 },
  { of: (year) => deathsIn(year) / Math.max(1, year.alive), weight: 0.6 },
  { of: ({ war, alive }) => war / Math.max(1, alive), weight: 0.4 },
  { of: ({ voyages, alive }) => voyages / Math.max(1, alive), weight: 0.4 },
];

/** Cuts history where it changes course. */
export function chaptersOf(years: Year[], annals: Annal[]): Chapter[] {
  const count = Math.min(
    MOST,
    Math.max(1, Math.round(1 + years.length / 45)),
    Math.max(1, Math.floor(years.length / SHORTEST)),
  );
  const cuts = [
    0,
    ...cutsOf(
      SIGNS.map(({ of, weight }) => evenOut(years.map(of), weight)),
      count,
    ),
    years.length,
  ];
  return cuts.slice(1).map((to, i) => {
    const from = cuts[i] ?? 0;
    return {
      from,
      to,
      years: years.slice(from, to),
      annals: annals.filter(({ day }) => {
        const year = dateFromTick(Math.max(0, day)).year - 1;
        return year >= from && (year < to || to === years.length);
      }),
    };
  });
}

/**
 * Finds the best places to cut several series into `count` pieces. The best are
 * those where a straight line through each piece misses the values by the
 * least, summed over all series.
 *
 * Whatever comes before a cut can be split without knowing what follows it. So
 * the best way to reach every year with one piece more is found from the best
 * ways with one piece less, and nothing has to be guessed.
 */
export function cutsOf(series: number[][], count: number): number[] {
  const length = series[0]?.length ?? 0;
  const least = Math.max(
    1,
    Math.floor(Math.max((SHARE * length) / count, Math.min(SHORTEST, length / count))),
  );
  const miss = missOf(series);
  // cost[end] is the least miss of the first `end` years, in the pieces so far.
  let cost = Array.from({ length: length + 1 }, (_, end) =>
    end < least ? Infinity : miss(0, end),
  );
  const starts: number[][] = [];
  for (let piece = 1; piece < count; piece++) {
    const [next, start] = [
      Array<number>(length + 1).fill(Infinity),
      Array<number>(length + 1).fill(0),
    ];
    for (let end = (piece + 1) * least; end <= length; end++) {
      for (let cut = piece * least; cut <= end - least; cut++) {
        const total = (cost[cut] ?? Infinity) + miss(cut, end);
        if (total < (next[end] ?? Infinity)) [next[end], start[end]] = [total, cut];
      }
    }
    cost = next;
    starts.push(start);
  }
  const cuts: number[] = [];
  let end = length;
  for (const start of starts.toReversed()) {
    end = start[end] ?? 0;
    cuts.unshift(end);
  }
  return cuts;
}

/** How far a straight line misses the values from one year up to another. Running sums make each answer immediate. */
function missOf(series: number[][]): (from: number, to: number) => number {
  const sums = series.map((values) => {
    const [y, xy, yy] = [[0], [0], [0]];
    values.forEach((value, x) => {
      y.push((y[x] ?? 0) + value);
      xy.push((xy[x] ?? 0) + x * value);
      yy.push((yy[x] ?? 0) + value * value);
    });
    return (from: number, to: number) => {
      const between = (sum: number[]) => (sum[to] ?? 0) - (sum[from] ?? 0);
      return [between(y), between(xy), between(yy)] as const;
    };
  });
  return (from, to) => {
    const n = to - from;
    const middle = (from + to - 1) / 2;
    const spread = (n * (n * n - 1)) / 12;
    let total = 0;
    for (const between of sums) {
      const [y, xy, yy] = between(from, to);
      const slope = xy - middle * y;
      total += yy - (y * y) / n - (spread > 0 ? (slope * slope) / spread : 0);
    }
    // Rounding can leave a hair less than nothing.
    return Math.max(0, total);
  };
}

/** Averages over a few years, and brings every series to the same size, so that none drowns the others. */
function evenOut(values: number[], weight: number): number[] {
  const smooth = values.map((_, i) => {
    const near = values.slice(Math.max(0, i - SMOOTH + 1), i + 1);
    return near.reduce((sum, value) => sum + value, 0) / near.length;
  });
  const mean = smooth.reduce((sum, value) => sum + value, 0) / Math.max(1, smooth.length);
  const spread = Math.sqrt(
    smooth.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, smooth.length),
  );
  return smooth.map((value) => (spread > 1e-9 ? (weight * (value - mean)) / spread : 0));
}
