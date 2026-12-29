import { EMBLEMS } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import { bannerOf, bannerUrl, drawBanner } from './banner';

const realm = (id: number, form: number, band: number, most: number) => ({
  id,
  form,
  origin: { band, people: 'Vash', marks: EMBLEMS.map((_, i) => (i === most ? 0.9 : 0.4)) },
});

describe('banners', () => {
  it('show what the birthplace has more of than most', () => {
    EMBLEMS.forEach((emblem, i) => {
      expect(bannerOf(realm(1, 0, 0, i)).emblem).toBe(emblem);
    });
  });

  it('keep everything but the cloth when a council becomes a kingdom', () => {
    const [before, after] = [bannerOf(realm(4, 0, 2, 3)), bannerOf(realm(4, 2, 2, 3))];
    expect({ ...after, form: before.form }).toEqual(before);
    expect(drawBanner(after)).not.toBe(drawBanner(before));
  });

  it('are divided alike where realms share a people', () => {
    const divisions = [0, 1, 2, 3, 4].map((band) => bannerOf(realm(1, 0, band, 0)).division);
    expect(new Set(divisions).size).toBe(5);
    expect(bannerOf(realm(1, 0, 3, 0)).division).toBe(bannerOf(realm(9, 2, 3, 5)).division);
  });

  it('differ for every form, people and emblem', () => {
    const all = [0, 1, 2].flatMap((form) =>
      [0, 1, 2, 3, 4].flatMap((band) => EMBLEMS.map((_, i) => bannerUrl(realm(1, form, band, i)))),
    );
    expect(new Set(all).size).toBe(150);
    for (const url of all) expect(decodeURIComponent(url)).not.toContain('undefined');
  });
});
