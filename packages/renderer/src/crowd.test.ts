import { describe, expect, it } from 'vitest';
import { Crowd } from './crowd';

const people = (...rows: [id: number, x: number, y: number][]) =>
  Float32Array.from(rows.flatMap(([id, x, y]) => [id, x, y, 0]));

describe('Crowd', () => {
  it('walks people from where they were, as others come and go', () => {
    const crowd = new Crowd();
    crowd.update(people([8, 10, 10], [16, 50, 50], [24, 70, 70]), 1);
    const start = crowd.find(24, 1);
    // 16 has died and 32 has been born.
    crowd.update(people([8, 10, 10], [24, 74, 70], [32, 5, 5]), 1);
    expect(crowd.count).toBe(3);
    expect(crowd.find(16, 0)).toBeNull();
    expect(crowd.find(24, 0)).toEqual(start);
    expect(crowd.find(24, 0.5)?.x).toBeCloseTo((start?.x ?? 0) + 2, 4);
    expect(crowd.find(32, 0)).toEqual(crowd.find(32, 1));
  });

  it('continues from the middle of an unfinished move', () => {
    const crowd = new Crowd();
    crowd.update(people([8, 0, 0]), 1);
    crowd.update(people([8, 10, 0]), 1);
    const halfway = crowd.find(8, 0.5);
    crowd.update(people([8, 10, 10]), 0.5);
    expect(crowd.find(8, 0)?.x).toBeCloseTo(halfway?.x ?? 0, 4);
  });

  it('finds whoever is nearest, within reach', () => {
    const crowd = new Crowd();
    crowd.update(people([8, 10, 10], [16, 14, 10]), 1);
    expect(crowd.nearest({ x: 13.5, y: 10 }, 2, 1)).toBe(16);
    expect(crowd.nearest({ x: 30, y: 30 }, 2, 1)).toBeNull();
  });
});
