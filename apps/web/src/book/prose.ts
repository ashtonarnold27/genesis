import { type Annal, dateFromTick, IDEAS, NEWS } from '@genesis/protocol';
import { causesOf, deathsIn, type Year } from '../state/analytics';
import { annalText, causeText } from '../ui/words';
import type { Chapter } from './chapters';

type News = (typeof NEWS)[number];

const count = (annals: Annal[], ...kinds: News[]) =>
  annals.filter(({ news }) => kinds.includes(NEWS[news] ?? '')).length;

const SMALL = 'no one two three four five six seven eight nine ten eleven twelve'.split(' ');
/** A count as a book would print it: small ones in words. */
export const number = (value: number) => SMALL[value] ?? value.toLocaleString('en');
export const plural = (value: number, one: string, many: string) =>
  `${number(value)} ${value === 1 ? one : many}`;
/** Sentences may begin with a number. */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Everybody who died, as a share of all who lived through at least part of it. */
const toll = ({ years }: Chapter) =>
  years.reduce((sum, year) => sum + deathsIn(year) / Math.max(1, year.alive + deathsIn(year)), 0) /
  Math.max(1, years.length);

interface Theme {
  title: string;
  fits: (chapter: Chapter, earlier: Chapter[]) => boolean;
}

const starts = (field: 'settlements' | 'realms' | 'war') => (now: Chapter, earlier: Chapter[]) =>
  now.years.some((year) => year[field] > 0) &&
  !earlier.some(({ years }) => years.some((year) => year[field] > 0));
const growth = ({ years }: Chapter) =>
  (years.at(-1)?.alive ?? 0) / Math.max(1, years[0]?.alive ?? 0);
const shareOf = ({ years }: Chapter, cause: 'plague' | 'disaster' | 'hunger' | 'war') => {
  const all = years.reduce((sum, year) => sum + deathsIn(year), 0);
  return years.reduce((sum, year) => sum + year[cause], 0) / Math.max(1, all);
};

/** What a time may be called after, the most telling first. Each is used once. */
const THEMES: readonly Theme[] = [
  { title: 'The great sickness', fits: (now) => shareOf(now, 'plague') > 0.15 },
  { title: 'The years of ruin', fits: (now) => shareOf(now, 'disaster') > 0.15 },
  { title: 'The dying years', fits: (now) => growth(now) < 0.75 },
  { title: 'The first camps', fits: (now) => now.from === 0 && !starts('settlements')(now, []) },
  { title: 'Villages take root', fits: starts('settlements') },
  { title: 'The first crown', fits: ({ annals }) => count(annals, 'crowned') > 0 },
  { title: 'The first realms', fits: starts('realms') },
  { title: 'The first war', fits: starts('war') },
  { title: 'Across the water', fits: ({ annals }) => count(annals, 'landfall') > 0 },
  { title: 'Years of war', fits: ({ annals }) => count(annals, 'war', 'captured') >= 6 },
  { title: 'The builders', fits: ({ annals }) => count(annals, 'raised') >= 2 },
  { title: 'New ideas', fits: ({ annals }) => count(annals, 'idea') >= 3 },
  { title: 'The land fills up', fits: (now) => growth(now) > 1.6 },
  {
    title: 'Old borders, new rulers',
    fits: ({ annals }) => count(annals, 'fell', 'broke away') >= 3,
  },
  { title: 'Hungry years', fits: (now) => shareOf(now, 'hunger') > 0.25 },
  {
    title: 'Fewer tongues',
    fits: ({ years }) => (years[0]?.languages ?? 0) - (years.at(-1)?.languages ?? 0) >= 2,
  },
  { title: 'Lean years', fits: (now) => growth(now) < 0.98 },
  { title: 'Steady growth', fits: (now) => growth(now) > 1.12 },
  { title: 'Quiet years', fits: () => true },
];

/** A name for every chapter, after what sets it apart. */
export function titlesOf(chapters: Chapter[]): string[] {
  const used = new Set<string>();
  return chapters.map((chapter, i) => {
    const theme = THEMES.find(
      ({ title, fits }) => !used.has(title) && fits(chapter, chapters.slice(0, i)),
    );
    const title = theme?.title ?? 'Later years';
    used.add(title);
    return title;
  });
}

/** What happened to the people of a chapter, in sentences that each follow from the record. */
export function story(chapter: Chapter, before: Chapter | undefined): string[] {
  const { years, annals, from } = chapter;
  const [first, last] = [before?.years.at(-1) ?? years[0], years.at(-1)];
  if (!first || !last) return [];
  return [
    `${peopleText(first, last, from === 0)} ${placesText(first, last)}`.trim(),
    `${deathText(chapter)} ${worstText(chapter)}`.trim(),
    powerText(chapter, first, last),
    mindText(annals, first, last),
  ].filter((text) => text !== '');
}

function peopleText(first: Year, last: Year, beginning: boolean): string {
  const [then, now] = [first.alive, last.alive];
  if (now === 0) return `Of ${number(then)} people, nobody was left at the end of this time.`;
  const ratio = now / Math.max(1, then);
  const times =
    ratio >= 2.75
      ? `, ${number(Math.round(ratio))} times as many`
      : ratio >= 1.85
        ? ', about twice as many'
        : '';
  if (beginning) {
    return `At the end of the first year, ${number(then)} people were alive. When this time ended, there were ${number(now)}${times}.`;
  }
  if (Math.abs(ratio - 1) < 0.08) {
    return `The number of people hardly changed, and stood at ${number(now)} in the end.`;
  }
  const verb = ratio > 1 ? 'grew' : 'fell';
  return `The number of people ${verb} from ${number(then)} to ${number(now)}${times}.`;
}

function placesText({ settlements: then }: Year, { settlements: now }: Year): string {
  if (now === 0) return then > 0 ? 'The last village was given up.' : 'Nobody had settled yet.';
  if (then === 0) {
    return `They built ${plural(now, 'village', 'villages')} where there had been none.`;
  }
  const before = plural(then, 'settlement', 'settlements');
  if (now > then) return sentence(`${before} became ${number(now)}.`);
  return now < then ? `Of ${before}, ${number(now)} remained.` : '';
}

function deathText({ years }: Chapter): string {
  const causes = causesOf(years);
  const all = causes.reduce((sum, one) => sum + one.count, 0);
  const [most, next] = causes;
  if (!most || all < 10) return '';
  const share = ({ count }: { count: number }) => `${Math.round((100 * count) / all)}%`;
  const second =
    next && next.count > 0.12 * all ? `, and ${share(next)} of ${causeText(next.cause)}` : '';
  return `Of ${number(all)} who died, ${share(most)} died of ${causeText(most.cause)}${second}.`;
}

function worstText(chapter: Chapter): string {
  const shares = chapter.years.map(
    (year) => deathsIn(year) / Math.max(1, year.alive + deathsIn(year)),
  );
  const worst = Math.max(...shares);
  if (worst < 0.06 || worst < 1.8 * toll(chapter)) return '';
  const year = chapter.from + shares.indexOf(worst) + 1;
  return `Year ${year} was the worst: one in ${number(Math.round(1 / worst))} did not live to see its end.`;
}

function powerText({ annals, years }: Chapter, first: Year, last: Year): string {
  const wars = count(annals, 'war');
  const taken = count(annals, 'captured');
  const lives = years.reduce((sum, { war }) => sum + war, 0);
  const parts: string[] = [];
  const [then, now] = [first.realms, last.realms];
  if (then === 0 && now > 0) {
    parts.push(`By the end, ${plural(now, 'realm', 'realms')} had formed.`);
  } else if (then > 0 && now === 0) {
    parts.push('No realm outlasted this time.');
  } else if (now !== then) {
    const were = then === 1 ? 'was one realm' : `were ${number(then)} realms`;
    parts.push(`There ${were} before, and ${now === 1 ? 'one' : number(now)} after.`);
  }
  // The annals of a very long history leave out small things, so this does not
  // claim that there was nothing else.
  const told = [
    ...(wars > 0 ? [plural(wars, 'war', 'wars')] : []),
    ...(taken > 0 ? [plural(taken, 'town that changed hands', 'towns that changed hands')] : []),
  ];
  if (told.length > 0) parts.push(`The chronicle tells of ${listed(told)}.`);
  if (lives > 0) parts.push(`${sentence(plural(lives, 'person', 'people'))} died fighting.`);
  return parts.join(' ');
}

function mindText(annals: Annal[], first: Year, last: Year): string {
  const ideas = annals.flatMap(({ news, idea }) =>
    NEWS[news] === 'idea' && idea !== null ? [(IDEAS[idea] ?? '').toLowerCase()] : [],
  );
  const known = ideas.length > 0 ? `This was when people first had ${listed(ideas)}.` : '';
  const [then, now] = [first.languages, last.languages];
  const speech =
    now < then
      ? `Of ${number(then)} languages, ${number(now)} ${now === 1 ? 'was' : 'were'} still spoken.`
      : now > then && then > 0
        ? `Where there had been ${plural(then, 'language', 'languages')}, there were now ${number(now)}.`
        : '';
  return `${known} ${speech}`.trim();
}

export function listed(names: string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** How much a line of the annals matters. Later ones of a kind matter less. */
const WEIGHTS: Partial<Record<News, number>> = {
  idea: 5,
  crowned: 7,
  landfall: 6,
  raised: 4,
  founded: 4,
  fell: 3.5,
  'broke away': 3,
  captured: 3,
  war: 2.5,
  joined: 2,
  pact: 1,
  repelled: 1,
};

/** The events most worth telling, in the order they happened. */
export function highlights(annals: Annal[], most: number): { year: number; text: string }[] {
  const seen = new Map<number, number>();
  return annals
    .map((annal, order) => {
      const again = seen.get(annal.news) ?? 0;
      seen.set(annal.news, again + 1);
      return { annal, order, weight: (WEIGHTS[NEWS[annal.news] ?? ''] ?? 0) / (1 + 0.6 * again) };
    })
    .sort((a, b) => b.weight - a.weight || a.order - b.order)
    .slice(0, most)
    .sort((a, b) => a.order - b.order)
    .map(({ annal }) => ({
      year: dateFromTick(Math.max(0, annal.day)).year,
      text: annalText(annal),
    }));
}
