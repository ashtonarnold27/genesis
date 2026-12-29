import { LANE_FIELDS } from '@genesis/protocol';
import { NIGHT } from './terrain/night.glsl';

/** Turns sea lanes into points for a ribbon, with how well known they are. */
export function laneRibbons(lanes: Float32Array): { points: Float32Array; lengths: Uint32Array } {
  const count = lanes.length / LANE_FIELDS;
  const points = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const [ax = 0, ay = 0, bx = 0, by = 0, known = 0] = lanes.subarray(i * LANE_FIELDS);
    points.set([ax, ay, known, bx, by, known], i * 6);
  }
  return { points, lengths: new Uint32Array(count).fill(2) };
}

/** `aDischarge` holds how well known the lane is, from 0 to 1. */
export const LANE_VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec2 aNormal;
in float aSide;
in float aDischarge;
in float aDistance;

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;

out float vSide;
out float vKnown;
out float vDistance;

void main() {
  vSide = aSide;
  vKnown = aDischarge;
  vDistance = aDistance;
  vec2 cell = aPosition + aNormal * aSide * 1.6 * uPixel;
  vec2 clip = (cell - uCentre) / uHalfView;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

/** A dotted line, as on a chart. */
export const LANE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in float vSide;
in float vKnown;
in float vDistance;
out vec4 outColour;

uniform float uPixel;
uniform float uNatural;
uniform float uTrade;

void main() {
  // Dots keep their distance on the screen, changing in steps of two.
  float gap = exp2(floor(log2(uPixel * 9.0) + 0.5));
  float at = abs(fract(vDistance / gap) - 0.5) * gap / uPixel;
  float mark = smoothstep(1.7, 0.7, length(vec2(at, vSide * 1.6)));
  float strength = mark * mix(0.16, 0.62, vKnown) * max(uNatural, uTrade);
  outColour = vec4(vec3(0.72, 0.90, 0.92) * strength, strength);
}`;

/**
 * Boats and ships, seen from above. Instances are laid out like those of the
 * crowd.
 */
export const SHIP_VERTEX = /* glsl */ `#version 300 es
in vec2 aCorner;
in vec4 aMove; // from, to
in vec4 aWho;  // id, activity, aboard, heading

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;
uniform float uProgress;

out vec2 vAt;        // along and across, in lengths of the hull
out float vPixel;    // one pixel, in the same measure
flat out float vShip;
flat out float vCargo;
flat out float vId;

void main() {
  vShip = float(aWho.z > 1.5);
  vCargo = float(mod(aWho.y, 32.0) > 14.5 && mod(aWho.y, 32.0) < 15.5);
  vId = aWho.x;
  float scale = 1.0 / uPixel;
  // Half the length of the hull, in pixels: readable from afar, and in keeping
  // with the houses from close by.
  float size = mix(3.4, 20.0, smoothstep(1.2, 60.0, scale)) * mix(0.72, 1.0, vShip);
  vAt = aCorner * vec2(3.4, 1.7) - vec2(1.9, 0.0);
  vPixel = 1.0 / size;
  vec2 ahead = vec2(cos(aWho.w), sin(aWho.w));
  vec2 turned = vAt.x * ahead + vAt.y * vec2(-ahead.y, ahead.x);
  vec2 cell = mix(aMove.xy, aMove.zw, uProgress) + turned * size * uPixel;
  vec2 clip = (cell - uCentre) / uHalfView;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const SHIP_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vAt;
in float vPixel;
flat in float vShip;
flat in float vCargo;
flat in float vId;
out vec4 outColour;

uniform float uTime;
uniform float uNatural;
${NIGHT}

// Over is drawn on what is there already, both with their colour multiplied in.
vec4 over(vec4 below, vec3 colour, float alpha) {
  return vec4(colour * alpha + below.rgb * (1.0 - alpha), alpha + below.a * (1.0 - alpha));
}

void main() {
  float soft = vPixel;
  float x = vAt.x;
  float y = abs(vAt.y);
  vec4 colour = vec4(0.0);

  // The wake opens behind the hull and breaks up.
  float behind = -x + 0.55;
  float open = 0.16 + 0.24 * behind;
  float rough = 0.75 + 0.25 * sin(behind * 9.0 - uTime * 5.0 + vId);
  float wave = exp(-pow((y - open) / (0.055 + 0.05 * behind + soft * 0.6), 2.0));
  float churn = 0.55 * smoothstep(open, 0.0, y);
  float foam = (wave + churn * exp(-1.1 * max(behind, 0.0))) * smoothstep(0.0, 0.35, behind)
    * smoothstep(4.6, 0.6, behind) * rough;
  colour = over(colour, moonlit(vec3(0.80, 0.91, 0.92)), clamp(foam, 0.0, 1.0) * 0.62);

  // A hull with a sharp bow and a round stern.
  float wide = 0.27 * sqrt(max(1.0 - pow(abs(x) , x > 0.0 ? 1.7 : 4.0), 0.0));
  float side = y - wide;
  float inside = smoothstep(soft, -soft, side) * step(abs(x), 1.0);
  float shade = smoothstep(soft * 2.5, 0.0, side + 0.0) * step(abs(x), 1.05);
  colour = over(colour, vec3(0.03, 0.05, 0.07), shade * 0.55);
  float rim = smoothstep(-0.10 - soft, -0.03, side);
  vec3 wood = mix(vec3(0.62, 0.43, 0.25), vec3(0.33, 0.21, 0.13), rim);
  colour = over(colour, moonlit(wood), inside);

  if (vShip > 0.5) {
    // One square sail, full of wind.
    float belly = 0.22 - 0.85 * y * y;
    float sail = smoothstep(soft, -soft, abs(x - belly) - 0.13) * smoothstep(soft, -soft, y - 0.52);
    vec3 cloth = mix(vec3(0.96, 0.92, 0.82), vec3(0.66, 0.96, 0.86), 0.55 * vCargo);
    colour = over(colour, moonlit(cloth * (0.86 + 0.5 * (x - belly + 0.13))), sail);
  } else {
    // Whoever is rowing.
    float rower = smoothstep(soft, -soft, length(vec2(x + 0.05, y)) - 0.17);
    colour = over(colour, mix(vec3(1.0, 0.80, 0.48), vec3(0.72, 1.0, 0.88), 0.5 * vCargo), rower);
  }

  // A lantern at the stern.
  float lamp = length(vec2(x + 0.72, y));
  float glow = uNight * uNatural * (exp(-lamp * lamp * 9.0) * 0.75 + smoothstep(0.10 + soft, 0.04, lamp));
  outColour = colour + vec4(vec3(1.0, 0.66, 0.28) * glow, 0.0);
}`;

/** Jetties, with a boat or two tied up. */
export const HARBOUR_VERTEX = /* glsl */ `#version 300 es
in vec2 aCorner;
in vec4 aShore; // x, y, and the direction out to sea
in vec2 aPort;  // people, whether they build ships

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;

out vec2 vAt;    // cells along the jetty and across it
flat out float vLength;
flat out float vShips;

void main() {
  vLength = 0.7 + 1.1 * smoothstep(8.0, 300.0, aPort.x);
  vShips = aPort.y;
  vec2 extent = vec2(0.5 * vLength + 0.7, 1.0);
  vAt = aCorner * extent + vec2(0.5 * vLength, 0.0);
  vec2 cell = aShore.xy + vAt.x * aShore.zw + vAt.y * vec2(-aShore.w, aShore.z);
  vec2 clip = (cell - uCentre) / uHalfView;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const HARBOUR_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vAt;
flat in float vLength;
flat in float vShips;
out vec4 outColour;

uniform float uPixel;
uniform float uNatural;
${NIGHT}

float box(vec2 at, vec2 centre, vec2 size) {
  vec2 d = abs(at - centre) - size;
  return smoothstep(0.7 * uPixel, -0.7 * uPixel, max(d.x, d.y));
}

float hull(vec2 at, vec2 centre, float size) {
  vec2 p = (at - centre) / size;
  float wide = 0.32 * sqrt(max(1.0 - p.x * p.x * abs(p.x), 0.0));
  return smoothstep(uPixel / size, -uPixel / size, abs(p.y) - wide) * step(abs(p.x), 1.0);
}

void main() {
  float near = smoothstep(4.0, 11.0, 1.0 / uPixel);
  if (near <= 0.0) discard;
  float head = vLength;
  float planks = max(box(vAt, vec2(head * 0.5 - 0.15, 0.0), vec2(head * 0.5 + 0.15, 0.055)),
                     box(vAt, vec2(head, 0.0), vec2(0.055, 0.34)));
  float grain = 0.85 + 0.15 * step(0.5, fract(vAt.x * 9.0));
  float moored = max(hull(vAt, vec2(head * 0.52, 0.19), 0.24), hull(vAt, vec2(head * 0.78, -0.2), 0.27));
  float larger = vShips * hull(vAt, vec2(head + 0.05, 0.62), 0.36);
  float decks = max(max(hull(vAt, vec2(head * 0.52, 0.19), 0.16), hull(vAt, vec2(head * 0.78, -0.2), 0.18)),
                    vShips * hull(vAt, vec2(head + 0.05, 0.62), 0.26));
  vec4 colour = vec4(vec3(0.02, 0.05, 0.07), 1.0) * 0.4
    * max(box(vAt, vec2(head * 0.5, 0.06), vec2(head * 0.5, 0.06)), 0.0);
  colour = mix(colour, vec4(moonlit(vec3(0.58, 0.46, 0.33) * grain), 1.0), planks);
  colour = mix(colour, vec4(moonlit(vec3(0.34, 0.21, 0.13)), 1.0), max(moored, larger));
  colour = mix(colour, vec4(moonlit(vec3(0.62, 0.44, 0.27)), 1.0), decks);
  // Lights at the head, for those who come home late.
  float lamp = min(length(vAt - vec2(head, 0.34)), length(vAt - vec2(head, -0.34)));
  float glow = uNight * uNatural * (0.7 * exp(-lamp * lamp * 16.0));
  outColour = colour * near + vec4(vec3(1.0, 0.62, 0.25) * glow, 0.0) * near;
}`;
