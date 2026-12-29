import { type Annal, NEWS, YEAR_FIELDS, yearEnd } from '@genesis/protocol';
import { describe, expect, it } from 'vitest';
import type { Year } from '../state/analytics';
import { chaptersOf, cutsOf } from './chapters';
import { type Material, toPages } from './pages';
import { highlights, listed, story, titlesOf } from './prose';

const year = (some: Partial<Year>): Year => ({
  ...(Object.fromEntries(YEAR_FIELDS.map((field) => [field, 0])) as Year),
  alive: 100,
  ...some,
});

const annal = (inYear: number, news: (typeof NEWS)[number], more: Partial<Annal> = {}): Annal => ({
  ...{
    day: yearEnd(inYear - 1) - 10,
    news: NEWS.indexOf(news),
    who: 'Emberford',
    whom: 'Mistmere',
  },
  ...{ idea: null, spot: [0, 0], place: null },
  ...more,
});

describe('chapters', () => {
  it('cuts where a line breaks', () => {
    const flatThenSteep = Array.from({ length: 60 }, (_, i) => (i < 25 ? 0 : i - 10));
    const steps = Array.from({ length: 60 }, (_, i) => (i < 25 ? 0 : i < 44 ? 10 : 3));
    expect(cutsOf([flatThenSteep], 2)).toEqual([25]);
    expect(cutsOf([steps], 3)).toEqual([25, 44]);
  });

  it('finds the best cuts of all', () => {
    // Every pair of cuts is tried, which only works for a history this short.
    let seed = 7;
    const next = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const missed = (values: number[]) => {
      const middle = (values.length - 1) / 2;
      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const spread = values.reduce((sum, _, x) => sum + (x - middle) ** 2, 0);
      const slope = values.reduce((sum, y, x) => sum + (x - middle) * y, 0) / (spread || 1);
      return values.reduce((sum, y, x) => sum + (y - mean - slope * (x - middle)) ** 2, 0);
    };
    for (let round = 0; round < 20; round++) {
      const values = Array.from({ length: 30 }, next);
      const total = (a: number, b: number) =>
        missed(values.slice(0, a)) + missed(values.slice(a, b)) + missed(values.slice(b));
      let best = Infinity;
      for (let a = 6; a <= 18; a++)
        for (let b = a + 6; b <= 24; b++) best = Math.min(best, total(a, b));
      const [a = 0, b = 0] = cutsOf([values], 3);
      expect(total(a, b)).toBeCloseTo(best, 9);
    }
  });

  it('puts every year and every event into exactly one chapter', () => {
    for (const length of [1, 5, 13, 100, 400]) {
      const years = Array.from({ length }, (_, i) => year({ alive: 100 + i * i }));
      const annals = years.map((_, i) => annal(i + 1, 'pact'));
      const chapters = chaptersOf(years, annals);
      expect(chapters.flatMap((chapter) => chapter.years)).toEqual(years);
      expect(chapters.flatMap((chapter) => chapter.annals)).toEqual(annals);
      expect(chapters.length).toBeLessThanOrEqual(7);
    }
  });
});

describe('prose', () => {
  const chapter = (from: number, years: Year[], annals: Annal[] = []) => ({
    ...{ from, to: from + years.length },
    ...{ years, annals },
  });

  it('says what the numbers say', () => {
    const early = chapter(0, [year({ alive: 120 }), year({ alive: 130 })]);
    const late = chapter(
      2,
      [
        year({ alive: 200, settlements: 1 }),
        year({ alive: 260, settlements: 3, realms: 1, illness: 30, hunger: 10 }),
      ],
      [annal(4, 'idea', { idea: 10 }), annal(4, 'war')],
    );
    expect(story(early, undefined)).toEqual([
      'At the end of the first year, 120 people were alive. When this time ended, there were 130. Nobody had settled yet.',
    ]);
    const text = story(late, early).join(' ');
    expect(text).toContain('grew from 130 to 260, about twice as many');
    expect(text).toContain('They built three villages where there had been none.');
    expect(text).toContain('Of 40 who died, 75% died of illness, and 25% of hunger.');
    expect(text).toContain('By the end, one realm had formed. The chronicle tells of one war.');
    expect(text).toContain('This was when people first had boats.');
  });

  it('does not call anything first twice', () => {
    const rise = [year({}), year({ realms: 2, settlements: 4 })];
    const fall = [year({ settlements: 4 }), year({ settlements: 4 })];
    const titles = titlesOf([
      chapter(0, rise),
      chapter(2, fall),
      chapter(4, rise),
      chapter(6, fall),
    ]);
    expect(titles[0]).toBe('Villages take root');
    expect(titles).not.toContain('The first realms');
    expect(new Set(titles.slice(0, 3)).size).toBe(3);
  });

  it('tells the most important events in order', () => {
    const told = highlights(
      [annal(2, 'pact'), annal(3, 'pact'), annal(5, 'crowned'), annal(9, 'idea', { idea: 10 })],
      2,
    );
    expect(told).toEqual([
      { year: 5, text: 'Emberford became a kingdom.' },
      { year: 9, text: 'Boats were thought of for the first time.' },
    ]);
  });

  it('lists things as people do', () => {
    expect([[], ['a'], ['a', 'b'], ['a', 'b', 'c']].map(listed)).toEqual([
      '',
      'a',
      'a and b',
      'a, b and c',
    ]);
  });
});

describe('pages', () => {
  it('lets no name become part of the page', () => {
    const seed = '<img src=x onerror=alert(1)>"\'&';
    const years = [year({}), year({})];
    const material: Material = {
      ...{ seed, link: 'https://example.com/#seed="><script>', deeds: 0, now: 3, alive: 100 },
      ...{
        years,
        chapters: chaptersOf(years, [annal(1, 'war', { who: '<script>' })]),
        views: [null],
      },
      ...{ realmsView: null, languagesView: null, realms: [], languages: [], witness: null },
    };
    const page = toPages(material);
    expect(page).not.toContain('<script');
    expect(page).not.toContain('<img');
    expect(page).toContain('&#60;script&#62; went to war with Mistmere.');
  });
});
