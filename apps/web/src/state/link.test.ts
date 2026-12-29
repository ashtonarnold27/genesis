import { DEFAULT_SETTINGS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { fromLink, RANGES, randomWorld, SHAPES, toLink } from './link';

describe('links to worlds', () => {
  it('leads back to the same world', () => {
    const settings = { ...DEFAULT_SETTINGS, seed: 'a & b', islands: 0.6, warmth: -3 };
    expect(toLink({ ...DEFAULT_SETTINGS, seed: 'plain' })).toBe('seed=plain');
    expect(fromLink(`#${toLink(settings)}`)).toEqual(settings);
  });

  it('does not trust what a link says', () => {
    expect(fromLink('#islands=1')).toBeNull();
    const settings = fromLink('#seed=x&islands=7&land=no&plates=6.6&width=9');
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, seed: 'x', islands: 1, plates: 7 });
  });

  it('makes up worlds of every shape, which a link can carry', () => {
    const shapes = [0, 0.4, 0.99].map((luck) => randomWorld(() => luck));
    expect(shapes.map(({ islands }) => islands)).toEqual([0, 0.6, 1]);
    for (const shape of Object.values(SHAPES)) {
      expect(shape.land).toBeGreaterThanOrEqual(RANGES.land.min);
    }
    for (const world of shapes) expect(fromLink(`#${toLink(world)}`)).toEqual(world);
  });
});
