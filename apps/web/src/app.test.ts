import 'fake-indexeddb/auto';
import { DEFAULT_SETTINGS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { Pacer } from './engine/pacer';
import { type Save, SaveStore } from './saves/store';
import { fromLink, randomSeed, toLink } from './state/link';

describe('world links', () => {
  it('round-trips every setting', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      seed: 'høy & lav #1',
      land: 0.55,
      plates: 7,
      warmth: -3.5,
      rainfall: 1.4,
      mountains: 0.6,
    };
    expect(fromLink(`#${toLink(settings)}`)).toEqual(settings);
  });

  it('stays short when nothing was changed', () => {
    expect(toLink({ seed: 'ember-coast', ...DEFAULT_SETTINGS })).toBe('seed=ember-coast');
  });

  it('survives links written by hand', () => {
    expect(fromLink('')).toBeNull();
    expect(fromLink('#land=0.5')).toBeNull();
    const odd = fromLink('#seed=x&land=99&plates=5.6&warmth=abc&width=9999999');
    expect(odd).toEqual({ ...DEFAULT_SETTINGS, seed: 'x', land: 0.65, plates: 6 });
  });

  it('makes readable random seeds', () => {
    expect(randomSeed()).toMatch(/^[a-z]+-[a-z]+$/);
  });
});

describe('Pacer', () => {
  const run = (daysPerSecond: number, ticks: number, costPerDay = 0) => {
    const pacer = new Pacer();
    pacer.daysPerSecond = daysPerSecond;
    let clock = 0;
    let days = 0;
    const engine = {
      advance(count: number) {
        days += count;
        clock += count * costPerDay;
      },
    };
    for (let i = 0; i <= ticks; i++) pacer.run(engine, i * 100, () => clock);
    return days;
  };

  it('keeps the requested pace, including fractions of a day', () => {
    expect(run(6, 100)).toBe(60);
    expect(run(360, 100)).toBe(3600);
  });

  it('does nothing while paused', () => {
    expect(run(0, 100)).toBe(0);
  });

  it('slows down instead of freezing when days are expensive', () => {
    const days = run(360, 10, 20);
    expect(days).toBeGreaterThan(0);
    expect(days).toBeLessThan(80);
  });
});

describe('SaveStore', () => {
  const save = (id: string, savedAt: number): Save => ({
    id,
    savedAt,
    tick: 42,
    settings: { seed: id, ...DEFAULT_SETTINGS },
    snapshot: new Uint8Array([1, 2, 3]),
    camera: { x: 1, y: 2, scale: 3 },
    thumbnail: null,
  });

  it('lists saves newest first and forgets removed ones', async () => {
    const store = new SaveStore('test');
    await store.put(save('old', 1));
    await store.put(save('new', 2));
    expect((await store.list()).map((s) => s.id)).toEqual(['new', 'old']);
    expect((await store.list())[0]?.snapshot).toEqual(new Uint8Array([1, 2, 3]));
    await store.remove('new');
    expect((await store.list()).map((s) => s.id)).toEqual(['old']);
  });
});
