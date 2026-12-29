import { expect, test } from 'vitest';
import { tradeRoutes } from './trade';

test('only roads and lanes that carry goods are drawn as trade', () => {
  const routes = tradeRoutes({
    points: Float32Array.from([0, 0, 0.5, 1, 0, 0.5, 5, 5, 0.2, 6, 5, 0.2, 7, 5, 0.2]),
    lengths: Uint32Array.from([2, 3]),
    freight: Float32Array.from([1, 300]),
    lanes: Float32Array.from([0, 0, 9, 9, 0.9, 2, 1, 2, 3, 4, 0.5, 80]),
    harbours: new Float32Array(0),
    names: new Map(),
    realms: [],
    annals: [],
    speech: { places: new Float32Array(), languages: [] },
  });
  expect([...routes.lengths]).toEqual([3, 2]);
  // The worth of the goods takes the place of how worn the road is.
  expect([...routes.points]).toEqual([5, 5, 300, 6, 5, 300, 7, 5, 300, 1, 2, 80, 3, 4, 80]);
});
