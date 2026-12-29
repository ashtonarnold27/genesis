import { type Change, DEFAULT_SETTINGS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { fromMomentLink, pack, toMomentLink, toStep, unpack } from './moment-link';

const settings = { ...DEFAULT_SETTINGS, seed: 'ember-coast', islands: 0.6 };
/** The engine only knows numbers of this kind. */
const f = Math.fround;

const dab = (tick: number, x: number, y: number): Change => ({
  ...{ tick, kind: 'raise', x: f(x), y: f(y) },
  ...{ radius: 14, strength: f(0.3) },
});

const history: Change[] = [
  { tick: 0, kind: 'climate', warmth: -6, rainfall: f(0.8) },
  dab(300, 10.7, 20.1),
  dab(300, 11.3, 20.4),
  dab(300, 12.1, 21),
  { tick: 90_123, kind: 'meteor', x: f(512.4), y: 30, radius: 24, strength: 1 },
  { tick: 90_123, kind: 'climate', warmth: 0, rainfall: 1 },
  dab(90_300, 5, 5),
];

describe('links to a moment', () => {
  it('carries a history to the last digit', () => {
    expect(unpack(pack(history))).toEqual(history);
    expect(unpack(pack([]))).toEqual([]);
  });

  it('needs nine letters or fewer for each dab of a stroke', () => {
    const stroke = Array.from({ length: 100 }, (_, i) => ({
      ...dab(500, toStep('x', i * 1.7), toStep('y', 40 + i / 3)),
      strength: toStep('strength', 0.3 + (i % 7) / 40),
    }));
    expect(unpack(pack(stroke))).toEqual(stroke);
    expect(pack(stroke).length).toBeLessThan(900);
  });

  it('leads back to the same day, with the same view', () => {
    const destination = { tick: 91_000, changes: history, hash: '00ff00ff00ff00ff' };
    const look = { x: 300, y: 200, scale: 3.25, layer: 'realms' as const };
    const link = toMomentLink(settings, destination, look);
    expect(fromMomentLink(`#${link}`)).toEqual({ settings, destination, look, damaged: false });
  });

  it('still opens a world without a day', () => {
    const { destination, damaged } = fromMomentLink('#seed=x') ?? {};
    expect([destination, damaged]).toEqual([null, false]);
    expect(fromMomentLink('#day=5')).toBeNull();
  });

  it('refuses a history that would not fit', () => {
    const changes = Array.from({ length: 2000 }, (_, i) => dab(i, i, i));
    expect(toMomentLink(settings, { tick: 2000, changes, hash: '' }, null)).toBeNull();
  });

  it('opens only the world if the rest is damaged', () => {
    const packed = pack(history);
    const broken = [
      'day=-3',
      'day=99999999999',
      'day=soon',
      `day=500&done=${packed}`,
      `day=91000&done=${packed.slice(0, -3)}`,
      'day=91000&done=%%%',
      'day=91000&done=Pw',
    ];
    for (const rest of broken) {
      const link = fromMomentLink(`#seed=x&${rest}`);
      expect(link, rest).toMatchObject({ destination: null, damaged: true });
    }
  });

  it('never hangs or fails on nonsense', () => {
    let state = 7;
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    for (let i = 0; i < 3000; i++) {
      let text = '';
      for (let length = i % 60; length > 0; length--) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        text += letters[state >>> 26];
      }
      const link = fromMomentLink(`#seed=x&day=90000&done=${text}`);
      const ticks = link?.destination?.changes.map(({ tick }) => tick) ?? [];
      expect(ticks).toEqual(ticks.toSorted((a, b) => a - b));
    }
  });
});
