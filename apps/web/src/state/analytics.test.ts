import { YEAR_FIELDS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import {
  causesOf,
  landmarks,
  MEASURES,
  readYears,
  roundUp,
  toCompare,
  toCsv,
  valuesOf,
  type Year,
} from './analytics';

const year = (some: Partial<Year>): Year => ({
  ...(Object.fromEntries(YEAR_FIELDS.map((field) => [field, 0])) as Year),
  alive: 100,
  ...some,
});

const line = (id: number, parent: number | null) => ({
  ...{ id, parent, fork: 0, end: 0, name: null },
  ...{ changes: [], alive: [], years: [] },
});

describe('analytics', () => {
  it('reads years by the names of their fields', () => {
    const numbers = YEAR_FIELDS.flatMap((_, i) => i).concat(YEAR_FIELDS.map((_, i) => i * 2));
    const [first, second, ...more] = readYears(numbers);
    expect(first?.births).toBe(1);
    expect(second?.births).toBe(2);
    expect(more).toEqual([]);
  });

  it('averages what jumps about, and nothing else', () => {
    const years = [10, 0, 20, 0, 0, 0].map((births) => year({ births, settlements: births }));
    const of = (title: string) => {
      const measure = MEASURES.find((one) => one.title === title);
      return measure ? valuesOf(measure, years) : [];
    };
    expect(of('Births')).toEqual([10, 5, 10, 7.5, 6, 4]);
    expect(of('Settlements')).toEqual([10, 0, 20, 0, 0, 0]);
  });

  it('ends scales on round numbers', () => {
    expect([0, 3, 7, 101, 2810, 90_000].map(roundUp)).toEqual([1, 3, 8, 150, 3000, 100_000]);
  });

  it('finds when things began and how people died', () => {
    const years = [
      year({ illness: 2 }),
      year({ farmers: 1, illness: 3 }),
      year({ farmers: 5, realms: 1, war: 20 }),
    ];
    expect(landmarks(years).map(({ year }) => year)).toEqual([1, 2, 2, 2]);
    expect(landmarks(years).at(-1)?.text).toBe('The hardest year, when 17% died');
    expect(causesOf(years)).toEqual([
      { cause: 'war', count: 20 },
      { cause: 'illness', count: 5 },
    ]);
  });

  it('starts a comparison with the timeline that this one left', () => {
    const lines = [line(0, null), line(1, 0), line(2, 0), line(3, 1)];
    expect(toCompare(lines, 3)).toEqual([3, 1, 0]);
    expect(toCompare(lines.slice(0, 1), 0)).toEqual([0]);
  });

  it('writes a file for spreadsheets', () => {
    const [head, first] = toCsv([year({ births: 7 })]).split('\n');
    expect(head?.startsWith('year,alive,births')).toBe(true);
    expect(first?.startsWith('1,100,7,')).toBe(true);
  });
});
