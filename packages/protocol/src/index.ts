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
};

/** Length of one cell, matching `CELL_KM` in the engine. */
export const CELL_KM = 2;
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

/** The parts of a world that never change while it runs. */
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
  /** Present climate, as changed by commands. */
  warmth: number;
  rainfall: number;
}

export type ToWorker =
  | { type: 'generate'; settings: WorldSettings; snapshot: Uint8Array<ArrayBuffer> | null }
  | { type: 'speed'; daysPerSecond: number }
  | { type: 'climate'; warmth: number; rainfall: number }
  | { type: 'downstream'; request: number; cell: number }
  | { type: 'snapshot'; request: number };

export type FromWorker =
  | { type: 'progress'; stage: Stage; fraction: number }
  | { type: 'world'; world: WorldData; frame: Frame; snapshotRejected: string | null }
  | { type: 'frame'; frame: Frame }
  /** `x, y` for each point of the way to the sea. */
  | { type: 'downstream'; request: number; route: Float32Array<ArrayBuffer> }
  | { type: 'snapshot'; request: number; bytes: Uint8Array<ArrayBuffer> }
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

const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;
const PARTS = ['Early', 'Mid', 'Late'] as const;

/** Names the northern season, such as "Late spring". */
export function seasonName(month: number): string {
  const shifted = (month + 1) % 12;
  const part = PARTS[shifted % 3] ?? 'Mid';
  const season = SEASONS[Math.floor(shifted / 3)] ?? 'winter';
  return part === 'Mid' ? `Mid${season}` : `${part} ${season}`;
}
