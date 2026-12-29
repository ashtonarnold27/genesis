/**
 * Everything that crosses the boundary between the page and the simulation
 * worker. Neither side knows anything else about the other.
 */

export interface WorldSettings {
  /** Any text. Equal text gives an equal world. */
  seed: string;
  width: number;
  height: number;
  plates: number;
  /** Share of the map above sea level. */
  land: number;
  /** Degrees Celsius added everywhere. */
  warmth: number;
  /** Multiplier on rainfall. */
  rainfall: number;
  /** Multiplier on mountain building. */
  mountains: number;
  /** How far the land is broken up, from 0 (continents) to 1 (islands). */
  islands: number;
}

/** Matches `WorldParams::new` in crates/genesis-worldgen/src/params.rs. */
export const DEFAULT_SETTINGS: Omit<WorldSettings, 'seed'> = {
  width: 1024,
  height: 640,
  plates: 13,
  land: 0.4,
  warmth: 0,
  rainfall: 1,
  mountains: 1,
  islands: 0,
};

/** Length of one cell, matching `CELL_KM` in the engine. */
export const CELL_KM = 2;
/** Cells along the side of a region, matching the engine. */
export const REGION_CELLS = 8;
export const DAYS_PER_YEAR = 360;

/** Order matches `Stage` in the engine. */
export const STAGES = ['plates', 'erosion', 'climate', 'valleys', 'rivers', 'biomes'] as const;
export type Stage = (typeof STAGES)[number];

/** Order matches `Biome` in the engine. */
export const BIOMES = [
  'Ocean',
  'Lake',
  'Ice sheet',
  'Tundra',
  'Boreal forest',
  'Temperate forest',
  'Temperate rainforest',
  'Grassland',
  'Shrubland',
  'Cold desert',
  'Hot desert',
  'Savanna',
  'Tropical forest',
  'Tropical rainforest',
  'Alpine rock',
  'Wetland',
] as const;

/**
 * Everything that can be done to a world from outside. The order matches `Deed`
 * in the engine, where zero stands for a change of climate.
 */
export const DEEDS = [
  'climate',
  'raise',
  'lower',
  'smooth',
  'moisten',
  'parch',
  'rains',
  'drought',
  'frost',
  'fire',
  'plague',
  'quake',
  'eruption',
  'meteor',
  'bounty',
  'arrival',
] as const;
export type Deed = Exclude<(typeof DEEDS)[number], 'climate'>;

/** Deeds that paint on the land while a pointer is held down. */
export const BRUSHES: ReadonlySet<string> = new Set<Deed>([
  'raise',
  'lower',
  'smooth',
  'moisten',
  'parch',
]);

/** Something done at a place. Lengths are in cells. */
export interface Act {
  kind: Deed;
  x: number;
  y: number;
  radius: number;
  /** From 0 to 1. */
  strength: number;
}

/** What an act did at once. */
export interface Toll {
  dead: number;
  homes: number;
  /** People it reached: the first to fall ill, or those who arrived. */
  touched: number;
}

/** Part of the terrain while somebody is still shaping it. */
export interface LandPatch {
  left: number;
  top: number;
  width: number;
  height: number;
  /** The same layout as `WorldData.terrain`. */
  terrain: Uint16Array<ArrayBuffer>;
}

/** Geography, which changes only when somebody changes it. */
export interface WorldData {
  settings: WorldSettings;
  width: number;
  height: number;
  /** Fingerprint of the generated world. */
  hash: string;
  /** Half floats per cell: elevation in km, slope east and south, shore distance. */
  terrain: Uint16Array<ArrayBuffer>;
  /** Bytes per cell: temperature, rainfall, sunlight, exposure. */
  climate: Uint8Array<ArrayBuffer>;
  elevation: Float32Array<ArrayBuffer>;
  temperature: Float32Array<ArrayBuffer>;
  rainfall: Float32Array<ArrayBuffer>;
  discharge: Float32Array<ArrayBuffer>;
  biome: Uint8Array<ArrayBuffer>;
  plate: Uint8Array<ArrayBuffer>;
  /** `x, y, discharge` for each point of each river. */
  riverPoints: Float32Array<ArrayBuffer>;
  /** Points in each river, in order. */
  riverLengths: Uint32Array<ArrayBuffer>;
}

/** The state of a running world at one moment. */
export interface Frame {
  /** Days since the beginning. */
  tick: number;
  regionsWide: number;
  regionsHigh: number;
  /** Bytes per region: snow, greenness, soil water, temperature departure. */
  weather: Uint8Array<ArrayBuffer>;
  /** Bytes per region: wild food, people, fields, trade. */
  life: Uint8Array<ArrayBuffer>;
  /** Bytes per region: fire, burnt ground, people ill with the plague, gales. */
  hazards: Uint8Array<ArrayBuffer>;
  /** `x, y, radius, days left, warmth, rain` for each spell of weather, in cells. */
  spells: Float32Array<ArrayBuffer>;
  /** Dust that keeps out the sun, from 0 to 1. */
  dust: number;
  /** Everyone who is ill with the plague. */
  ill: number;
  /** Whether the last thing done today can still be undone. */
  undo: boolean;
  /**
   * `id, x, y, activity, aboard` for everyone alive, ordered by id. The last is
   * 0 on land, 1 in a boat, 2 in a ship and 3 for a child on board.
   */
  people: Float32Array<ArrayBuffer>;
  /**
   * `region, x, y, people, homes, fields, sown, growth, named, realm` for each place
   * that people have worked on, ordered by region.
   */
  sites: Float32Array<ArrayBuffer>;
  /** Null when nothing about it has been worked out since the last frame. */
  roads: RoadMap | null;
  /** The place being watched, or null if nobody has worked on it. */
  site: Site | null;
  /** See `YEAR_FIELDS`. Null when no year has ended since the last frame. */
  history: Uint32Array<ArrayBuffer> | null;
  /** The person being watched, or null if there is none or they have died. */
  citizen: Citizen | null;
  /** The family being looked at. Null if there is nothing new to say about it. */
  family: {
    id: number;
    /** Null before they were born. */
    tree: Family | null;
    /** Ids of their living descendants, in order. */
    kin: Uint32Array<ArrayBuffer>;
  } | null;
  /** Present climate, as changed by commands. */
  warmth: number;
  rainfall: number;
  /** The branch of history being watched. */
  branch: number;
  /** The day being travelled to, or null when not travelling. */
  heading: number | null;
  /** The latest `seek` that this frame knows of. */
  seek: number;
}

/** A change of climate, as the command log records it. */
export interface ClimateChange {
  tick: number;
  kind: 'climate';
  warmth: number;
  rainfall: number;
}

/** One entry of the command log. */
export type Change = ClimateChange | (Act & { tick: number });

/** One line of history. Before `fork` it is the same as its parent. */
export interface Branch {
  id: number;
  parent: number | null;
  /** The day it left its parent, or 0 for the first branch. */
  fork: number;
  /** The latest day anyone has seen. */
  end: number;
  /** Given by a person. Null until then. */
  name: string | null;
  /** Everything done to this world since day 0, oldest first. */
  changes: Change[];
  /** People alive at the end of each completed year. See `yearEnd`. */
  alive: number[];
  /** Those years in full, one after another. See `YEAR_FIELDS`. */
  years: number[];
}

/** What a save holds besides the present: all branches, and some moments. */
export interface SavedTimeline {
  current: number;
  branches: Branch[];
  keyframes: { branch: number; tick: number; bytes: Uint8Array<ArrayBuffer> }[];
}

/** A day to grow to, with everything that is done to the world on the way. */
export interface Destination {
  tick: number;
  changes: Change[];
  /** Fingerprint of everything as it is then, or nothing if nobody knows. */
  hash: string;
}

/** Numbers for each person in `Frame.people`. */
export const PERSON_FIELDS = 5;
/** Numbers for each lane in `RoadMap.lanes`. */
export const LANE_FIELDS = 6;
/** Numbers for each harbour in `RoadMap.harbours`. */
export const HARBOUR_FIELDS = 6;
/** Numbers for each place in `Frame.sites`. */
export const SITE_FIELDS = 11;
/** Numbers for each place in `Speech.places`. */
export const SPEECH_FIELDS = 7;

/** The words that are compared between languages, in the order of the engine. */
export const CONCEPTS = [
  'people',
  'water',
  'fire',
  'sun',
  'stone',
  'fish',
  'bread',
  'mother',
  'hand',
  'home',
] as const;

/** One word as it is said somewhere. Words with the same root are cognates. */
export interface Word {
  root: number;
  text: string;
}

/** What is spoken where, as crates/genesis-wasm/src/speech.rs writes it. */
export interface Speech {
  /**
   * `region, x, y, people, language` and two numbers for a colour, for each
   * place with people. Languages count from one, in the order below.
   */
  places: Float32Array<ArrayBuffer>;
  /** The twelve largest languages, largest first. */
  languages: Language[];
}

export interface Language {
  /** Its own word for people. */
  name: string;
  speakers: number;
  places: number;
  /** Where most people speak it, and the name of that town if it has one. */
  spot: Spot;
  town: string | null;
  tint: [number, number];
  /** One for each of `CONCEPTS`. */
  words: Word[];
  /** What share of words and sounds it has in common with each language here. */
  alike: number[];
}

/** The slow-moving parts of the map, which are not sent with every frame. */
export interface RoadMap {
  /** `x, y, quality` for each point of each road. */
  points: Float32Array<ArrayBuffer>;
  /** Points in each road, in order. */
  lengths: Uint32Array<ArrayBuffer>;
  /** Worth of the goods carried along each road lately, in days of food. */
  freight: Float32Array<ArrayBuffer>;
  /** `x, y, x, y, quality, freight` for each lane over water, shore to shore. */
  lanes: Float32Array<ArrayBuffer>;
  /** `x, y, towards x, towards y, people, ships` for each harbour. */
  harbours: Float32Array<ArrayBuffer>;
  /** Names of settlements by region. */
  names: ReadonlyMap<number, string>;
  realms: Realm[];
  /** What is told of them, oldest first. */
  annals: Annal[];
  speech: Speech;
}

/** What people have made of one region, as crates/genesis-wasm/src/settlement.rs writes it. */
export interface Site {
  region: number;
  /** Null for a camp that has not become a settlement. */
  name: string | null;
  /** What it was called at first, if it sounds different now. */
  firstName: string | null;
  /** Day it was founded. */
  founded: number | null;
  founder: Who | null;
  /** The people its founder belonged to. */
  band: string | null;
  people: number;
  farmers: number;
  /** The oldest person there. */
  elder: Who | null;
  homes: number;
  /** Plots cleared, and how many of them hold a crop. */
  fields: number;
  sown: number;
  /** From 0 (just sown) to 1 (ripe). */
  growth: number;
  /** How tired the soil is, from 0 to 1. */
  wear: number;
  /** Food, in days for one adult. */
  store: number;
  /** One entry for each of `GOODS`, or none if this is not a settlement. */
  market: Ware[];
  /** Those it trades with most, best first. */
  partners: { spot: Spot; name: string | null; worth: number }[];
  /** Id of the realm it belongs to, or 0. */
  realm: number;
  leader: Who | null;
  /** How close it is to leaving its realm, from 0 to 1. */
  unrest: number;
  /** What its people have found out, as indices into `IDEAS`. */
  ideas: number[];
  /** Food that towns under it sent last month. Less than 0 if it sent some. */
  tribute: number;
  /** How much of each of `CIVICS` stands, from 0 to 1. */
  civics: number[];
}

/** What a town builds for everybody. Order matches `Civic` in the engine. */
export const CIVICS = ['Granary', 'Market hall', 'Wells', 'Temple', 'Walls'] as const;

/** Order matches `Idea` in the engine. */
export const IDEAS = [
  'Pottery',
  'Irrigation',
  'Smelting',
  'The loom',
  'The plough',
  'The wheel',
  'Masonry',
  'Writing',
  'Medicine',
  'Coinage',
  'Boats',
  'Sails',
] as const;

/** Order matches `Form` in the engine. */
export const FORMS = ['Council', 'Chiefdom', 'Kingdom'] as const;
/** Order matches `Stance` in the engine. */
export const STANCES = ['Peace', 'Pact', 'War'] as const;
/** Order matches `Policy` in the engine. */
export const POLICIES = ['wait', 'pact', 'join', 'war'] as const;
/** Order matches `Motive` in the engine. */
export const MOTIVES = [
  'Trust',
  'Trade',
  'Kinship',
  'Safety',
  'Ambition',
  'Need',
  'Risk',
  'Weariness',
] as const;

/** What a banner can show. Order matches `traits` in crates/genesis-wasm/src/banner.rs. */
export const EMBLEMS = [
  'sea',
  'fish',
  'forest',
  'game',
  'fields',
  'ore',
  'heights',
  'cold',
  'heat',
  'river',
] as const;

/** A realm, as crates/genesis-wasm/src/politics.rs writes it. */
export interface Realm {
  id: number;
  name: string;
  /** Index into `FORMS`. */
  form: number;
  founded: number;
  /** Where its capital is, and the name of the capital. */
  capital: Spot;
  seat: string | null;
  ruler: Who | null;
  heir: Who | null;
  /** Rulers in a row who were children of the one before. */
  line: number;
  towns: number;
  people: number;
  /** How tired of war it is, from 0. */
  weary: number;
  /** What is known in its capital, as indices into `IDEAS`. */
  ideas: number[];
  relations: {
    id: number;
    name: string;
    /** From -1 to 1. */
    trust: number;
    /** Index into `STANCES`. */
    stance: number;
    since: number | null;
    /** Whether this realm began the war, if there is one. */
    attacking: boolean;
  }[];
  /** The ruler's latest decision: when, what, about whom, and why. */
  decided: number | null;
  policy: number;
  about: string | null;
  /** One weight for each of `MOTIVES`. */
  weights: number[];
  /** Where it began. This never changes. */
  origin: {
    /** The founding people it goes back to, from 0. */
    band: number;
    people: string;
    /** For each of `EMBLEMS`, the share of the land that has less of it. */
    marks: number[];
  };
}

/** Order matches `News` in the engine. */
export const NEWS = [
  '',
  'founded',
  'pact',
  'joined',
  'war',
  'captured',
  'repelled',
  'broke away',
  'crowned',
  'fell',
  'idea',
  'raised',
  'landfall',
] as const;

/** One line of the annals. Realms are named, because they may be gone. */
export interface Annal {
  day: number;
  /** Index into `NEWS`. */
  news: number;
  who: string | null;
  whom: string | null;
  /** Index into `IDEAS`, or into `CIVICS` if something was raised. */
  idea: number | null;
  spot: Spot;
  place: string | null;
}

/** What a settlement holds of one good. Worth is in days of food. */
export interface Ware {
  stock: number;
  worth: number;
  /** Worth where there is just enough of it. */
  usual: number;
  /** Units that came in lately, less those that went out. */
  balance: number;
}

/** Order matches `Good` in the engine. */
export const GOODS = ['Food', 'Timber', 'Ore', 'Tools', 'Cloth'] as const;

/** What `Frame.history` holds for each completed year, in order. */
export const YEAR_FIELDS = [
  'alive',
  'births',
  'hunger',
  'thirst',
  'cold',
  'injury',
  'illness',
  'age',
  'plague',
  'disaster',
  'war',
  'sea',
  'regions',
  'settlements',
  'farmers',
  'traded',
  'crafters',
  'realms',
  'ideas',
  'voyages',
  'languages',
] as const;
/** Causes of death in the order of `Cause` in the engine. All are in `YEAR_FIELDS`. */
export const DEATHS = [
  'hunger',
  'thirst',
  'cold',
  'injury',
  'illness',
  'age',
  'plague',
  'disaster',
  'war',
  'sea',
] as const satisfies readonly YearField[];
export type YearField = (typeof YEAR_FIELDS)[number];

/** Order matches `Activity` in the engine. */
export const ACTIVITIES = [
  'rest',
  'forage',
  'hunt',
  'fish',
  'keep warm',
  'talk',
  'travel',
  'explore',
  'follow',
  'farm',
  'build',
  'cut timber',
  'dig ore',
  'make tools',
  'make cloth',
  'trade',
  'march',
  'fight',
] as const;

/** Order matches `Reason` in the engine. */
export const REASONS = [
  'Food',
  'Water',
  'Warmth',
  'Rest',
  'Company',
  'Curiosity',
  'Effort',
  'Danger',
  'Resolve',
  'Home',
  'Future',
  'Worth',
  'Duty',
] as const;

/** Order matches `needs` in crates/genesis-wasm/src/citizen.rs. */
export const NEEDS = ['Hunger', 'Thirst', 'Cold', 'Tiredness', 'Loneliness', 'Boredom'] as const;

/** Order matches `Tie` in the engine. */
export const TIES = ['Friend', 'Partner', 'Parent', 'Child', 'Sibling'] as const;

export interface Who {
  id: number;
  name: string;
}

/** A position in cells. */
export type Spot = [x: number, y: number];

export interface Option {
  activity: number;
  goal: Spot;
  /** One weight for each of `REASONS`. The score is their sum. */
  weights: number[];
}

/** Somebody in a family, alive or long dead. Days may be negative for founders. */
export interface Relative extends Who {
  born: number;
  /** Null while they live, like `cause`. */
  died: number | null;
  /** Index into `DEATHS`. */
  cause: number | null;
  /** The realm they led, with its form as in `FORMS`. */
  led: { form: number; name: string } | null;
  /** How many descend from them, ever and now. */
  descendants: number;
  living: number;
}

export interface Family {
  who: Relative;
  /** Mother and father, then her parents, his parents, and so on. */
  ancestors: (Relative | null)[];
  /** Those they had children with. */
  partners: Relative[];
  /** Oldest first. */
  children: Relative[];
  /** The first mother of their line, who came from beyond the map. */
  foremother: Relative;
  /** Everybody alive in the world. */
  alive: number;
}

/** One person, as `describe` in crates/genesis-wasm/src/citizen.rs writes them. */
export interface Citizen {
  who: Who;
  /** The founding band they descend from. */
  band: string;
  age: number;
  activity: number;
  /** What they are in, as in `Frame.people`. */
  aboard: number;
  goal: Spot;
  since: number;
  /** One level for each of `NEEDS`, from 0 (fine) to 1 (desperate). */
  needs: number[];
  /** Food carried, in days. */
  stock: number;
  health: number;
  /** Whether they have the plague. */
  sick: boolean;
  /** Curious, sociable, bold, generous, diligent: each from 0 to 1. */
  traits: number[];
  /** Children in their care. */
  children: number;
  carer: Who | null;
  /** Where they live, once they have put work into a place. */
  home: { spot: Spot; name: string | null } | null;
  /** Skill at growing food, from 0 to 1. */
  farming: number;
  taughtBy: Who | null;
  /** Skill at making each of `GOODS` besides food, from 0 to 1. */
  crafts: number[];
  /** Goods they are carrying, as an index into `GOODS`. */
  cargo: { good: number; units: number } | null;
  /** Day of their latest decision. */
  decided: number;
  /** What they weighed up, the chosen option first. */
  options: Option[];
  places: {
    spot: Spot;
    seen: number;
    bounty: number;
    water: number;
    people: number;
    toldBy: Who | null;
    /** Known for places with a market that they have heard of. */
    name: string | null;
  }[];
  bonds: { who: Who; tie: number; warmth: number }[];
  /** Turning points in their life, oldest first. See `Moment` in the engine. */
  events: { day: number; moment: number; other: Who | null; idea: number | null; spot: Spot }[];
  /** How they say each of `CONCEPTS`, and what they share with those around. */
  speech: { words: Word[]; alike: number | null };
}

export type ToWorker =
  | {
      type: 'generate';
      settings: WorldSettings;
      snapshot: Uint8Array<ArrayBuffer> | null;
      timeline: SavedTimeline | null;
      /** Where a world without a snapshot should go at once. */
      destination: Destination | null;
    }
  | { type: 'speed'; daysPerSecond: number }
  /** Asks for details of one person in every frame. Null stops that. */
  | { type: 'watch'; id: number | null }
  /** The same for one region of the map. */
  | { type: 'watch-family'; id: number | null }
  | { type: 'watch-place'; region: number | null }
  /** In the past this starts a new branch, because history is never rewritten. */
  | { type: 'climate'; warmth: number; rainfall: number }
  /** Acts of one stroke are undone together. In the past, like `climate`. */
  | { type: 'act'; act: Act; stroke: number }
  /** The brush was lifted: work out where the water goes now. */
  | { type: 'settle' }
  | { type: 'undo' }
  /**
   * Travels to a day of a branch. A later request overtakes an earlier one.
   * With `grow`, that may be a day which the branch has not lived yet.
   */
  | { type: 'seek'; request: number; branch: number; tick: number; grow: boolean }
  /** Starts a new branch at the present moment and moves to it. */
  | { type: 'fork' }
  | { type: 'rename'; branch: number; name: string | null }
  | { type: 'remove'; branch: number }
  | { type: 'downstream'; request: number; cell: number }
  /** Asks for what a link to this moment needs. */
  | { type: 'moment'; request: number }
  | { type: 'snapshot'; request: number };

export type FromWorker =
  | { type: 'progress'; stage: Stage; fraction: number }
  | {
      type: 'world';
      world: WorldData;
      frame: Frame;
      branches: Branch[];
      snapshotRejected: string | null;
    }
  | { type: 'frame'; frame: Frame }
  /** Sent while the land is being shaped. */
  | { type: 'patch'; patch: LandPatch }
  /** Sent when the land has changed, before the frame. */
  | { type: 'land'; world: WorldData }
  | { type: 'toll'; act: Act; toll: Toll }
  /** Sent when a branch changes shape, completes a year or is left, before the frame. */
  | { type: 'branches'; branches: Branch[] }
  /** `x, y` for each point of the way to the sea. */
  | { type: 'downstream'; request: number; route: Float32Array<ArrayBuffer> }
  | { type: 'moment'; request: number; moment: Destination }
  /** The destination was reached. Says if everything is as it was, if that is known. */
  | { type: 'arrived'; exact: boolean | null }
  | {
      type: 'snapshot';
      request: number;
      bytes: Uint8Array<ArrayBuffer>;
      timeline: SavedTimeline;
    }
  | { type: 'failed'; message: string };

export interface CalendarDate {
  year: number;
  /** 0 to 11. Month 0 is midwinter in the north. */
  month: number;
  day: number;
}

/** Matches `Date::from_tick` in the engine. */
export function dateFromTick(tick: number): CalendarDate {
  const days = tick + 60;
  return {
    year: Math.floor(days / DAYS_PER_YEAR) + 1,
    month: Math.floor((days % DAYS_PER_YEAR) / 30),
    day: (days % 30) + 1,
  };
}

/** The number of years completed by a day. */
export const yearsBy = (tick: number) => dateFromTick(tick).year - 1;

/** The day on which a year, counted from 0, is complete. The first is short. */
export const yearEnd = (year: number) => (year + 1) * DAYS_PER_YEAR - 60;

const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;
const PARTS = ['Early', 'Mid', 'Late'] as const;

/** Names the northern season, such as "Late spring". */
export function seasonName(month: number): string {
  const shifted = (month + 1) % 12;
  const part = PARTS[shifted % 3] ?? 'Mid';
  const season = SEASONS[Math.floor(shifted / 3)] ?? 'winter';
  return part === 'Mid' ? `Mid${season}` : `${part} ${season}`;
}
