import type { Branch, Change, Frame } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { axisYears, branchName, curveOf, dayFor, playhead, rivalOf, sharedUntil } from './timeline';

const branch = (id: number, parent: number | null, fork: number, more?: Partial<Branch>) => ({
  id,
  parent,
  fork,
  end: 5000,
  name: null,
  changes: [],
  alive: [],
  years: [],
  ...more,
});

describe('sharedUntil', () => {
  const branches = [branch(0, null, 0), branch(1, 0, 900), branch(2, 1, 1500), branch(3, 0, 400)];

  it('finds the day on which two branches part', () => {
    expect(sharedUntil(branches, 1, 1)).toBe(Number.POSITIVE_INFINITY);
    expect(sharedUntil(branches, 0, 1)).toBe(900);
    expect(sharedUntil(branches, 2, 1)).toBe(1500);
    expect(sharedUntil(branches, 2, 0)).toBe(900);
    expect(sharedUntil(branches, 2, 3)).toBe(400);
  });
});

describe('branchName', () => {
  const root = branch(0, null, 0, {
    changes: [{ tick: 100, kind: 'climate', warmth: 1, rainfall: 1 }],
  });
  const nameAfter = (warmth: number, rainfall: number) => {
    const changes = [...root.changes, { tick: 900, kind: 'climate' as const, warmth, rainfall }];
    const child = branch(1, 0, 900, { changes });
    return branchName(child, [root, child]);
  };

  it('says how a branch differs from the one it left', () => {
    expect(nameAfter(4, 1)).toBe('3° warmer');
    expect(nameAfter(-1.5, 0.6)).toBe('2.5° colder, 40% less rain');
    expect(nameAfter(1, 0)).toBe('no rain');
    expect(nameAfter(1, 1)).toBe('Timeline 2');
    expect(branchName(root, [root])).toBe('Original');
  });

  it('names a branch after what was done there', () => {
    const at = { x: 1, y: 1, radius: 9, strength: 1 };
    const nameWith = (...changes: Change[]) => {
      const child = branch(1, 0, 900, { changes: [...root.changes, ...changes] });
      return branchName(child, [root, child]);
    };
    expect(nameWith({ tick: 900, kind: 'meteor', ...at })).toBe('meteor');
    expect(
      nameWith(
        { tick: 900, kind: 'climate', warmth: 0, rainfall: 1 },
        { tick: 900, kind: 'raise', ...at },
        { tick: 901, kind: 'raise', ...at },
        { tick: 5000, kind: 'fire', ...at },
      ),
    ).toBe('1° colder, new hills');
  });

  it('prefers a given name', () => {
    expect(branchName({ ...root, name: 'Home' }, [root])).toBe('Home');
  });
});

describe('curveOf', () => {
  it('starts on the curve of the parent', () => {
    const line = branch(1, 0, 480, { alive: [100, 200, 300] });
    expect(curveOf(line)).toEqual([
      [480, 150],
      [660, 200],
      [1020, 300],
    ]);
  });

  it('copes with a branch that has not seen a new year', () => {
    expect(curveOf(branch(0, null, 0))).toEqual([]);
    expect(curveOf(branch(1, 0, 700, { alive: [100, 200] }))).toEqual([[700, 200]]);
  });
});

describe('playhead', () => {
  it('trusts the person over an answer that is still on its way', () => {
    const frame = { branch: 1, tick: 500, heading: 700 } as Frame;
    const bound = { branch: 0, tick: 900 };
    const scrub = { branch: 0, tick: 30 };
    expect(playhead({ scrub, bound, frame })).toEqual(scrub);
    expect(playhead({ scrub: null, bound, frame })).toEqual(bound);
    expect(playhead({ scrub: null, bound: null, frame })).toEqual({ branch: 1, tick: 700 });
  });
});

describe('axisYears', () => {
  it('uses round years that fit', () => {
    const years = (span: number, most: number) => axisYears(span * 360, most).map((m) => m.year);
    expect(years(6, 10)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(years(100, 6)).toEqual([20, 40, 60, 80, 100]);
    expect(axisYears(3600, 2)[0]).toEqual({ year: 5, tick: 1380 });
  });
});

describe('comparing two timelines', () => {
  const original = branch(0, null, 0, { end: 1000 });
  const colder = branch(1, 0, 400, { end: 900 });
  const wetter = branch(2, 0, 700, { end: 1200 });
  const branches = [original, colder, wetter];
  const watching = (line: Branch, tick: number) => ({
    branches,
    frame: { branch: line.id, tick } as Frame,
  });

  it('keeps the day being watched if both have lived it', () => {
    expect(dayFor(watching(colder, 650), colder, original)).toBe(650);
  });

  it('takes the last common day if one is not there yet', () => {
    expect(dayFor(watching(wetter, 1100), wetter, colder)).toBe(900);
  });

  it('does not take a day from before they parted', () => {
    expect(dayFor(watching(colder, 300), colder, original)).toBe(900);
    expect(dayFor(watching(wetter, 400), wetter, colder)).toBe(900);
  });

  it('starts with the timeline it came from, or its latest offshoot', () => {
    expect(rivalOf(branches, colder)).toBe(original);
    expect(rivalOf(branches, original)).toBe(wetter);
    expect(rivalOf([original], original)).toBeUndefined();
  });
});
