import { SITE_FIELDS } from '@genesis/protocol';
import { NOISE } from './terrain/noise.glsl';

/** Numbers per home sent to the graphics card: x, y, turn, size. */
export const HOME_STRIDE = 4;
/** Homes further apart than this many cells do not look like one village. */
const SPACING = 0.4;

/**
 * Lays out the homes of every place.
 *
 * A home keeps its spot for as long as it stands, and new ones are added at
 * the outside, so villages grow outwards the way real ones do. Spots in the
 * water are passed over.
 */
export function layOutHomes(
  sites: Float32Array,
  isWet: (x: number, y: number) => boolean,
): Float32Array<ArrayBuffer> {
  let total = 0;
  for (let i = 0; i < sites.length; i += SITE_FIELDS) total += homesAt(sites, i);
  const homes = new Float32Array(total * HOME_STRIDE);
  let at = 0;
  for (let i = 0; i < sites.length; i += SITE_FIELDS) {
    const [region = 0, x = 0, y = 0] = sites.subarray(i, i + 3);
    const lean = chance(region, 0) * Math.PI;
    let left = homesAt(sites, i);
    for (let k = 0; left > 0; k++) {
      const turn = k * 2.39996 + lean + (chance(region, k * 3 + 1) - 0.5) * 0.7;
      const reach = SPACING * Math.sqrt(k + 0.35) * (0.9 + 0.25 * chance(region, k * 3 + 2));
      const facing = lean + (chance(region, k * 3 + 3) - 0.5) * 0.9 + (k % 3 === 0 ? 1.57 : 0);
      const size = 0.85 + 0.35 * chance(region, k * 3 + 4);
      const [homeX, homeY] = [x + Math.cos(turn) * reach, y + Math.sin(turn) * reach];
      // Give up on dry ground if there is none to be found.
      if (k < 400 && isWet(homeX, homeY)) continue;
      homes.set([homeX, homeY, facing, size], at);
      at += HOME_STRIDE;
      left -= 1;
    }
  }
  return homes;
}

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

  float alpha = mix(0.62, 0.90, near) * smoothstep(1.1, 0.25, uPixel) * uNatural;
  alpha *= smoothstep(0.25, 0.45, terrain.a);
  outColour = vec4(colour * alpha, alpha);
}`;

export const HOME_VERTEX = /* glsl */ `#version 300 es
in vec2 aCorner;
in vec4 aHome; // x, y, turn, size

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;

out vec2 vLocal;
out float vShown;
flat out float vTurn;
flat out float vSoft; // one pixel, in house lengths
flat out float vLuck;

void main() {
  float scale = 1.0 / uPixel;
  // Larger than life, or they would be specks even at the closest zoom.
  float size = 0.17 * aHome.w;
  vShown = smoothstep(7.0, 14.0, scale);
  vSoft = uPixel / size;
  vLocal = aCorner * 1.75;
  vTurn = aHome.z;
  vLuck = fract(aHome.z * 7.13 + aHome.w * 3.7);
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
out vec4 outColour;

uniform float uNatural;

float box(vec2 p, vec2 half_) {
  vec2 d = abs(p) - half_;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  float c = cos(vTurn);
  float s = sin(vTurn);
  mat2 turned = mat2(c, -s, s, c);
  vec2 body = vec2(0.92, 0.60);
  vec2 p = turned * vLocal;
  // The sun stands in the north-west, so shadows fall to the south-east.
  float shadow = box(turned * (vLocal - vec2(0.30, 0.34)), body);
  float house = box(p, body);

  // A ridge along the middle, with one side of the roof in the light.
  vec2 up = transpose(turned) * vec2(0.0, sign(p.y));
  float lit = 0.5 + 0.5 * dot(up, normalize(vec2(-0.6, -0.8)));
  vec3 thatch = mix(vec3(0.60, 0.45, 0.27), vec3(0.50, 0.34, 0.23), vLuck);
  vec3 colour = thatch * mix(0.62, 1.42, lit);
  colour *= 1.0 - 0.35 * smoothstep(0.07 + vSoft, 0.0, abs(p.y));
  colour *= 1.0 - 0.30 * smoothstep(-0.14, 0.0, house);

  float solid = 1.0 - smoothstep(-0.5 * vSoft, 0.5 * vSoft, house);
  float dark = (1.0 - smoothstep(-0.05, 0.22 + vSoft, shadow)) * 0.45;
  float alpha = max(solid, dark) * vShown * mix(0.35, 1.0, uNatural);
  outColour = vec4(colour * solid * alpha, alpha);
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

void main() {
  float edge = clamp((1.0 - abs(vSide)) * vHalfWidth + 0.5, 0.0, 1.0);
  // A faint path is broken by grass. A road is not.
  float gaps = noised(vec2(vDistance * 2.6, vSide * 0.4)).x * 0.5 + 0.5;
  float whole = smoothstep(gaps * 0.55, gaps * 0.55 + 0.2, vWorn + 0.3);
  float light = texture(uClimate, vCell / uWorld).b;
  vec3 colour = mix(vec3(0.50, 0.42, 0.29), vec3(0.76, 0.67, 0.49), vWorn) * mix(0.74, 1.06, light);
  float shown = smoothstep(1.4, 5.0, (0.5 + vWorn * 2.0) / uPixel);
  float alpha = edge * whole * shown * mix(0.6, 0.95, vWorn) * mix(0.3, 1.0, uNatural);
  outColour = vec4(colour * alpha, alpha);
}`;
