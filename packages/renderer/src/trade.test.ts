import { expect, test } from 'vitest';
import { tradeRoutes } from './trade';

test('only roads that carry goods are drawn as trade', () => {
  const routes = tradeRoutes({
    points: Float32Array.from([0, 0, 0.5, 1, 0, 0.5, 5, 5, 0.2, 6, 5, 0.2, 7, 5, 0.2]),
    lengths: Uint32Array.from([2, 3]),
    freight: Float32Array.from([1, 300]),
    names: new Map(),
    realms: [],
    annals: [],
  });
  expect([...routes.lengths]).toEqual([3]);
  // The worth of the goods takes the place of how worn the road is.
  expect([...routes.points]).toEqual([5, 5, 300, 6, 5, 300, 7, 5, 300]);
});
