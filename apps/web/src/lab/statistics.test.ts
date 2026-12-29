import { describe, expect, it } from 'vitest';
import { compare, correct, median, type Pair, quantile, rankSums } from './statistics';

/** Random enough for tests, and the same every time. */
function lottery(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('comparing worlds in pairs', () => {
  it('agrees with a textbook', () => {
    // Hollander & Wolfe (1973), table 3.1, which is also the example that comes
    // with `wilcox.test` in R.
    const before = [1.83, 0.5, 1.62, 2.48, 1.68, 1.88, 1.55, 3.06, 1.3];
    const after = [0.878, 0.647, 0.598, 2.05, 1.06, 1.29, 1.06, 3.14, 1.29];
    const found = compare(after.map((value, i): Pair => [value, before[i] ?? 0]));
    expect(found?.p).toBeCloseTo(0.03906, 5);
    expect(found?.shift).toBeCloseTo(0.46, 3);
    expect(found?.low).toBeCloseTo(0.01, 3);
    expect(found?.high).toBeCloseTo(0.786, 3);
  });

  it('counts every way that luck can fall', () => {
    expect(rankSums(3)).toEqual([1, 1, 1, 2, 1, 1, 1].map((ways) => ways / 8));
    for (const pairs of [6, 24, 50]) {
      expect(rankSums(pairs).reduce((sum, chance) => sum + chance, 0)).toBeCloseTo(1, 12);
    }
  });

  it('is not fooled by one odd world', () => {
    const pairs = Array.from({ length: 12 }, (_, i): Pair => [10, i % 2 ? 11 : 9]);
    const calm = compare(pairs);
    const odd = compare([...pairs.slice(1), [10, 1e6]]);
    expect(calm?.p).toBeGreaterThan(0.5);
    expect(odd?.p).toBeGreaterThan(0.2);
    expect(odd?.shift).toBeLessThan(2);
  });

  it('says nothing about a few worlds, and finds nothing where all are equal', () => {
    expect(compare([[1, 9]])).toBeNull();
    const same = compare(Array.from({ length: 12 }, (): Pair => [3, 3]));
    expect(same).toMatchObject({ p: 1, shift: 0, low: 0, high: 0 });
  });

  it('cries wolf no more often than it says, and mostly holds the truth', () => {
    const draw = lottery(11);
    const trials = 600;
    let [wolves, missed] = [0, 0];
    for (let trial = 0; trial < trials; trial++) {
      // Skewed, like numbers of people are.
      const size = () => 100 * Math.exp(2 * draw());
      const none = compare(Array.from({ length: 12 }, (): Pair => [size(), size()]));
      if ((none?.p ?? 1) < 0.05) wolves += 1;
      const some = compare(
        Array.from({ length: 12 }, (): Pair => [0, 40 + 30 * (draw() - draw())]),
      );
      if ((some?.low ?? 0) > 40 || (some?.high ?? 0) < 40) missed += 1;
    }
    expect(wolves / trials).toBeLessThan(0.07);
    expect(missed / trials).toBeLessThan(0.07);
  });
});

describe('asking many things at once', () => {
  it('asks more of each', () => {
    expect(correct([0.01, 0.04, 0.03])).toEqual([0.03, 0.06, 0.06]);
    expect(correct([0.6, 0.9])).toEqual([1, 1]);
  });
});

describe('quantiles', () => {
  it('lie between the values around them', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1])).toBe(2.5);
    expect(quantile([0, 10, 20], 0.25)).toBe(5);
  });
});
