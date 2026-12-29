import { SITE_FIELDS } from '@genesis/protocol';
import { NIGHT } from './terrain/night.glsl';
import { NOISE } from './terrain/noise.glsl';

/** Numbers per building sent to the graphics card: x, y, turn, size, kind, luck. */
export const HOME_STRIDE = 6;
/** Numbers per town: x, y, reach, whether it has walls. */
export const TOWN_STRIDE = 4;
/** Homes further apart than this many cells do not look like one village. */
const SPACING = 0.4;
/** Homes that a place needs before its middle is built in stone and tile. */
const TILED = 14;

/** What the shader draws. The order after `home` is that of `CIVICS`. */
const KIND = { home: 0, tiled: 1, civic: 2 } as const;
/** Where common buildings stand around the green, as turns and distances. */
const PLOTS = [
  { turn: 2.2, far: 0.95, size: 1.15 }, // granary
  { turn: 0, far: 0.98, size: 1.7 }, // market hall
  { turn: 4.3, far: 0.72, size: 0.8 }, // wells
  { turn: 0, far: 0, size: 2.1 }, // temple
] as const;
const WALLS = 4;

/**
 * Lays out the buildings of every place.
 *
 * A home keeps its spot for as long as it stands, and new ones are added at
 * the outside, so villages grow outwards the way real ones do. The middle is
 * kept free as a green, where a town later puts what everybody uses. Spots in
 * the water are passed over.
 */
export function layOutHomes(
  sites: Float32Array,
  isWet: (x: number, y: number) => boolean,
): Float32Array<ArrayBuffer> {
  let total = 0;
  for (let i = 0; i < sites.length; i += SITE_FIELDS) {
    total += homesAt(sites, i);
    PLOTS.forEach((_, civic) => {
      if (stands(sites, i, civic)) total += 1;
    });
  }
  const homes = new Float32Array(total * HOME_STRIDE);
  let at = 0;
  for (let i = 0; i < sites.length; i += SITE_FIELDS) {
    const [region = 0, x = 0, y = 0] = sites.subarray(i, i + 3);
    const lean = chance(region, 0) * Math.PI;
    const plots = PLOTS.map(({ turn, far }) => [
      x + Math.cos(lean + turn) * far,
      y + Math.sin(lean + turn) * far,
    ]);
    const count = homesAt(sites, i);
    let left = count;
    for (let k = 0; left > 0; k++) {
      const turn = k * 2.39996 + lean + (chance(region, k * 3 + 1) - 0.5) * 0.7;
      const reach = SPACING * Math.sqrt(k + 0.35) * (0.9 + 0.25 * chance(region, k * 3 + 2));
      const facing = lean + (chance(region, k * 3 + 3) - 0.5) * 0.9 + (k % 3 === 0 ? 1.57 : 0);
      const size = 0.85 + 0.35 * chance(region, k * 3 + 4);
      const [homeX, homeY] = [x + Math.cos(turn) * reach, y + Math.sin(turn) * reach];
      const isTaken = plots.some(
        ([px = 0, py = 0], p) => Math.hypot(homeX - px, homeY - py) < (PLOTS[p]?.size ?? 0) * 0.24,
      );
      // Give up on dry ground if there is none to be found.
      if (k < 400 && (isTaken || isWet(homeX, homeY))) continue;
      const kind = count >= TILED && count - left < count * 0.45 ? KIND.tiled : KIND.home;
      homes.set([homeX, homeY, facing, size, kind, chance(region, k * 3 + 5)], at);
      at += HOME_STRIDE;
      left -= 1;
    }
    PLOTS.forEach(({ size }, civic) => {
      if (!stands(sites, i, civic)) return;
      const [px = 0, py = 0] = plots[civic] ?? [];
      homes.set([px, py, lean, size, KIND.civic + civic, chance(region, civic)], at);
      at += HOME_STRIDE;
    });
  }
  return homes;
}

/** The ground that villages and towns stand on, and the walls around some. */
export function layOutTowns(sites: Float32Array): Float32Array<ArrayBuffer> {
  const towns: number[] = [];
  for (let i = 0; i < sites.length; i += SITE_FIELDS) {
    const homes = homesAt(sites, i);
    if (homes < 4) continue;
    const reach = SPACING * Math.sqrt(homes + 6) * 1.06 + 0.35;
    towns.push(sites[i + 1] ?? 0, sites[i + 2] ?? 0, reach, stands(sites, i, WALLS) ? 1 : 0);
  }
  return new Float32Array(towns);
}

const stands = (sites: Float32Array, i: number, civic: number) =>
  ((sites[i + 10] ?? 0) & (1 << civic)) !== 0;

const homesAt = (sites: Float32Array, i: number) => Math.floor((sites[i + 4] ?? 0) + 0.35);

/** A number from 0 to 1 that depends only on the place and `salt`. */
function chance(region: number, salt: number): number {
  let h = Math.imul(region + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
}

/**
 * Fields are one rectangle per village. The fragment shader divides it into
 * plots, so a thousand villages cost a thousand small rectangles.
 */
export const FIELD_VERTEX = /* glsl */ `#version 300 es
in vec2 aCorner;
in vec4 aPlace; // region, x, y, people
in vec4 aWork;  // homes, plots, plots sown, growth

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;

out vec2 vCell;
out vec2 vFrom;
flat out float vRegion;
flat out float vReach;
flat out vec2 vCrop; // share sown, growth

void main() {
  vReach = 0.105 * sqrt(aWork.y);
  vRegion = aPlace.x;
  vCrop = vec2(aWork.z / max(aWork.y, 1.0), aWork.w);
  vFrom = aCorner * (vReach * 1.25 + 0.3);
  vCell = aPlace.yz + vFrom;
  vec2 clip = (vCell - uCentre) / uHalfView;
  float shown = step(1.0, aWork.y);
  gl_Position = vec4(clip.x * shown, -clip.y * shown, 0.0, 1.0);
}`;

export const FIELD_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vCell;
in vec2 vFrom;
flat in float vRegion;
flat in float vReach;
flat in vec2 vCrop;
out vec4 outColour;

uniform sampler2D uTerrain;
uniform sampler2D uClimate;
uniform sampler2D uWeather;
uniform vec2 uWorld;
uniform float uPixel;
uniform float uNatural;

${NOISE}
${NIGHT}

// Width of a holding, in cells.
const float HOLDING = 1.15;

void main() {
  vec2 uv = vCell / uWorld;
  vec4 terrain = texture(uTerrain, uv);
  if (terrain.a < 0.25) discard;
  vec3 bend = noised(vCell * 0.9 + vRegion);
  // Land is divided into holdings, each ploughed in its own direction.
  vec2 from = vFrom + bend.yz * 0.06;
  vec3 nearest = vec3(1e3);
  float second = 1e3;
  vec2 tile = floor(from / HOLDING);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 at = tile + vec2(x, y);
      vec2 seed = vec2(hash21(at + vRegion), hash21(at * 1.3 + vRegion + 5.0));
      vec2 centre = (at + 0.15 + 0.7 * seed) * HOLDING;
      float d = distance(from, centre);
      if (d < nearest.z) {
        second = nearest.z;
        nearest = vec3(centre, d);
      } else {
        second = min(second, d);
      }
    }
  }
  float own = hash21(nearest.xy * 3.1 + vRegion);
  float turn = (hash21(vec2(vRegion, 3.0)) + 0.35 * own) * 3.1416;
  mat2 turned = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  vec2 size = vec2(0.80, 0.24 + 0.12 * own);
  vec2 p = turned * (from - nearest.xy) / size + 0.5;
  vec2 plot = floor(p);
  vec2 within = p - plot;
  vec2 middle = nearest.xy + transpose(turned) * ((plot + 0.5 - 0.5) * size);
  float luck = hash21(plot * 1.9 + own * 91.0);
  float other = hash21(plot * 1.7 + 9.0 + own * 57.0);

  // The nearest plots are cleared first, and steep ground is left alone.
  float far = length(middle) / max(vReach, 0.01);
  float steep = length(texture(uTerrain, (vCell - vFrom + middle) / uWorld).gb);
  float cleared = step(far, 0.72 + 0.42 * luck) * step(steep, 1.5 + luck);
  if (cleared < 0.5) discard;

  // Bare earth, then green shoots, then gold.
  vec3 earth = mix(vec3(0.42, 0.33, 0.23), vec3(0.50, 0.42, 0.29), luck);
  vec3 fallow = mix(vec3(0.49, 0.50, 0.29), vec3(0.42, 0.47, 0.26), luck);
  vec3 shoots = mix(vec3(0.36, 0.52, 0.22), vec3(0.45, 0.58, 0.26), luck);
  vec3 ripe = mix(vec3(0.80, 0.65, 0.28), vec3(0.87, 0.74, 0.40), luck);
  float growth = clamp(vCrop.y * 1.1 + (other - 0.5) * 0.12, 0.0, 1.1);
  vec3 crop = mix(earth, shoots, smoothstep(0.04, 0.34, growth));
  crop = mix(crop, ripe, smoothstep(0.62, 0.98, growth));
  float sown = step(other, vCrop.x);
  vec3 colour = mix(mix(fallow, earth, step(0.55, luck)), crop, sown);

  float near = smoothstep(0.11, 0.03, uPixel);
  float rows = sin(within.y * 44.0 + luck * 6.0);
  colour *= 1.0 + 0.09 * near * rows * sown;
  colour *= 1.0 + 0.10 * noised(vCell * 7.0).x * near;

  // Hedges and tracks between plots.
  vec2 edge = min(within, 1.0 - within) * size;
  float border = min(min(edge.x, edge.y), (second - nearest.z) * 0.5);
  float line = 1.0 - smoothstep(0.012, 0.012 + max(uPixel, 0.008), border);
  colour = mix(colour, vec3(0.25, 0.29, 0.17), line * 0.7 * smoothstep(0.16, 0.05, uPixel));

  vec4 climate = texture(uClimate, uv);
  vec4 weather = texture(uWeather, uv);
  colour *= mix(0.70, 1.08, climate.b);
  float now = climate.r * 80.0 - 40.0 + (weather.a - 0.5) * 80.0;
  colour = mix(colour, vec3(0.80, 0.84, 0.88), weather.r * smoothstep(8.0, -1.0, now) * 0.85);

  colour = moonlit(colour);
  float alpha = mix(0.62, 0.90, near) * smoothstep(1.1, 0.25, uPixel) * uNatural;
  alpha *= smoothstep(0.25, 0.45, terrain.a);
  outColour = vec4(colour * alpha, alpha);
}`;

export const TOWN_VERTEX = /* glsl */ `#version 300 es
in vec2 aCorner;
in vec4 aTown; // x, y, reach, walls

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;

out vec2 vFrom;
out vec2 vCell;
flat out float vReach;
flat out float vWalls;
flat out float vShown;

void main() {
  vShown = smoothstep(5.0, 12.0, 1.0 / uPixel);
  vReach = aTown.z;
  vWalls = aTown.w;
  vFrom = aCorner * (aTown.z + 0.6);
  vCell = aTown.xy + vFrom;
  vec2 clip = (vCell - uCentre) / uHalfView;
  float seen = step(0.01, vShown);
  gl_Position = vec4(clip.x * seen, -clip.y * seen, 0.0, 1.0);
}`;

export const TOWN_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vFrom;
in vec2 vCell;
flat in float vReach;
flat in float vWalls;
flat in float vShown;
out vec4 outColour;

uniform sampler2D uTerrain;
uniform sampler2D uClimate;
uniform vec2 uWorld;
uniform float uPixel;
uniform float uTime;
uniform float uNatural;

${NOISE}
${NIGHT}

const float TAU = 6.28318;

void main() {
  vec2 uv = vCell / uWorld;
  float land = smoothstep(0.25, 0.45, texture(uTerrain, uv).a);
  if (land <= 0.0) discard;
  float light = texture(uClimate, uv).b;
  float far = length(vFrom);
  float turn = atan(vFrom.y, vFrom.x);
  float rough = noised(vCell * 1.7).x * 0.5 + noised(vCell * 5.0).x * 0.2;

  // Ground that feet have worn bare, thinning out towards the edge.
  float edge = vReach * (0.86 + 0.16 * rough) + 0.12 * vWalls;
  float worn = 1.0 - smoothstep(edge - 0.45, edge + 0.05, far);
  vec3 ground = mix(vec3(0.47, 0.40, 0.29), vec3(0.58, 0.51, 0.39), 0.5 + 0.5 * rough);
  // Lanes lead in from all sides, and one goes round.
  float bend = rough * 0.16;
  float spokes = abs(sin((turn + bend + vReach) * 2.5)) * far / 2.5;
  float ring = abs(far - vReach * 0.56 + bend);
  float lane = 1.0 - smoothstep(0.03, 0.08 + uPixel, min(spokes, ring));
  ground = mix(ground, vec3(0.70, 0.63, 0.50), lane * 0.55);
  // A green in the middle.
  ground = mix(ground, vec3(0.66, 0.60, 0.48), 1.0 - smoothstep(0.35, 0.5, far));
  float alpha = worn * mix(0.50, 0.78, smoothstep(1.4, 3.0, vReach));
  vec3 colour = ground * mix(0.72, 1.06, light);

  float torches = 0.0;
  if (vWalls > 0.5) {
    float soft = uPixel;
    // Straight stretches between towers, rather than a perfect circle.
    float sides = floor(vReach * 3.4 + 5.0);
    float step_ = TAU / sides;
    float at = mod(turn, step_) - 0.5 * step_;
    float line = far * cos(at) - vReach * cos(0.5 * step_);
    float along = far * sin(at);
    float gate = step(0.5, mod(floor(mod(turn + TAU, TAU) / step_), floor(sides / 3.0)))
      + smoothstep(0.10, 0.10 + soft, abs(along));
    float wall = (1.0 - smoothstep(0.055, 0.055 + soft, abs(line))) * min(gate, 1.0);
    float corner = (floor(turn / step_ + 0.5)) * step_;
    vec2 tower = vFrom - vReach * vec2(cos(corner), sin(corner));
    float keep = 1.0 - smoothstep(0.125, 0.125 + soft, length(tower));
    // The sun stands in the north-west.
    vec2 off = vFrom - vec2(0.10, 0.11);
    float farOff = length(off);
    float atOff = mod(atan(off.y, off.x), step_) - 0.5 * step_;
    float shade = 1.0 - smoothstep(0.02, 0.14, abs(farOff * cos(atOff) - vReach * cos(0.5 * step_)));
    colour = mix(colour, vec3(0.05, 0.05, 0.07), shade * 0.45);
    alpha = max(alpha, shade * 0.45);
    float lit = 0.75 + 0.35 * dot(normalize(vFrom + 1e-4), normalize(vec2(-0.6, -0.8))) * sign(line);
    vec3 stone = vec3(0.70, 0.67, 0.61) * lit;
    colour = mix(colour, stone, wall);
    colour = mix(colour, vec3(0.80, 0.77, 0.70) * (0.8 - 1.8 * dot(tower, vec2(0.6, 0.8))), keep);
    alpha = max(alpha, max(wall, keep));
    // Every other tower keeps a torch burning.
    float burns = step(0.5, mod(floor(turn / step_ + 0.5) + sides, 2.0));
    torches = burns * exp(-dot(tower, tower) * 26.0) * (0.85 + 0.15 * sin(uTime * 7.0 + corner * 9.0));
  }
  colour = moonlit(colour);
  // Light spills into the lanes from the houses along them.
  float lamps = uNight * uNatural * worn * (1.0 - smoothstep(0.2, 1.0, far / vReach));
  colour += vec3(0.95, 0.52, 0.18) * 0.20 * lamps;
  colour = mix(colour, vec3(1.0, 0.62, 0.22), torches * uNight * uNatural);
  alpha = max(alpha, torches * uNight * uNatural * 0.8);
  alpha *= vShown * land * mix(0.3, 1.0, uNatural);
  outColour = vec4(colour * alpha, alpha);
}`;

export const HOME_VERTEX = /* glsl */ `#version 300 es
in vec2 aCorner;
in vec4 aHome; // x, y, turn, size
in vec2 aKind; // what it is, luck

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;

out vec2 vLocal;
out float vShown;
flat out float vTurn;
flat out float vSoft; // one pixel, in house lengths
flat out float vLuck;
flat out float vKind;

void main() {
  float scale = 1.0 / uPixel;
  // Larger than life, or they would be specks even at the closest zoom.
  float size = 0.17 * aHome.w;
  vShown = smoothstep(7.0, 14.0, scale * max(1.0, aHome.w * 0.8));
  vSoft = uPixel / size;
  vLocal = aCorner * 1.75;
  vTurn = aHome.z;
  vKind = aKind.x;
  vLuck = aKind.y;
  vec2 clip = (aHome.xy + vLocal * size - uCentre) / uHalfView;
  float seen = step(0.01, vShown);
  gl_Position = vec4(clip.x * seen, -clip.y * seen, 0.0, 1.0);
}`;

export const HOME_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vLocal;
in float vShown;
flat in float vTurn;
flat in float vSoft;
flat in float vLuck;
flat in float vKind;
out vec4 outColour;

uniform float uNatural;
uniform float uTime;

${NIGHT}

const vec2 SUN = vec2(-0.6, -0.8);

float box(vec2 p, vec2 half_) {
  vec2 d = abs(p) - half_;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

/** Outline of each kind of building. */
float outline(vec2 p) {
  if (vKind < 1.5) return box(p, vec2(0.92, 0.60));
  // Three round stores in a row.
  if (vKind < 2.5) return min(length(p - vec2(-0.62, 0.0)), min(length(p), length(p - vec2(0.62, 0.0)))) - 0.36;
  if (vKind < 3.5) return box(p, vec2(1.02, 0.42));
  if (vKind < 4.5) return length(p) - 0.62;
  return box(p, vec2(1.0, 0.74));
}

/** How lit a slope is that falls away in a direction of the building's own. */
float slope(mat2 turned, vec2 way) {
  return 0.5 + 0.5 * dot(transpose(turned) * way, SUN);
}

/** Light that falls on the ground outside, from windows and open doors. */
float glow(vec2 p, float shape) {
  // Stores are dark, wells too, and in some homes everybody is asleep.
  if (vKind < 1.5) {
    if (vLuck > 0.78) return 0.0;
    float side = p.y < 0.0 ? -1.0 : 1.0;
    // A door on one side, and a smaller window on the other.
    vec2 from = p - vec2(vLuck * 1.1 - 0.45, side * 0.62);
    float flicker = 0.92 + 0.08 * sin(uTime * (2.0 + vLuck * 3.0) + vLuck * 40.0);
    return (side > 0.0 ? 1.0 : 0.6) * flicker * exp(-dot(from, from) * 5.5);
  }
  if (vKind < 2.5 || (vKind > 3.5 && vKind < 4.5)) return 0.0;
  // Lanterns all along the market hall, and fires in front of the temple.
  return 0.85 * exp(-max(shape, 0.0) * 4.0);
}

void main() {
  float c = cos(vTurn);
  float s = sin(vTurn);
  mat2 turned = mat2(c, -s, s, c);
  vec2 p = turned * vLocal;
  // Shadows fall to the south-east.
  float shadow = outline(turned * (vLocal - vec2(0.30, 0.34)));
  float shape = outline(p);
  vec3 colour;

  if (vKind < 1.5) {
    // A ridge along the middle, with one side of the roof in the light.
    vec3 roof = vKind < 0.5
      ? mix(vec3(0.60, 0.45, 0.27), vec3(0.50, 0.34, 0.23), vLuck)
      : mix(vec3(0.66, 0.32, 0.20), vec3(0.54, 0.38, 0.32), vLuck);
    colour = roof * mix(0.62, 1.42, slope(turned, vec2(0.0, sign(p.y))));
    colour *= 1.0 - 0.35 * smoothstep(0.07 + vSoft, 0.0, abs(p.y));
  } else if (vKind < 2.5) {
    vec2 q = p - vec2(clamp(floor(p.x / 0.62 + 0.5), -1.0, 1.0) * 0.62, 0.0);
    colour = vec3(0.74, 0.60, 0.36) * mix(0.62, 1.32, slope(turned, normalize(q + 1e-4)));
    colour = mix(vec3(0.86, 0.76, 0.52), colour, smoothstep(0.02, 0.12, length(q)));
  } else if (vKind < 3.5) {
    // A long roof on posts, in stripes of cloth.
    float stripe = step(0.5, fract(p.x * 2.4));
    colour = mix(vec3(0.80, 0.72, 0.56), vec3(0.25, 0.52, 0.47), stripe);
    colour *= mix(0.72, 1.25, slope(turned, vec2(0.0, sign(p.y))));
  } else if (vKind < 4.5) {
    float far = length(p);
    colour = mix(vec3(0.24, 0.46, 0.58), vec3(0.74, 0.72, 0.67), smoothstep(0.34, 0.40, far));
    colour *= mix(0.8, 1.15, slope(turned, normalize(p + 1e-4)));
  } else {
    // Steps, a row of columns, and a pale roof.
    float inner = box(p, vec2(0.80, 0.54));
    float columns = smoothstep(0.10, 0.06, abs(fract(p.x * 4.0 + 0.5) - 0.5));
    vec3 steps_ = mix(vec3(0.62, 0.60, 0.56), vec3(0.86, 0.84, 0.78), columns);
    vec3 roof = vec3(0.90, 0.87, 0.79) * mix(0.70, 1.12, slope(turned, vec2(0.0, sign(p.y))));
    roof *= 1.0 - 0.25 * smoothstep(0.05 + vSoft, 0.0, abs(p.y));
    colour = mix(roof, steps_, smoothstep(0.0, vSoft, inner));
  }
  colour *= 1.0 - 0.30 * smoothstep(-0.14, 0.0, shape);

  float solid = 1.0 - smoothstep(-0.5 * vSoft, 0.5 * vSoft, shape);
  float dark = (1.0 - smoothstep(-0.05, 0.22 + vSoft, shadow)) * 0.45;
  float alpha = max(solid, dark) * vShown * mix(0.35, 1.0, uNatural);
  vec3 seen = moonlit(colour) * solid * alpha;
  float night = uNight * uNatural;
  if (night > 0.0) {
    float spill = glow(p, shape) * night * vShown;
    // A bright edge where the light comes out, and a pool of it on the ground.
    float source = smoothstep(0.16 + vSoft, 0.0, abs(shape + 0.04)) * smoothstep(0.35, 0.8, spill);
    seen += vec3(1.0, 0.58, 0.20) * spill * mix(1.0, 0.25, solid) * 0.75;
    seen += vec3(1.0, 0.82, 0.48) * source * 0.8;
  }
  outColour = vec4(seen, alpha);
}`;

export const ROAD_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aNormal;
in float aSide;
in float aDischarge; // how worn the road is, from 0 to 1
in float aDistance;

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;

out vec2 vCell;
out float vSide;
out float vHalfWidth;
out float vWorn;
out float vDistance;

void main() {
  float scale = 1.0 / uPixel;
  float halfWidth = max((0.016 + 0.05 * aDischarge) * scale, 0.5 + 0.7 * aDischarge);
  vHalfWidth = halfWidth;
  vSide = aSide * (halfWidth + 1.0) / halfWidth;
  vWorn = aDischarge;
  vDistance = aDistance;
  vCell = aPosition + aNormal * aSide * (halfWidth + 1.0) * uPixel;
  vec2 clip = (vCell - uCentre) / uHalfView;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const ROAD_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vCell;
in float vSide;
in float vHalfWidth;
in float vWorn;
in float vDistance;
out vec4 outColour;

uniform sampler2D uClimate;
uniform vec2 uWorld;
uniform float uPixel;
uniform float uNatural;

${NOISE}
${NIGHT}

void main() {
  float edge = clamp((1.0 - abs(vSide)) * vHalfWidth + 0.5, 0.0, 1.0);
  // A faint path is broken by grass. A road is not.
  float gaps = noised(vec2(vDistance * 2.6, vSide * 0.4)).x * 0.5 + 0.5;
  float whole = smoothstep(gaps * 0.55, gaps * 0.55 + 0.2, vWorn + 0.3);
  float light = texture(uClimate, vCell / uWorld).b;
  vec3 colour = mix(vec3(0.50, 0.42, 0.29), vec3(0.76, 0.67, 0.49), vWorn) * mix(0.74, 1.06, light);
  colour = moonlit(colour);
  float shown = smoothstep(1.4, 5.0, (0.5 + vWorn * 2.0) / uPixel);
  float alpha = edge * whole * shown * mix(0.6, 0.95, vWorn) * mix(0.3, 1.0, uNatural);
  outColour = vec4(colour * alpha, alpha);
}`;
