import { expect, test } from 'vitest';
import { cognates, familyTree, linesOf, orderOf } from './languages';

/** Two pairs of sisters, and one that nobody is related to. */
const alike = [
  [1, 0.1, 0.8, 0.1, 0.1],
  [0.1, 1, 0.1, 0.1, 0.6],
  [0.8, 0.1, 1, 0.3, 0.1],
  [0.1, 0.1, 0.3, 1, 0.1],
  [0.1, 0.6, 0.1, 0.1, 1],
].map((row) => ({ alike: row }));

test('the closest languages join first', () => {
  const tree = familyTree(alike);
  expect(tree).toMatchObject({ size: 5 });
  const order = orderOf(tree);
  expect(order.toSorted()).toEqual([0, 1, 2, 3, 4]);
  const next = (a: number, b: number) => Math.abs(order.indexOf(a) - order.indexOf(b));
  expect(next(0, 2)).toBe(1);
  expect(next(1, 4)).toBe(1);
  expect(linesOf(tree, 100, 20)).toHaveLength(4);
  // Sisters that share 80% meet at 80% of the width.
  expect(linesOf(tree, 100, 20).some((line) => line.includes('H80'))).toBe(true);
});

test('one language is its own tree, and none has no tree', () => {
  expect(orderOf(familyTree([{ alike: [1] }]))).toEqual([0]);
  expect(familyTree([])).toBeNull();
  expect(linesOf(null, 10, 10)).toEqual([]);
});

test('words with one root are cognates, however they sound', () => {
  const says = (...roots: number[]) => ({
    words: roots.map((root, i) => ({ root, text: `${i}${root}` })),
  });
  expect(cognates([says(4, 1), says(7, 2), says(4, 3)])).toEqual([
    [0, null, 0],
    [null, null, null],
  ]);
});
