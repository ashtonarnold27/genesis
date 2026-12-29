import {
  ACTIVITIES,
  type Act,
  type Annal,
  CELL_KM,
  CIVICS,
  type Citizen,
  DAYS_PER_YEAR,
  DEATHS,
  dateFromTick,
  type EMBLEMS,
  FORMS,
  GOODS,
  IDEAS,
  MOTIVES,
  NEWS,
  type Option,
  POLICIES,
  REASONS,
  type Realm,
  type Relative,
  type Site,
  type Spot,
  seasonName,
  type Toll,
  type Ware,
} from '@genesis/protocol';
import { bannerOf } from '@genesis/renderer';
import type { Comparison as Timelines } from '../compare/gather';
import { OUTCOMES, type Outcome } from '../lab/outcomes';
import type { Question } from '../lab/questions';
import type { Comparison } from '../lab/statistics';
import type { Claim, Verdict } from '../state/lab';

/** Turns the engine's numbers about a person into plain sentences. */

const kilometres = (from: Spot, to: Spot) =>
  Math.max(1, Math.round((Math.hypot(to[0] - from[0], to[1] - from[1]) * CELL_KM) / 5) * 5);

/** Names an option, such as "Go 40 km to a place Neva told them about". */
export function optionName(option: Option, citizen: Citizen, at: Spot): string {
  // Once they have arrived, the distance no longer means anything.
  const arrived = Math.hypot(option.goal[0] - at[0], option.goal[1] - at[1]) < 5;
  const far = arrived ? '' : ` ${kilometres(at, option.goal)} km`;
  switch (ACTIVITIES[option.activity]) {
    case 'forage':
      return 'Gather wild plants';
    case 'hunt':
      return 'Hunt';
    case 'fish':
      return 'Fish';
    case 'keep warm':
      return 'Keep a fire going';
    case 'talk':
      return 'Spend time with others';
    case 'farm':
      return 'Work the fields';
    case 'build':
      return 'Build a home, or something for everyone';
    case 'cut timber':
      return 'Cut timber';
    case 'dig ore':
      return 'Dig for ore';
    case 'make tools':
      return 'Make tools';
    case 'make cloth':
      return 'Make cloth';
    case 'trade': {
      if (isHome(citizen, option.goal)) return `Carry goods${far} home`;
      const market = placeAt(citizen, option.goal)?.name ?? 'another settlement';
      return arrived ? `Trade in ${market}` : `Take goods${far} to ${market}`;
    }
    case 'march':
      return `March${far} to war`;
    case 'fight':
      return 'Fight';
    case 'explore':
      return arrived ? 'Explore this land' : `Explore new land${far} away`;
    case 'travel': {
      const place = placeAt(citizen, option.goal);
      const { home } = citizen;
      if (home && isHome(citizen, option.goal)) {
        return `Go${far} home${home.name ? ` to ${home.name}` : ''}`;
      }
      if (place?.toldBy) return `Go${far} to a place ${place.toldBy.name} told them about`;
      if (place) return `Go${far} to a place they remember`;
      return arrived ? 'Join someone here' : `Follow someone${far} away`;
    }
    default:
      return 'Rest';
  }
}

const isHome = ({ home }: Citizen, goal: Spot) =>
  home?.spot[0] === goal[0] && home?.spot[1] === goal[1];

/** What they are doing right now, for the top of the panel. */
export function doing(citizen: Citizen): string {
  if (citizen.aboard > 0) return onTheWater(citizen);
  switch (ACTIVITIES[citizen.activity]) {
    case 'forage':
      return 'Gathering wild plants';
    case 'hunt':
      return 'Out hunting';
    case 'fish':
      return 'Fishing';
    case 'keep warm':
      return 'Tending a fire';
    case 'talk':
      return 'Spending time with others';
    case 'travel':
      return 'On a journey';
    case 'explore':
      return 'Exploring';
    case 'farm':
      return 'Working the fields';
    case 'build':
      return 'Building';
    case 'cut timber':
      return 'Cutting timber';
    case 'dig ore':
      return 'Digging for ore';
    case 'make tools':
      return 'Making tools';
    case 'make cloth':
      return 'Making cloth';
    case 'trade': {
      const market = placeAt(citizen, citizen.goal)?.name;
      const load = citizen.cargo ? cargoText(citizen.cargo) : 'nothing';
      if (isHome(citizen, citizen.goal)) return `Coming home with ${load}`;
      return `Taking ${load} to ${market ?? 'another settlement'}`;
    }
    case 'march':
      return 'Marching to war';
    case 'fight':
      return 'At war';
    case 'follow':
      return citizen.carer ? `Staying close to ${citizen.carer.name}` : 'On their own';
    default: {
      const last = citizen.options[0];
      return last && isJourney(last.activity) ? 'Resting after a journey' : 'Resting';
    }
  }
}

/** The same for somebody in a boat. */
function onTheWater(citizen: Citizen): string {
  const place = placeAt(citizen, citizen.goal)?.name;
  switch (ACTIVITIES[citizen.activity]) {
    case 'fish':
      return 'Fishing from a boat';
    case 'follow':
      return citizen.carer ? `At sea with ${citizen.carer.name}` : 'Adrift';
    case 'explore':
      return 'Sailing to an unknown shore';
    case 'march':
      return 'Sailing to war';
    case 'trade': {
      const load = citizen.cargo ? cargoText(citizen.cargo) : 'nothing';
      if (isHome(citizen, citizen.goal)) return `Sailing home with ${load}`;
      return `Shipping ${load} to ${place ?? 'another settlement'}`;
    }
    default:
      return place ? `Sailing to ${place}` : 'At sea';
  }
}

export const isJourney = (activity: number) =>
  ['travel', 'explore', 'trade', 'march'].includes(ACTIVITIES[activity] ?? '');

export const scoreOf = (weights: number[]) => weights.reduce((sum, weight) => sum + weight, 0);

export interface Consideration {
  name: string;
  weight: number;
}

/** What spoke for and against an option, strongest first. */
export const considerations = (option: Option) => sorted(option.weights, REASONS);

/** The same for a ruler's decision about another realm. */
export const motives = (realm: Pick<Realm, 'weights'>) => sorted(realm.weights, MOTIVES);

function sorted(weights: number[], names: readonly string[]): Consideration[] {
  return weights
    .map((weight, i) => ({ name: names[i] ?? '', weight }))
    .filter(({ weight }) => Math.abs(weight) >= 0.005)
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
}

/** Pairs of words for the low and high end of each trait. */
const TRAITS = [
  ['set in their ways', 'curious'],
  ['a loner', 'sociable'],
  ['cautious', 'bold'],
  ['tight-fisted', 'generous'],
  ['easy-going', 'hard-working'],
] as const;

/** The two or three things that stand out most about someone. */
export function character(traits: number[]): string {
  const words = traits
    .map((value, i) => ({
      strength: Math.abs(value - 0.5),
      word: TRAITS[i]?.[value < 0.5 ? 0 : 1] ?? '',
    }))
    .filter(({ strength }) => strength > 0.12)
    .sort((a, b) => b.strength - a.strength)
    .slice(0, 3)
    .map(({ word }) => word);
  if (words.length === 0) return 'Even-tempered';
  const last = words.pop() ?? '';
  const text = words.length ? `${words.join(', ')} and ${last}` : last;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Order matches `Moment` in the engine. */
export function momentText(
  moment: number,
  other: string | null,
  idea: number | null = null,
): string {
  const them = other ?? 'someone';
  // Set apart, because the engine leaves room for others between the two.
  const later = {
    22: `Finished ${civicName(idea)} for the town`,
    23: 'Set foot in a land across the sea',
    24: 'Survived a disaster',
    25: 'Recovered from the plague',
    26: 'Fled for their life',
    27: 'Was shipwrecked, and reached the shore',
  };
  const text = later[moment as keyof typeof later];
  if (text) return text;
  return (
    [
      '',
      `Born to ${them}`,
      'Came of age',
      `Became a couple with ${them}`,
      `Had a child, ${them}`,
      `Lost ${them}`,
      'Nearly starved',
      `Was fed by ${them} when hungry`,
      'Found new land',
      'Was hurt while hunting',
      'Nearly froze',
      'Nearly died of thirst',
      'Worked out how to grow food',
      `Learned to farm from ${them}`,
      'Made a home',
      'Founded a settlement',
      'Came home from a first trade',
      'Became known for a craft',
      'Was chosen to lead a settlement',
      'Led a town out of its realm',
      'Went to war as a ruler',
      `First here to think of ${(IDEAS[idea ?? 0] ?? '').toLowerCase()}`,
    ][moment] ?? ''
  );
}

/** A date such as "Year 12, midsummer", or an age for days before year 1. */
export function dayText(day: number): string {
  if (day < 0) return 'Before year 1';
  const { year, month } = dateFromTick(day);
  return `Year ${year}, ${seasonName(month).toLowerCase()}`;
}

export function agoText(days: number): string {
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  if (days < DAYS_PER_YEAR * 1.5) return `${Math.round(days / 30)} months ago`;
  return `${Math.round(days / DAYS_PER_YEAR)} years ago`;
}

/** Someone who has some practice, and someone known for it. */
const CRAFTERS = [
  ['Handy with an axe', 'A master woodcutter'],
  ['Has dug for ore', 'A master miner'],
  ['Has worked at a forge', 'A master smith'],
  ['Weaves a little', 'A master weaver'],
] as const;

/** Such as "40 days of food" or "6 tools". */
export function cargoText({ good, units }: { good: number; units: number }): string {
  const name = (GOODS[good] ?? 'Food').toLowerCase();
  if (units < 0.95) return `a little ${name}`;
  const count = Math.round(units);
  if (name === 'food') return count === 1 ? "a day's food" : `${count} days of food`;
  if (name === 'tools') return count === 1 ? 'one tool' : `${count} tools`;
  return `${count} ${count === 1 ? 'load' : 'loads'} of ${name}`;
}

/** How a price compares with the usual one, as people would say it. */
export function priceText({ worth, usual }: Pick<Ware, 'worth' | 'usual'>): string {
  const ratio = worth / usual;
  if (ratio < 0.4) return 'very cheap';
  if (ratio < 0.75) return 'cheap';
  if (ratio < 1.4) return 'fair';
  return ratio < 3 ? 'dear' : 'very dear';
}

/** Where a price stands from 0 (cheapest) to 1 (dearest). Fair is in the middle. */
export const priceLevel = ({ worth, usual }: Pick<Ware, 'worth' | 'usual'>) =>
  Math.min(1, Math.max(0, 0.5 + Math.log2(worth / usual) / 6));

/** What a settlement lives by selling, and what it buys, or null for neither. */
export function commerceText(market: Ware[]): string | null {
  const names = (bought: boolean) =>
    market
      .map(({ balance, usual }, i) => ({ name: GOODS[i] ?? '', worth: balance * usual }))
      .filter(({ worth }) => (bought ? worth > 8 : worth < -8))
      .sort((a, b) => Math.abs(b.worth) - Math.abs(a.worth))
      .slice(0, 2)
      .map(({ name }) => name.toLowerCase())
      .join(' and ');
  const [sold, bought] = [names(false), names(true)];
  if (sold && bought) return `Sells ${sold}, and buys ${bought}.`;
  if (sold) return `Sells ${sold}.`;
  return bought ? `Buys ${bought}.` : null;
}

/** Where they live and what they know, or null if neither can be said yet. */
export function livelihood(citizen: Citizen): string | null {
  const { home, farming, taughtBy } = citizen;
  const parts: string[] = [];
  if (home) parts.push(home.name ? `Lives in ${home.name}.` : 'Has a home nearby.');
  if (farming >= 0.3) {
    const skill = farming > 0.75 ? 'A skilled farmer' : 'Knows how to farm';
    parts.push(taughtBy ? `${skill}, taught by ${taughtBy.name}.` : `${skill}, self-taught.`);
  }
  const [skill, craft] = citizen.crafts.reduce(
    (best, value, i): [number, number] => (value > best[0] ? [value, i] : best),
    [0.25, -1] as [number, number],
  );
  const makers = CRAFTERS[craft];
  if (makers) parts.push(`${makers[skill >= 0.6 ? 1 : 0]}.`);
  return parts.length ? parts.join(' ') : null;
}

/** What the fields look like, such as "ripe" or "bare". */
export function cropText({ sown, growth }: Pick<Site, 'sown' | 'growth'>): string {
  if (sown < 1) return 'bare';
  if (growth >= 1) return 'ready to harvest';
  if (growth > 0.6) return 'ripening';
  return growth > 0.2 ? 'growing' : 'just sown';
}

export function soilText(wear: number): string {
  if (wear < 0.12) return 'Rich';
  if (wear < 0.3) return 'Good';
  return wear < 0.5 ? 'Tired' : 'Worn out';
}

/** How long a store lasts the people who share it. */
export function storeText({ store, people }: Pick<Site, 'store' | 'people'>): string {
  if (people === 0) return store >= 1 ? 'Left behind' : 'Empty';
  const days = store / (people * 0.75);
  if (days < 3) return 'Empty';
  if (days < 45) return `${Math.round(days)} days`;
  return days < DAYS_PER_YEAR * 1.5
    ? `${Math.round(days / 30)} months`
    : `${(days / DAYS_PER_YEAR).toFixed(1)} years`;
}

function placeAt(citizen: Citizen, spot: Spot) {
  return citizen.places.find((place) => place.spot[0] === spot[0] && place.spot[1] === spot[1]);
}

/** Such as "Kingdom of Darormere". */
export const realmTitle = ({ form, name }: Pick<Realm, 'form' | 'name'>) =>
  `${FORMS[form] ?? 'Realm'} of ${name}`;

const SHOWS: Record<(typeof EMBLEMS)[number], string> = {
  sea: 'waves, because it began by the sea',
  fish: 'a fish, for the waters where it began',
  forest: 'a tree, for the woods where it began',
  game: 'a stag, for the hunting where it began',
  fields: 'an ear of grain, for the good soil where it began',
  ore: 'a pick, for the ore where it began',
  heights: 'a mountain, for the high land where it began',
  cold: 'a snowflake, for the cold where it began',
  heat: 'the sun, for the warmth where it began',
  river: 'a drop, for the fresh water where it began',
};

/** What there is to read in a banner. */
export function bannerText(realm: Pick<Realm, 'id' | 'form' | 'origin'>): string {
  const { emblem } = bannerOf(realm);
  return `It shows ${SHOWS[emblem]}. Realms that go back to the ${realm.origin.people} people all divide the cloth this way.`;
}

/** What a ruler settled on. */
export function policyText({ policy, about }: Pick<Realm, 'policy' | 'about'>): string {
  const them = about ?? 'a neighbour';
  switch (POLICIES[policy]) {
    case 'pact':
      return `Make a pact with ${them}`;
    case 'join':
      return `Join ${them}`;
    case 'war':
      return `Go to war with ${them}`;
    default:
      return 'Keep things as they are';
  }
}

export function trustText(trust: number): string {
  if (trust > 0.5) return 'close friends';
  if (trust > 0.12) return 'friendly';
  if (trust > -0.12) return 'wary';
  return trust > -0.5 ? 'cold' : 'bitter';
}

/** How content a town is with its realm, or null while all is well. */
export function unrestText(unrest: number): string | null {
  if (unrest < 0.35) return null;
  return unrest < 0.7 ? 'Restless under its rulers' : 'Close to breaking away';
}

/** Such as "Pottery, the loom and writing". */
export function ideasText(ideas: number[]): string {
  const names = ideas.map((idea, i) => {
    const name = IDEAS[idea] ?? '';
    return i === 0 ? name : name.toLowerCase();
  });
  const last = names.pop();
  return names.length ? `${names.join(', ')} and ${last}` : (last ?? '');
}

/** Such as "a market hall" or "the wells". */
function civicName(civic: number | null): string {
  const name = (CIVICS[civic ?? 0] ?? '').toLowerCase();
  return name.endsWith('s') ? `the ${name}` : `a ${name}`;
}

/** What people call a place of this size. */
export function sizeName(people: number): string {
  if (people >= 250) return 'City';
  if (people >= 60) return 'Town';
  return people >= 12 ? 'Village' : 'Hamlet';
}

/** What a town has built, and what it is working on, or null for neither. */
export function civicsText(civics: number[]): string | null {
  const named = (keep: (built: number) => boolean) =>
    CIVICS.filter((_, i) => keep(civics[i] ?? 0)).map((name, i) =>
      i === 0 ? name : name.toLowerCase(),
    );
  const done = named((built) => built >= 1);
  const last = done.length > 1 ? done.pop() : undefined;
  const stands = last ? `${done.join(', ')} and ${last}` : (done[0] ?? null);
  const best = civics.reduce((most, built) => (built < 1 && built > most ? built : most), 0.02);
  const next = civics.indexOf(best);
  if (next < 0) return stands;
  const work = `${(CIVICS[next] ?? '').toLowerCase()} ${Math.round(best * 100)}% built`;
  return stands
    ? `${stands}. ${work.charAt(0).toUpperCase()}${work.slice(1)}`
    : `${work.charAt(0).toUpperCase()}${work.slice(1)}`;
}

/** Who feeds whom, such as "Sends 40 days of food a month to its rulers". */
export function tributeText(tribute: number): string | null {
  const days = Math.round(Math.abs(tribute));
  if (days < 1) return null;
  const amount = `${days.toLocaleString()} ${days === 1 ? 'day' : 'days'} of food`;
  return tribute > 0
    ? `Its realm sent it ${amount} last month.`
    : `Sent ${amount} to its capital last month.`;
}

function ideaBegan(idea: number | null): string {
  const name = IDEAS[idea ?? 0] ?? 'Something new';
  return `${name} ${name === 'Boats' || name === 'Sails' ? 'were' : 'was'}`;
}

/** One line of the annals, as a sentence. */
export function annalText({ news, who, whom, idea, place }: Annal): string {
  const [one, two] = [who ?? 'A lone village', whom ?? 'a neighbour'];
  // A realm is often named after the very town that is fought over.
  const elsewhere = place && place !== whom;
  switch (NEWS[news]) {
    case 'founded':
      return `${one} became a realm of its own.`;
    case 'pact':
      return `${one} and ${two} made a pact.`;
    case 'joined':
      return `${one} joined ${two}.`;
    case 'war':
      return `${one} went to war with ${two}${elsewhere ? ` over ${place}` : ''}.`;
    case 'captured':
      return elsewhere ? `${one} took ${place} from ${two}.` : `${one} conquered ${two}.`;
    case 'repelled':
      return `${one} held out against ${two}.`;
    case 'broke away':
      return `${one} broke away from ${two}.`;
    case 'crowned':
      return `${one} became a kingdom.`;
    case 'fell':
      return `${one} was no more.`;
    case 'idea':
      return `${ideaBegan(idea)} thought of for the first time${place ? `, in ${place}` : ''}.`;
    case 'landfall':
      return `${place ?? one} was founded by people who came over the sea.`;
    case 'raised':
      return `${place ?? one} finished ${civicName(idea)}, the first in the world.`;
    default:
      return '';
  }
}

/** What an act did at once, for the moment after it. */
export function tollText({ kind }: Act, { dead, homes, touched }: Toll): string {
  const people = (count: number) => (count === 1 ? '1 person' : `${count.toLocaleString()} people`);
  const lost = Math.round(homes);
  const ruined = lost > 0 ? `${lost.toLocaleString()} ${lost === 1 ? 'home' : 'homes'} lost` : '';
  const died = dead > 0 ? `${people(dead)} died` : '';
  switch (kind) {
    case 'plague':
      return touched > 0
        ? `${people(touched)} fell ill. It will take a week before it spreads.`
        : 'Nobody lives here, so the plague found no one.';
    case 'arrival':
      return touched > 0 ? `${people(touched)} arrived.` : 'Nobody can live here.';
    case 'bounty':
      return touched > 0
        ? `The land is rich again for ${people(touched)}.`
        : 'The land is rich again.';
    case 'rains':
      return 'Months of rain begin.';
    case 'drought':
      return 'The rain stays away from today.';
    case 'frost':
      return 'Bitter cold sets in.';
    case 'fire':
      return 'The fire is lit. The wind decides where it goes.';
    default:
      return died || ruined ? `${[died, ruined].filter(Boolean).join(', ')}.` : 'Nobody was hurt.';
  }
}

const yearOf = (day: number) => dateFromTick(Math.max(0, day)).year;

/** When somebody lived, such as "Born in year 41, died of old age at 56". */
export function lifespan({ born, died, cause }: Relative): string {
  const birth = born < 0 ? 'Born before the first year' : `Born in year ${yearOf(born)}`;
  if (died === null) return `${birth}, alive`;
  const age = Math.floor((died - born) / DAYS_PER_YEAR);
  const reason = causeText(DEATHS[cause ?? 5] ?? '');
  return `${birth}, died of ${reason} ${age === 0 ? 'in their first year' : `at ${age}`}`;
}

/** The same in few letters, such as "41–97". */
export function lifeYears({ born, died }: Relative): string {
  const from = born < 0 ? '' : String(yearOf(born));
  if (died === null) return `${from || 'before 1'}–now`;
  return `${from || 'before 1'}–${yearOf(died)}`;
}

/** What somebody led, such as "Ruler of Orrin". */
export const ledText = ({ form, name }: { form: number; name: string }) =>
  `${['Led the council of', 'Chief of', 'Ruler of'][form] ?? 'Led'} ${name}`;

/** A part of everybody, such as "12%". */
export function shareText(part: number, all: number): string {
  const share = Math.round((100 * part) / Math.max(1, all));
  return part > 0 && share < 1 ? 'under 1%' : `${share}%`;
}

/** What a person's speech has in common with that around them. */
export function speechText({ words, alike }: Citizen['speech']): string {
  const [, water, fire] = words;
  const says = `Water is “${water?.text}”, and fire is “${fire?.text}”.`;
  if (alike === null) return says;
  if (alike > 0.999) return `${says} Everybody here talks like that.`;
  if (alike > 0.85) return `${says} People here talk almost the same.`;
  if (alike >= 0.6) return `${says} People here have another dialect.`;
  return `${says} People here speak another language.`;
}

/** How many descendants live, out of everybody. */
export function kinText(living: number, alive: number): string {
  if (living === 0) return 'None of them are alive.';
  const count = `${living.toLocaleString()} ${living === 1 ? 'is' : 'are'} alive`;
  return `${count}, ${shareText(living, alive)} of everybody.`;
}

/** What people died of, such as "old age" or "the sea". */
export function causeText(cause: string): string {
  const longer: Record<string, string> = {
    age: 'old age',
    disaster: 'a disaster',
    sea: 'shipwreck',
  };
  return longer[cause] ?? cause;
}

/** A difference with its direction, such as "+12" or "−0.3". */
function signed(value: number): string {
  const size = Math.abs(value);
  const text = size.toLocaleString(undefined, { maximumFractionDigits: size < 10 ? 1 : 0 });
  if (text === '0') return '0';
  return `${value > 0 ? '+' : '−'}${text}`;
}

/** How large a difference is, and how large it may be: "+36%, between +12% and +60%". */
export function shiftText(
  { a, shift, low, high }: Comparison,
  { relative }: Pick<Outcome, 'relative'>,
): string {
  const share = relative && a > 0;
  const text = (value: number) =>
    Number.isFinite(value)
      ? `${signed(share ? (100 * value) / a : value)}${share ? '%' : ''}`
      : '?';
  if (low === 0 && high === 0) return 'No difference';
  return `${text(shift)}, between ${text(low)} and ${text(high)}`;
}

/** What happens while a world grows up to the day that a link leads to. */
export function growingText(changes: number): string {
  if (changes === 0) return 'The world lives through every day again.';
  const what = changes === 1 ? 'one change' : `${changes} changes`;
  return `The world lives through every day again, with ${what} made to it.`;
}

/** How long something takes, as roughly as it is known. */
export function waitText(seconds: number): string {
  if (seconds < 8) return 'a few seconds';
  if (seconds < 50) return `about ${Math.ceil(seconds / 10) * 10} seconds`;
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes === 1 ? 'about a minute' : `about ${minutes} minutes`;
}

/** When two timelines parted, and when they are looked at. */
export function compareText({ tick, split, sides: [a, b] }: Timelines): string {
  const years = Math.floor((tick - split) / DAYS_PER_YEAR);
  const since = years < 1 ? 'less than a year' : years === 1 ? 'one year' : `${years} years`;
  const day = dayText(tick).toLowerCase();
  if (tick <= split) return `${a.name} and ${b.name} are still the same in ${day}.`;
  return `The same land in ${day}, ${since} after the two parted.`;
}

/** What an experiment found, in a sentence. */
export function summary(
  found: readonly ({ comparison: Comparison; verdict: Verdict | null } | null)[],
  { arms: [, { name }] }: Question,
): string {
  const clear = OUTCOMES.flatMap(({ words: [more, fewer] }, i) => {
    const finding = found[i];
    if (finding?.verdict !== 'clear') return [];
    return [finding.comparison.shift > 0 ? more : fewer];
  });
  if (clear.length === 0) return 'Nothing here stands out from luck.';
  return `${name}: ${listed(clear)}.`;
}

/** Whether what an earlier experiment found was there again. */
export function retestText(
  found: readonly ({ verdict: Verdict | null } | null)[],
  claims: readonly Claim[],
): string {
  const told = (verdict: Verdict) =>
    claims.flatMap(({ outcome, more }) =>
      found[outcome]?.verdict === verdict ? [OUTCOMES[outcome]?.words[more ? 0 : 1] ?? ''] : [],
    );
  const [held, failed] = [told('held'), told('failed')];
  if (failed.length === 0) return `It held up in fresh worlds: ${listed(held)}.`;
  if (held.length === 0) return `It did not hold up in fresh worlds: ${listed(failed)}.`;
  return `Held up in fresh worlds: ${listed(held)}. Did not: ${listed(failed)}.`;
}

const listed = (parts: readonly string[]) =>
  parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '');
