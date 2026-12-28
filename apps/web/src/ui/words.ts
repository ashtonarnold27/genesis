import {
  ACTIVITIES,
  type Act,
  CELL_KM,
  type Citizen,
  DAYS_PER_YEAR,
  dateFromTick,
  type Option,
  REASONS,
  type Site,
  type Spot,
  seasonName,
  type Toll,
} from '@genesis/protocol';

/** Turns the engine's numbers about a person into plain sentences. */

const kilometres = (from: Spot, to: Spot) =>
  Math.max(1, Math.round((Math.hypot(to[0] - from[0], to[1] - from[1]) * CELL_KM) / 5) * 5);

/** Names an option, such as "Walk 40 km to a place Neva told them about". */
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
      return 'Build a home';
    case 'explore':
      return arrived ? 'Explore this land' : `Explore new land${far} away`;
    case 'travel': {
      const place = placeAt(citizen, option.goal);
      const { home } = citizen;
      if (home && home.spot[0] === option.goal[0] && home.spot[1] === option.goal[1]) {
        return `Go${far} home${home.name ? ` to ${home.name}` : ''}`;
      }
      if (place?.toldBy) return `Walk${far} to a place ${place.toldBy.name} told them about`;
      if (place) return `Walk${far} to a place they remember`;
      return arrived ? 'Join someone here' : `Follow someone${far} away`;
    }
    default:
      return 'Rest';
  }
}

/** What they are doing right now, for the top of the panel. */
export function doing(citizen: Citizen): string {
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
      return 'Building a home';
    case 'follow':
      return citizen.carer ? `Staying close to ${citizen.carer.name}` : 'On their own';
    default: {
      const last = citizen.options[0];
      return last && isJourney(last.activity) ? 'Resting after a journey' : 'Resting';
    }
  }
}

export const isJourney = (activity: number) =>
  ACTIVITIES[activity] === 'travel' || ACTIVITIES[activity] === 'explore';

export const scoreOf = (option: Option) => option.weights.reduce((sum, weight) => sum + weight, 0);

export interface Consideration {
  name: string;
  weight: number;
}

/** What spoke for and against an option, strongest first. */
export function considerations(option: Option): Consideration[] {
  return option.weights
    .map((weight, i) => ({ name: REASONS[i] ?? '', weight }))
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
export function momentText(moment: number, other: string | null): string {
  const them = other ?? 'someone';
  // Set apart, because the engine leaves room for others between the two.
  const later = {
    24: 'Survived a disaster',
    25: 'Recovered from the plague',
    26: 'Fled for their life',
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

/** Where they live and what they know, or null if neither can be said yet. */
export function livelihood(citizen: Citizen): string | null {
  const { home, farming, taughtBy } = citizen;
  const parts: string[] = [];
  if (home) parts.push(home.name ? `Lives in ${home.name}.` : 'Has a home nearby.');
  if (farming >= 0.3) {
    const skill = farming > 0.75 ? 'A skilled farmer' : 'Knows how to farm';
    parts.push(taughtBy ? `${skill}, taught by ${taughtBy.name}.` : `${skill}, self-taught.`);
  }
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
