import { DEFAULT_SETTINGS, type WorldSettings } from '@genesis/protocol';

/** Settings that a link may carry, with the range each one accepts. */
export const RANGES = {
  land: { min: 0.15, max: 0.65, step: 0.01 },
  mountains: { min: 0.2, max: 2, step: 0.05 },
  islands: { min: 0, max: 1, step: 0.05 },
  warmth: { min: -12, max: 12, step: 0.5 },
  rainfall: { min: 0.3, max: 2, step: 0.05 },
  plates: { min: 4, max: 24, step: 1 },
} as const satisfies Partial<Record<keyof WorldSettings, unknown>>;

export type Tunable = keyof typeof RANGES;
const TUNABLES = Object.keys(RANGES) as Tunable[];
export const MAX_SEED_LENGTH = 60;

/** Describes a world as the part of a link after `#`. Defaults are left out. */
export function toLink(settings: WorldSettings): string {
  const params = new URLSearchParams({ seed: settings.seed });
  for (const key of TUNABLES) {
    if (settings[key] !== DEFAULT_SETTINGS[key]) params.set(key, String(settings[key]));
  }
  return params.toString();
}

/** Reads a link. Links come from anywhere, so every value is checked. */
export function fromLink(hash: string): WorldSettings | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const seed = params.get('seed')?.trim().slice(0, MAX_SEED_LENGTH);
  if (!seed) return null;
  const settings: WorldSettings = { seed, ...DEFAULT_SETTINGS };
  for (const key of TUNABLES) {
    const text = params.get(key);
    const value = text ? Number(text) : Number.NaN;
    if (!Number.isFinite(value)) continue;
    const { min, max } = RANGES[key];
    const bounded = Math.min(max, Math.max(min, value));
    settings[key] = key === 'plates' ? Math.round(bounded) : bounded;
  }
  return settings;
}

/** Shapes that a world can have, by the settings that make them. */
export const SHAPES = {
  Continents: { islands: 0, land: 0.4 },
  'Broken coasts': { islands: 0.6, land: 0.36 },
  Islands: { islands: 1, land: 0.32 },
} as const satisfies Record<string, Partial<WorldSettings>>;

/** A world for somebody who has not asked for one: any seed, and any shape. */
export function randomWorld(random: () => number = Math.random): WorldSettings {
  const shapes = Object.values(SHAPES);
  const shape = shapes[Math.floor(random() * shapes.length)];
  return { ...DEFAULT_SETTINGS, ...shape, seed: randomSeed(random) };
}

const FIRST =
  'amber ash birch cedar cinder clear cloud copper coral dawn deep dusk ember fallow fern flint frost golden hollow iron ivory lark long moss north ochre pale pine quiet raven red river salt sea silver slate still stone storm summer thorn tidal umber west white wild winter'.split(
    ' ',
  );
const SECOND =
  'bank barrens basin bay bluff bridge cape coast cove crossing dale delta downs falls fen field fjord ford gate glen grove harbour heath highlands hold hollow isle lake march meadow mere moor pass peak plain point reach ridge rise run shore sound spire strand summit vale watch wold'.split(
    ' ',
  );

/** A memorable random seed, such as `ember-coast`. */
export function randomSeed(random: () => number = Math.random): string {
  const pick = (words: string[]) => words[Math.floor(random() * words.length)] ?? 'genesis';
  return `${pick(FIRST)}-${pick(SECOND)}`;
}
