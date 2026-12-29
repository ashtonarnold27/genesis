/**
 * Map layers and their colours. The shader and the on-screen legend both read
 * these tables, so they cannot disagree.
 */

export type LayerId =
  | 'terrain'
  | 'elevation'
  | 'temperature'
  | 'rainfall'
  | 'biomes'
  | 'plates'
  | 'food'
  | 'fields'
  | 'people'
  | 'trade'
  | 'realms'
  | 'tongues';

export type Rgb = readonly [number, number, number];

export interface RampStop {
  value: number;
  colour: Rgb;
}

export interface Layer {
  id: LayerId;
  name: string;
  unit?: string;
  /** Present on layers that colour a measured quantity. */
  ramp?: readonly RampStop[];
}

const hex = (code: string): Rgb => [
  Number.parseInt(code.slice(1, 3), 16),
  Number.parseInt(code.slice(3, 5), 16),
  Number.parseInt(code.slice(5, 7), 16),
];

const ramp = (...stops: [number, string][]): RampStop[] =>
  stops.map(([value, code]) => ({ value, colour: hex(code) }));

// Each ramp changes steadily in lightness, or diverges between blue and orange,
// so it stays readable with every common form of colour blindness.
export const LAYERS: readonly Layer[] = [
  { id: 'terrain', name: 'Terrain' },
  {
    id: 'elevation',
    name: 'Elevation',
    unit: 'm',
    ramp: ramp(
      [0, '#1f3b4d'],
      [300, '#2f6268'],
      [900, '#5c8a6f'],
      [1800, '#a9a86b'],
      [3000, '#dcc894'],
      [4800, '#fbf6e9'],
    ),
  },
  {
    id: 'temperature',
    name: 'Temperature',
    unit: '°C',
    ramp: ramp(
      [-25, '#274b8f'],
      [-10, '#5b8fc7'],
      [3, '#c3d5e0'],
      [12, '#efe3cb'],
      [21, '#e2a05c'],
      [30, '#a8481f'],
    ),
  },
  {
    id: 'rainfall',
    name: 'Rainfall',
    unit: 'mm/yr',
    ramp: ramp(
      [0, '#e6d3a8'],
      [300, '#c2c49a'],
      [800, '#79a893'],
      [1500, '#3f7f92'],
      [2500, '#27558a'],
      [4000, '#1f2f66'],
    ),
  },
  { id: 'biomes', name: 'Biomes' },
  { id: 'plates', name: 'Plates' },
  {
    id: 'food',
    name: 'Wild food',
    unit: '%',
    ramp: ramp([0, '#3b2f2f'], [20, '#6d5a45'], [45, '#8f8f57'], [70, '#7fb069'], [100, '#cdeeb0']),
  },
  {
    id: 'fields',
    name: 'Farmland',
    unit: 'plots per region',
    ramp: ramp(
      [0, '#22272b'],
      [60, '#4d4a2e'],
      [300, '#8d7a35'],
      [800, '#cfae4f'],
      [1500, '#fbe9a6'],
    ),
  },
  {
    id: 'people',
    name: 'Population',
    unit: 'per 100 km²',
    ramp: ramp([0, '#1c242e'], [1, '#4a3b33'], [4, '#9a6234'], [9, '#e39b45'], [18, '#ffe6b0']),
  },
  {
    id: 'trade',
    name: 'Trade',
    unit: 'days of food',
    ramp: ramp(
      [0, '#1a2228'],
      [200, '#23474a'],
      [1000, '#2f7f78'],
      [2500, '#69bfa9'],
      [5000, '#d8f6e6'],
    ),
  },
  { id: 'realms', name: 'Realms' },
  { id: 'tongues', name: 'Languages' },
];

/** Colour of a ramp at a value, as the shader computes it. */
export function rampColour(stops: readonly RampStop[], value: number): Rgb {
  let previous = stops[0];
  if (!previous) return [0, 0, 0];
  for (const stop of stops) {
    if (value <= stop.value) {
      const span = stop.value - previous.value;
      const t = span > 0 ? Math.max(0, (value - previous.value) / span) : 0;
      const [a, b] = [previous.colour, stop.colour];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
    previous = stop;
  }
  return previous.colour;
}

/** Writes a ramp as a GLSL function of one value. */
export function rampToGlsl(name: string, stops: readonly RampStop[]): string {
  const vec = (c: Rgb) => `vec3(${c.map((v) => (v / 255).toFixed(4)).join(', ')})`;
  const [first, ...rest] = stops;
  if (!first) throw new Error(`The ramp ${name} has no stops`);
  let from = first.value;
  const lines = rest.map((stop) => {
    const line = `  c = mix(c, ${vec(stop.colour)}, clamp((v - ${from.toFixed(2)}) / ${(stop.value - from).toFixed(2)}, 0.0, 1.0));`;
    from = stop.value;
    return line;
  });
  return `vec3 ${name}(float v) {\n  vec3 c = ${vec(first.colour)};\n${lines.join('\n')}\n  return c;\n}`;
}

/** Natural ground colour and tree cover (0 to 1) for each biome. */
export const GROUND: readonly { colour: Rgb; trees: number }[] = [
  { colour: hex('#8c8463'), trees: 0 }, // Ocean: sand, seen only at the waterline
  { colour: hex('#7d7a5a'), trees: 0 }, // Lake
  { colour: hex('#d5dde2'), trees: 0 }, // Ice sheet
  { colour: hex('#7e7b62'), trees: 0.02 }, // Tundra
  { colour: hex('#3f5644'), trees: 0.85 }, // Boreal forest
  { colour: hex('#51703f'), trees: 0.8 }, // Temperate forest
  { colour: hex('#365c40'), trees: 1 }, // Temperate rainforest
  { colour: hex('#7d8553'), trees: 0.08 }, // Grassland
  { colour: hex('#857c5a'), trees: 0.24 }, // Shrubland
  { colour: hex('#968a72'), trees: 0.02 }, // Cold desert
  { colour: hex('#ab9168'), trees: 0 }, // Hot desert
  { colour: hex('#8f8650'), trees: 0.2 }, // Savanna
  { colour: hex('#567638'), trees: 0.75 }, // Tropical forest
  { colour: hex('#2c5732'), trees: 1 }, // Tropical rainforest
  { colour: hex('#7a736a'), trees: 0 }, // Alpine rock
  { colour: hex('#526a4e'), trees: 0.4 }, // Wetland
];

/** Clearer, more separated colours for the biome layer. */
export const BIOME_COLOURS: readonly Rgb[] = [
  hex('#16303f'),
  hex('#2f6c84'),
  hex('#e8eef1'),
  hex('#a7a58f'),
  hex('#3d6a63'),
  hex('#5f8f4e'),
  hex('#2f7a5b'),
  hex('#b9c06a'),
  hex('#b5985a'),
  hex('#b9a892'),
  hex('#e6c07b'),
  hex('#d2b13e'),
  hex('#84a83a'),
  hex('#22683a'),
  hex('#857b78'),
  hex('#5b8a8c'),
];

const PLATE_COLOURS: readonly Rgb[] = [
  hex('#6f8fb0'),
  hex('#c49a6c'),
  hex('#7fa88b'),
  hex('#b07f92'),
  hex('#a9a86b'),
  hex('#6b7fa6'),
  hex('#c9b79a'),
  hex('#5f9a9a'),
];

/** Colour of a plate. Shades shift after each round so that none repeat. */
export function plateColour(plate: number): Rgb {
  const base = PLATE_COLOURS[plate % PLATE_COLOURS.length] ?? [128, 128, 128];
  const shade = 1 - 0.22 * (Math.floor(plate / PLATE_COLOURS.length) % 4);
  return [base[0] * shade, base[1] * shade, base[2] * shade];
}
