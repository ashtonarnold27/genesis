import { SITE_FIELDS } from '@genesis/protocol';
import { expect, test } from 'vitest';
import { drawTerritory, realmColour } from './realms';

const town = (x: number, y: number, people: number, realm: number) => {
  const fields = new Array(SITE_FIELDS).fill(0);
  [fields[1], fields[2], fields[3], fields[9]] = [x, y, people, realm];
  return fields;
};
const draw = (...towns: number[][]) => {
  const out = new Uint8Array(40 * 20 * 4);
  drawTerritory(Float32Array.from(towns.flat()), 40, 20, out);
  const alpha = (x: number) => out[(10 * 40 + x) * 4 + 3] ?? 0;
  return { out, alpha };
};

test('a border runs between two realms, and none within one', () => {
  const split = draw(town(28, 21, 25, 1), town(52, 21, 25, 2));
  const whole = draw(town(28, 21, 25, 1), town(52, 21, 25, 1));
  expect(split.alpha(14)).toBeGreaterThan(200);
  expect(split.alpha(20)).toBeLessThan(60);
  expect(whole.alpha(20)).toBeGreaterThan(100);
});

test('land that nobody lives near belongs to nobody', () => {
  const { out, alpha } = draw(town(10, 21, 9, 3), town(70, 21, 0, 4));
  expect(alpha(35)).toBe(0);
  expect([...out.slice((10 * 40 + 5) * 4, (10 * 40 + 5) * 4 + 3)]).toEqual(
    realmColour(3).map(Math.floor),
  );
});
