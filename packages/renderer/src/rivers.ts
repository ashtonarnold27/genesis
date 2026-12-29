import { NIGHT } from './terrain/night.glsl';
import { NOISE } from './terrain/noise.glsl';

/** Values per vertex: x, y, normal x, normal y, side, discharge, distance. */
export const RIVER_STRIDE = 7;
const STEPS = 3;

export interface Ribbon {
  vertices: Float32Array<ArrayBuffer>;
  indices: Uint32Array<ArrayBuffer>;
}

/**
 * Builds ribbons that follow smooth curves through river points.
 *
 * Width is left to the vertex shader, which knows the zoom. A river can then
 * stay visible from afar and reach its real width up close.
 */
export function buildRibbons(points: Float32Array, lengths: Uint32Array): Ribbon {
  let samples = 0;
  let segments = 0;
  for (const length of lengths) {
    if (length < 2) continue;
    samples += (length - 1) * STEPS + 1;
    segments += (length - 1) * STEPS;
  }
  const vertices = new Float32Array(samples * 2 * RIVER_STRIDE);
  const indices = new Uint32Array(segments * 6);

  let vertex = 0;
  let index = 0;
  let start = 0;
  for (const length of lengths) {
    const at = (i: number, axis: number) =>
      points[(start + Math.min(length - 1, Math.max(0, i))) * 3 + axis] ?? 0;
    const count = length < 2 ? 0 : (length - 1) * STEPS + 1;
    let travelled = 0;
    let lastX = at(0, 0);
    let lastY = at(0, 1);
    for (let sample = 0; sample < count; sample++) {
      const i = Math.min(length - 2, Math.floor(sample / STEPS));
      const t = sample / STEPS - i;
      const [x, dx] = catmullRom(at(i - 1, 0), at(i, 0), at(i + 1, 0), at(i + 2, 0), t);
      const [y, dy] = catmullRom(at(i - 1, 1), at(i, 1), at(i + 1, 1), at(i + 2, 1), t);
      const size = Math.hypot(dx, dy) || 1;
      travelled += Math.hypot(x - lastX, y - lastY);
      lastX = x;
      lastY = y;
      const discharge = at(i, 2) + (at(i + 1, 2) - at(i, 2)) * t;
      for (const side of [-1, 1]) {
        vertices.set(
          [x, y, -dy / size, dx / size, side, discharge, travelled],
          vertex * RIVER_STRIDE,
        );
        vertex += 1;
      }
      if (sample > 0) {
        const v = vertex - 4;
        indices.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], index);
        index += 6;
      }
    }
    start += length;
  }
  return { vertices, indices };
}

/** Position and tangent of a curve that passes through `b` and `c`. */
function catmullRom(a: number, b: number, c: number, d: number, t: number): [number, number] {
  const k1 = (c - a) / 2;
  const k2 = a - 2.5 * b + 2 * c - d / 2;
  const k3 = (d - a) / 2 + 1.5 * (b - c);
  return [b + t * (k1 + t * (k2 + t * k3)), k1 + t * (2 * k2 + 3 * t * k3)];
}

export const RIVER_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aNormal;
in float aSide;
in float aDischarge;
in float aDistance;

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;
uniform float uHighlight;

out vec2 vCell;
out float vSide;
out float vHalfWidth; // in pixels
out float vAlpha;
out float vDistance;

void main() {
  float flow = sqrt(aDischarge);
  float scale = 1.0 / uPixel;
  // True width up close, a readable minimum from afar.
  float natural = 0.0095 * flow * scale;
  float least = 0.42 + 0.021 * flow;
  float halfWidth = max(natural, least);
  // Small rivers appear as you approach.
  vAlpha = smoothstep(3.0, 15.0, flow * (0.42 + scale * 0.62));
  if (uHighlight > 0.5) {
    halfWidth = max(halfWidth + 1.0, 1.7);
    vAlpha = 1.0;
  }
  vHalfWidth = halfWidth;
  vSide = aSide * (halfWidth + 1.0) / halfWidth; // One pixel spare for soft edges.
  vDistance = aDistance;
  vCell = aPosition + aNormal * aSide * (halfWidth + 1.0) * uPixel;
  vec2 clip = (vCell - uCentre) / uHalfView;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const RIVER_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vCell;
in float vSide;
in float vHalfWidth;
in float vAlpha;
in float vDistance;
out vec4 outColour;

uniform sampler2D uClimate;
uniform sampler2D uWeather;
uniform vec2 uWorld;
uniform float uPixel;
uniform float uTime;
uniform float uHighlight;
uniform float uDust;
uniform float uNatural; // 1 on the terrain layer, 0 on data layers

${NOISE}
${NIGHT}

void main() {
  float edge = clamp((1.0 - abs(vSide)) * vHalfWidth + 0.5, 0.0, 1.0);
  if (uHighlight > 0.5) {
    float dash = 0.62 + 0.38 * sin(vDistance * 1.1 / max(uPixel * 3.0, 0.35) - uTime * 5.0);
    float alpha = edge * dash * 0.92;
    outColour = vec4(vec3(0.941, 0.702, 0.353) * alpha, alpha);
    return;
  }
  vec2 uv = vCell / uWorld;
  vec4 climate = texture(uClimate, uv);
  float now = climate.r * 80.0 - 40.0 + (texture(uWeather, uv).a - 0.5) * 80.0;
  float middle = 1.0 - vSide * vSide;
  vec3 colour = mix(vec3(0.27, 0.47, 0.50), vec3(0.13, 0.33, 0.42), clamp(middle * vHalfWidth * 0.3, 0.0, 1.0));
  float near = smoothstep(0.12, 0.03, uPixel);
  if (near > 0.0) {
    // Ripples travel with the current.
    vec2 along = vec2(vDistance * 5.0 - uTime * 1.5, vSide * 2.2);
    colour += near * 0.045 * noised(along).x;
  }
  colour *= mix(0.72, 1.06, climate.b);
  colour = mix(colour, vec3(0.74, 0.81, 0.86), smoothstep(-3.0, -9.0, now) * 0.75);
  colour = mix(vec3(0.17, 0.28, 0.36), colour, uNatural);
  colour = mix(colour, dot(colour, vec3(0.3, 0.6, 0.1)) * vec3(0.84, 0.74, 0.65), uDust * 0.6);
  colour = moonlit(colour);
  float alpha = edge * vAlpha * mix(0.45, 0.94, uNatural);
  outColour = vec4(colour * alpha, alpha);
}`;
