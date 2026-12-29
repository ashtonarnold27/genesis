import { SITE_FIELDS } from '@genesis/protocol';
import { expect, test } from 'vitest';
import { touches, within } from './labels';
import { HOME_STRIDE, layOutHomes, layOutTowns, TOWN_STRIDE } from './village';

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

test('common buildings get a place of their own', () => {
  const town = site(7, 30);
  town[10] = 0b01011; // granary, market hall and temple
  const homes = layOutHomes(town, dry);
  expect(homes.length).toBe(33 * HOME_STRIDE);
  const at = (i: number) => [homes[i * HOME_STRIDE] ?? 0, homes[i * HOME_STRIDE + 1] ?? 0] as const;
  const kinds = Array.from({ length: 33 }, (_, i) => homes[i * HOME_STRIDE + 4]);
  expect(kinds.slice(30)).toEqual([2, 3, 5]);
  for (let i = 0; i < 30; i++) {
    const [x, y] = at(i);
    for (let k = 30; k < 33; k++) {
      expect(Math.hypot(at(k)[0] - x, at(k)[1] - y)).toBeGreaterThan(0.25);
    }
  }
});

test('towns stand on trodden ground, and some have walls', () => {
  expect(layOutTowns(site(7, 2)).length).toBe(0);
  const walled = site(7, 40);
  walled[10] = 0b10000;
  expect(layOutTowns(walled).length).toBe(TOWN_STRIDE);
  expect(layOutTowns(walled)[3]).toBe(1);
  expect(layOutTowns(site(7, 40))[3]).toBe(0);
});

test('names keep a little space between them', () => {
  const box = (left: number, top: number) => ({ left, top, right: left + 50, bottom: top + 14 });
  expect(touches(box(0, 0), box(55, 0))).toBe(true);
  expect(touches(box(0, 0), box(70, 0))).toBe(false);
  expect(touches(box(0, 0), box(0, 30))).toBe(false);
});

test('keeps a wide name inside the edges of the world', () => {
  expect(within(40, 50, 0, 200)).toBe(40);
  expect(within(180, 50, 0, 200)).toBe(150);
  expect(within(-20, 50, 0, 200)).toBe(0);
  // There is no room for this one either way.
  expect(within(-20, 250, 0, 200)).toBe(-20);
});
