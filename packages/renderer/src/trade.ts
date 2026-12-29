import { LANE_FIELDS, type RoadMap } from '@genesis/protocol';

/** Trade fainter than this, in days of food, is a single trip. */
const LEAST = 12;

/**
 * Picks the roads and sea lanes that goods travel on, with the worth of the goods in place
 * of how worn the road is.
 */
export function tradeRoutes({ points, lengths, freight, lanes }: RoadMap): {
  points: Float32Array<ArrayBuffer>;
  lengths: Uint32Array<ArrayBuffer>;
} {
  const kept: number[] = [];
  const sizes: number[] = [];
  let start = 0;
  lengths.forEach((length, road) => {
    const worth = freight[road] ?? 0;
    if (worth >= LEAST) {
      sizes.push(length);
      for (let i = start; i < start + length; i++) {
        kept.push(points[i * 3] ?? 0, points[i * 3 + 1] ?? 0, worth);
      }
    }
    start += length;
  });
  for (let i = 0; i < lanes.length; i += LANE_FIELDS) {
    const [ax = 0, ay = 0, bx = 0, by = 0, , worth = 0] = lanes.subarray(i, i + LANE_FIELDS);
    if (worth < LEAST) continue;
    kept.push(ax, ay, worth, bx, by, worth);
    sizes.push(2);
  }
  return { points: Float32Array.from(kept), lengths: Uint32Array.from(sizes) };
}

/** `aDischarge` holds the worth of the goods, in days of food. */
export const TRADE_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aNormal;
in float aSide;
in float aDischarge;
in float aDistance;

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;
uniform float uTrade;

out float vSide;
out float vVolume;
out float vDistance;

void main() {
  vVolume = clamp(log2(1.0 + aDischarge / 40.0) / 6.0, 0.05, 1.0);
  // In pixels: a glow as wide from afar as from close by.
  float halfWidth = mix(1.6, 4.6, vVolume) * mix(0.75, 1.5, uTrade);
  vSide = aSide;
  vDistance = aDistance;
  vec2 cell = aPosition + aNormal * aSide * halfWidth * uPixel;
  vec2 clip = (cell - uCentre) / uHalfView;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

/** Light that runs along the road both ways, denser where more is carried. */
export const TRADE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in float vSide;
in float vVolume;
in float vDistance;
out vec4 outColour;

uniform float uPixel;
uniform float uTime;
uniform float uTrade; // 1 on the trade layer, 0 elsewhere
uniform float uNatural;

float pulse(float at) {
  float p = fract(at);
  return smoothstep(0.0, 0.10, p) * smoothstep(0.42, 0.10, p);
}

void main() {
  float across = 1.0 - abs(vSide);
  // Spaced by the screen, in steps, so that lights keep apart at any zoom.
  float gap = exp2(floor(log2(uPixel * 90.0) + 0.5));
  float going = pulse(vDistance / gap - uTime * 0.55);
  float coming = pulse(-vDistance / gap - uTime * 0.55 + 0.37);
  float lights = max(going * smoothstep(-0.9, 0.2, vSide), coming * smoothstep(0.9, -0.2, vSide));
  float line = across * across * mix(0.16, 0.55, uTrade) * mix(0.5, 1.0, vVolume);
  float glow = lights * across * mix(0.55, 1.0, vVolume);
  float strength = (line + glow) * max(0.42 * uNatural, uTrade);
  vec3 colour = mix(vec3(0.36, 0.78, 0.70), vec3(0.88, 1.0, 0.95), glow);
  // Mostly added light, so the road stays visible underneath.
  outColour = vec4(colour * strength, strength * 0.35);
}`;
