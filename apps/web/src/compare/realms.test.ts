import { describe, expect, it } from 'vitest';
import { apart } from './realms';

const realm = (id: number, name: string, founded: number, people = 100) => ({
  id,
  name,
  founded,
  people,
});

describe('apart', () => {
  it('knows a realm from before the split again, even under a changed name', () => {
    const { both, only } = apart(
      [realm(1, 'Mazodford', 50), realm(2, 'Watsywood', 60, 300)],
      [realm(1, 'Mazadford', 50), realm(2, 'Watsywood', 60)],
      100,
    );
    expect(both.map(({ name }) => name)).toEqual(['Watsywood', 'Mazodford / Mazadford']);
    expect(only).toEqual([[], []]);
  });

  it('does not take two realms for one because they have the same number', () => {
    const { both, only } = apart([realm(3, 'Kalor', 120)], [realm(3, 'Zomod', 130)], 100);
    expect(both).toEqual([]);
    expect(only.map((list) => list.map(({ name }) => name))).toEqual([['Kalor'], ['Zomod']]);
  });

  it('lists a realm that fell in one timeline under the other', () => {
    const { only } = apart([realm(1, 'Nedinden', 50)], [], 100);
    expect(only[0]).toHaveLength(1);
  });
});
