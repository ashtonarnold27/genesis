import { PERSON_FIELDS as STRIDE } from '@genesis/protocol';
import type { Point } from './camera';

/** Numbers per person sent to the graphics card. See `Crowd.data`. */
export const CROWD_STRIDE = 8;
/** Someone this far away, in cells, has not walked there: do not animate it. */
const LEAP = 24;
/** The same for boats, which are quicker. */
const LEAP_AT_SEA = 90;

/**
 * Where everyone is, between one simulation frame and the next.
 *
 * Both lists are ordered by id, so matching people up is one walk through
 * them. The graphics card then blends each person from the old position to the
 * new one, and no per-person work happens in the frame loop.
 */
export class Crowd {
  /** For the graphics card: from x, from y, to x, to y, id, activity, aboard, heading. */
  data = new Float32Array(0);
  count = 0;

  /**
   * Takes in new positions. `progress` says how far the last move had got, and
   * `kin` who belongs to the family being shown.
   */
  update(people: Float32Array, progress: number, kin: ReadonlySet<number> | null = null): void {
    const before = this.data;
    const beforeCount = this.count;
    const count = people.length / STRIDE;
    const next = new Float32Array(count * CROWD_STRIDE);
    let j = 0;
    for (let i = 0; i < count; i++) {
      const id = people[i * STRIDE] ?? 0;
      // Everyone at a camp stands a little apart.
      const aboard = people[i * STRIDE + 4] ?? 0;
      const turn = id * 2.39996;
      const ring = 0.1 + 0.34 * ((id * 0.137) % 1);
      const x = (people[i * STRIDE + 1] ?? 0) + Math.cos(turn) * ring;
      const y = (people[i * STRIDE + 2] ?? 0) + Math.sin(turn) * ring;
      while (j < beforeCount && (before[j * CROWD_STRIDE + 4] ?? 0) < id) j++;
      let heading = turn;
      let fromX = x;
      let fromY = y;
      if (j < beforeCount && before[j * CROWD_STRIDE + 4] === id) {
        const at = blend(before, j, progress);
        const wasAboard = before[j * CROWD_STRIDE + 6] ?? 0;
        const leap = aboard > 0 || wasAboard > 0 ? LEAP_AT_SEA : LEAP;
        // Boats keep pointing where they were going while time stands still.
        heading = before[j * CROWD_STRIDE + 7] ?? turn;
        const far = Math.hypot(at.x - x, at.y - y);
        if (far > 0.02 && far < leap) heading = Math.atan2(y - at.y, x - at.x);
        if (far < leap) {
          fromX = at.x;
          fromY = at.y;
        }
      }
      next.set(
        [
          fromX,
          fromY,
          x,
          y,
          id,
          (people[i * STRIDE + 3] ?? 0) + (kin?.has(id) ? KIN : 0),
          aboard,
          heading,
        ],
        i * CROWD_STRIDE,
      );
    }
    this.data = next;
    this.count = count;
  }

  /** The rows of `data` for everyone who sails a boat, children left out. */
  sailors(): Float32Array<ArrayBuffer> {
    const rows: number[] = [];
    for (let i = 0; i < this.data.length; i += CROWD_STRIDE) {
      const aboard = this.data[i + 6] ?? 0;
      if (aboard === 1 || aboard === 2) rows.push(...this.data.subarray(i, i + CROWD_STRIDE));
    }
    return Float32Array.from(rows);
  }

  /** Where a person is now, in cells. Null if they are not alive. */
  find(id: number, progress: number): Point | null {
    let low = 0;
    let high = this.count - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const found = this.data[middle * CROWD_STRIDE + 4] ?? 0;
      if (found === id) return blend(this.data, middle, progress);
      if (found < id) low = middle + 1;
      else high = middle - 1;
    }
    return null;
  }

  /** The person nearest to a point, if there is one within `reach` cells. */
  nearest(point: Point, reach: number, progress: number): number | null {
    let best: number | null = null;
    let least = reach;
    for (let i = 0; i < this.count; i++) {
      const at = blend(this.data, i, progress);
      const distance = Math.hypot(at.x - point.x, at.y - point.y);
      if (distance <= least) {
        least = distance;
        best = this.data[i * CROWD_STRIDE + 4] ?? null;
      }
    }
    return best;
  }
}

function blend(data: Float32Array, i: number, t: number): Point {
  const [fromX = 0, fromY = 0, toX = 0, toY = 0] = data.subarray(
    i * CROWD_STRIDE,
    i * CROWD_STRIDE + 4,
  );
  return { x: fromX + (toX - fromX) * t, y: fromY + (toY - fromY) * t };
}

/** Added to the activity of whoever belongs to the family being shown. */
export const KIN = 32;

export const CROWD_VERTEX = /* glsl */ `#version 300 es
in vec2 aCorner;
in vec4 aMove; // from, to
in vec4 aWho;  // id, activity, aboard, heading

uniform vec2 uCentre;
uniform vec2 uHalfView;
uniform float uPixel;
uniform float uProgress;

out vec2 vCorner;
out float vCore; // radius of the solid part, as a share of the whole
out float vNear;
out float vSoft; // width of one pixel, as a share of the whole
flat out float vTrader;
flat out float vKin;

void main() {
  vec2 cell = mix(aMove.xy, aMove.zw, uProgress);
  float scale = 1.0 / uPixel;
  // Whoever belongs to the family being shown has ${KIN} added.
  vKin = float(aWho.y > ${KIN - 1}.5);
  float activity = aWho.y - vKin * ${KIN}.0;
  vTrader = float(activity > 14.5 && activity < 15.5);
  bool child = activity > 7.5 && activity < 8.5;

  vNear = smoothstep(6.0, 22.0, scale);
  float core = mix(1.15, 4.6, smoothstep(1.5, 50.0, scale)) * (child ? 0.72 : 1.0);
  float glow = mix(8.0, 17.0, smoothstep(1.0, 30.0, scale)) * (1.0 + 0.5 * vKin);
  float size = max(glow, core + 2.0);
  vCore = core / size;
  vSoft = 1.0 / size;
  vCorner = aCorner;
  vec2 clip = (cell + aCorner * size * uPixel - uCentre) / uHalfView;
  // Whoever is out on the water is drawn as a boat.
  gl_Position = aWho.z > 0.5 ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const CROWD_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

in vec2 vCorner;
in float vCore;
in float vNear;
in float vSoft;
flat in float vTrader;
flat in float vKin;

uniform float uFamily;
uniform float uNight;
uniform float uNatural;

out vec4 outColour;

void main() {
  float r = length(vCorner);
  if (r > 1.0) discard;
  // The glow only adds light, so camps grow warmer as people gather.
  float fall = 1.0 - r;
  vec3 light = vec3(0.95, 0.50, 0.15) * fall * fall * mix(0.34, 0.15, vNear);
  // Up close, a dark rim keeps people readable on snow and sand.
  float rim = 1.0 - smoothstep(vCore, vCore + 1.6 * vSoft, r);
  float core = 1.0 - smoothstep(vCore - vSoft, vCore, r);
  vec3 body = mix(vec3(1.0, 0.83, 0.55), vec3(0.96, 0.71, 0.36), smoothstep(0.0, vCore, r));
  // Traders carry a light load on their backs.
  float pack = 1.0 - smoothstep(vCore * 0.42, vCore * 0.42 + vSoft, r);
  body = mix(body, vec3(0.80, 1.0, 0.92), pack * vTrader * vNear);
  // By night they are seen by the light they carry.
  body *= mix(1.0, 0.82, uNight * uNatural);
  float alpha = max(core, rim * 0.62 * vNear);
  vec3 colour = mix(vec3(0.09, 0.06, 0.04), body, core) * alpha;
  vec4 drawn = vec4(colour + light * (1.0 - alpha), alpha);
  // The family stands out, and everybody else steps back.
  vec4 kin = vec4(mix(vec3(0.09, 0.06, 0.04), vec3(1.0, 0.95, 0.98), core) * alpha
    + vec3(0.98, 0.52, 0.76) * fall * fall * 0.8 * (1.0 - alpha), alpha);
  vec4 other = vec4(vec3(dot(drawn.rgb, vec3(0.3, 0.5, 0.2))) * 0.42, drawn.a * 0.55);
  outColour = mix(drawn, mix(other, kin, vKin), uFamily);
}`;
