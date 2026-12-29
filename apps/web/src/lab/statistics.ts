/**
 * Whether two histories of the same worlds differ by more than luck.
 *
 * Numbers of people or of realms are skewed, and one odd world can drag an
 * average anywhere. So all of this goes by ranks: the Wilcoxon signed-rank test
 * for "is there a difference", and the Hodges-Lehmann estimate for "how large".
 * The two are one idea seen from both ends, and so they never contradict each
 * other. The chances are exact. Nothing is drawn at random, so the same worlds
 * always give the same answer.
 */

export type Pair = readonly [a: number, b: number];

export interface Comparison {
  /** Medians of each side. */
  a: number;
  b: number;
  /** The typical difference within a pair, `b - a`. */
  shift: number;
  /** The range that holds the true shift with 95% confidence. */
  low: number;
  high: number;
  /** How often luck alone would give a difference as large as this. */
  p: number;
}

/** Fewer pairs than this can never rule out luck at the 5% level. */
export const FEWEST_PAIRS = 6;
/** Beyond this, counting the ways would no longer be exact. */
export const MOST_PAIRS = 50;

export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}

/** The value below which this share of them lies. */
export function quantile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  const at = share * (sorted.length - 1);
  const [below = Number.NaN, above = below] = [sorted[Math.floor(at)], sorted[Math.ceil(at)]];
  return below + (above - below) * (at - Math.floor(at));
}

/**
 * The chance of each rank sum, from 0 up, if every pair is as likely to differ
 * one way as the other. There are `2 ** pairs` ways to deal out the signs, and
 * this counts how many give each sum.
 */
export function rankSums(pairs: number): number[] {
  const ways = new Array<number>((pairs * (pairs + 1)) / 2 + 1).fill(0);
  ways[0] = 1;
  for (let rank = 1; rank <= pairs; rank++) {
    for (let sum = ways.length - 1; sum >= rank; sum--) {
      ways[sum] = (ways[sum] ?? 0) + (ways[sum - rank] ?? 0);
    }
  }
  return ways.map((count) => count / 2 ** pairs);
}

export function compare(pairs: readonly Pair[]): Comparison | null {
  if (pairs.length < FEWEST_PAIRS || pairs.length > MOST_PAIRS) return null;
  const shifts = pairs.map(([a, b]) => b - a);
  // The middle of every two shifts, and each shift by itself.
  const middles = shifts
    .flatMap((shift, i) => shifts.slice(i).map((other) => (shift + other) / 2))
    .sort((a, b) => a - b);

  // How many of them are above zero is the rank sum of the pairs that rose.
  const zeros = middles.filter((middle) => middle === 0).length;
  const above = middles.filter((middle) => middle > 0).length + zeros / 2;
  const extreme = Math.ceil(Math.min(above, middles.length - above));

  let [sofar, p, cut] = [0, 1, 0];
  for (const [sum, chance] of rankSums(pairs.length).entries()) {
    sofar += chance;
    if (sum === extreme) p = Math.min(1, 2 * sofar);
    if (sofar <= 0.025) cut = sum + 1;
  }
  return {
    a: median(pairs.map(([a]) => a)),
    b: median(pairs.map(([, b]) => b)),
    shift: median(middles),
    low: middles[cut - 1] ?? Number.NEGATIVE_INFINITY,
    high: middles[middles.length - cut] ?? Number.POSITIVE_INFINITY,
    p,
  };
}

/**
 * Makes up for asking many questions at once (Holm's method). Out of twenty
 * measures that nothing happened to, one would look remarkable by luck.
 */
export function correct(chances: readonly number[]): number[] {
  const order = chances.map((_, i) => i).sort((i, j) => (chances[i] ?? 1) - (chances[j] ?? 1));
  const corrected = new Array<number>(chances.length).fill(1);
  let least = 0;
  for (const [rank, i] of order.entries()) {
    least = Math.max(least, Math.min(1, (chances.length - rank) * (chances[i] ?? 1)));
    corrected[i] = least;
  }
  return corrected;
}
