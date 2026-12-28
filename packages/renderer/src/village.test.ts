import { SITE_FIELDS } from '@genesis/protocol';
import { expect, test } from 'vitest';
import { touches } from './labels';
import { HOME_STRIDE, layOutHomes } from './village';

const site = (region: number, homes: number) => {
  const fields = new Float32Array(SITE_FIELDS);
  fields.set([region, 40, 40, homes * 4, homes]);
  return fields;
};
const dry = () => false;

test('homes stay where they are when a village grows', () => {
  const small = layOutHomes(site(7, 5), dry);
  const large = layOutHomes(site(7, 12), dry);
  expect(small.length).toBe(5 * HOME_STRIDE);
  expect(large.length).toBe(12 * HOME_STRIDE);
  expect([...large.slice(0, small.length)]).toEqual([...small]);
});

test('homes are not built in the water', () => {
  const homes = layOutHomes(site(3, 9), (x) => x < 40);
  expect(homes.length).toBe(9 * HOME_STRIDE);
  for (let i = 0; i < homes.length; i += HOME_STRIDE) {
    expect(homes[i]).toBeGreaterThanOrEqual(40);
  }
  // A place with no dry ground at all must not search for ever.
  expect(layOutHomes(site(3, 2), () => true).length).toBe(2 * HOME_STRIDE);
});

test('names keep a little space between them', () => {
  const box = (left: number, top: number) => ({ left, top, right: left + 50, bottom: top + 14 });
  expect(touches(box(0, 0), box(55, 0))).toBe(true);
  expect(touches(box(0, 0), box(70, 0))).toBe(false);
  expect(touches(box(0, 0), box(0, 30))).toBe(false);
});
