import { DEEDS, SITE_FIELDS, YEAR_FIELDS, yearEnd } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { workersFor } from './laboratory';
import type { Question } from './questions';
import { runTrial, type Subject } from './trial';

/** Remembers everything that was done to it, and how long it lived. */
class ToyWorld implements Subject {
  static days = 0;
  static freed = 0;
  day = 0;
  deeds: string[] = [];

  tick = () => this.day;
  people = () => Float32Array.of(8, 1, 2, 0, 0);
  sites = () => {
    const sites = new Float32Array(2 * SITE_FIELDS);
    sites.set([3, 30, 40, 12]);
    sites.set([4, 50, 60, 90], SITE_FIELDS);
    return sites;
  };
  advance(days: number) {
    this.day += days;
    ToyWorld.days += days;
  }
  setClimate(warmth: number, rainfall: number) {
    this.deeds.push(`${this.day}: climate ${warmth} ${rainfall}`);
  }
  act(kind: number, x: number, y: number) {
    this.deeds.push(`${this.day}: ${DEEDS[kind]} at ${x}, ${y}`);
  }
  snapshot = () => new TextEncoder().encode(JSON.stringify([this.day, this.deeds]));
  restore(bytes: Uint8Array) {
    [this.day, this.deeds] = JSON.parse(new TextDecoder().decode(bytes));
  }
  history = () => new Uint32Array(YEAR_FIELDS.length).fill(this.day);
  free() {
    ToyWorld.freed += 1;
  }
}

const question = (from: number, arms: Question['arms']): Question => ({
  id: 'test',
  ask: '',
  about: '',
  arms,
  from,
});
const told = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));

describe('a trial', () => {
  it('shares the years before the two part ways', () => {
    ToyWorld.days = 0;
    const seeds: string[] = [];
    const done: number[] = [];
    const [a, b] = runTrial(
      ({ seed }) => {
        seeds.push(seed);
        return new ToyWorld();
      },
      question(30, [
        { name: 'Spared' },
        { name: 'Plague', act: { deed: 'plague', radius: 40, strength: 1 } },
      ]),
      'trial-1',
      60,
      (share) => done.push(share),
    );
    expect(seeds).toEqual(['trial-1']);
    expect(ToyWorld.days).toBe(yearEnd(59) + yearEnd(59) - yearEnd(29));
    expect(told(a.snapshot)).toEqual([yearEnd(59), []]);
    // It strikes where most people live.
    expect(told(b.snapshot)).toEqual([yearEnd(59), [`${yearEnd(29)}: plague at 50, 60`]]);
    expect(done).toEqual(done.toSorted((p, q) => p - q));
    expect(done.at(-1)).toBeCloseTo(1, 1);
  });

  it('builds two lands where the land is what differs', () => {
    ToyWorld.freed = 0;
    const lands: number[] = [];
    const [a, b] = runTrial(
      ({ islands }) => {
        lands.push(islands);
        return new ToyWorld();
      },
      question(0, [{ name: 'Continents' }, { name: 'Islands', settings: { islands: 1 } }]),
      'trial-1',
      12,
    );
    expect(lands).toEqual([0, 1]);
    expect(ToyWorld.freed).toBe(2);
    expect([a.settings.islands, b.settings.islands]).toEqual([0, 1]);
    expect(told(b.snapshot)[0]).toBe(yearEnd(11));
  });
});

describe('the number of workers', () => {
  it('leaves room for the page, and for small devices', () => {
    expect(workersFor(1, 8)).toBe(1);
    expect(workersFor(4, undefined)).toBe(3);
    expect(workersFor(32, 8)).toBe(6);
    expect(workersFor(8, 4)).toBe(2);
  });
});
