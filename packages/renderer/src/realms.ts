import { SITE_FIELDS } from '@genesis/protocol';
import type { Rgb } from './layers';

/** Cells along the side of one texel of the territory texture. */
export const TERRITORY_CELLS = 2;

/** Muted, evenly spaced hues. Amber is left to people and mint to trade. */
const COLOURS: readonly Rgb[] = [
  [122, 148, 214],
  [201, 108, 116],
  [150, 184, 98],
  [168, 122, 200],
  [98, 176, 204],
  [212, 136, 176],
  [128, 128, 224],
  [190, 120, 86],
  [112, 160, 128],
  [204, 188, 150],
  [156, 92, 148],
  [136, 170, 196],
];

/** Colour of a realm. Neighbours in time differ, and none ever changes. */
export function realmColour(id: number): Rgb {
  const base = COLOURS[(id * 5) % COLOURS.length] ?? [150, 150, 150];
  const shade = 1 - 0.13 * (Math.floor(id / COLOURS.length) % 3);
  return [base[0] * shade, base[1] * shade, base[2] * shade];
}

/** A place that holds the land around it for somebody. */
export interface Claim {
  /** In cells, like `reach`. */
  x: number;
  y: number;
  reach: number;
  /** Above zero. Claims of the same owner have no border between them. */
  owner: number;
  colour: Rgb;
}

/** How far a place holds the land around it, by the people who live there. */
export const reachOf = (people: number) => 9 + 3.2 * Math.sqrt(Math.min(people, 150));

/** Works out whose land is whose, for the terrain shader to draw. */
export function drawTerritory(
  sites: Float32Array,
  width: number,
  height: number,
  out: Uint8Array,
): void {
  const claims: Claim[] = [];
  for (let i = 0; i < sites.length; i += SITE_FIELDS) {
    const [, x = 0, y = 0, people = 0] = sites.subarray(i, i + 4);
    const owner = sites[i + 9] ?? 0;
    if (owner === 0 || people === 0) continue;
    claims.push({ x, y, reach: reachOf(people), owner, colour: realmColour(owner) });
  }
  drawClaims(claims, width, height, out);
}

/**
 * Every place holds the land around it, and the strongest hold wins. The colour
 * is a blend of the owner's places nearby. Alpha is the lead over the strongest
 * rival, or over nobody, so it falls to zero exactly on a border and the
 * graphics card can draw a smooth line from few texels.
 */
export function drawClaims(
  claims: readonly Claim[],
  width: number,
  height: number,
  out: Uint8Array,
): void {
  const owners = new Uint32Array(width * height);
  const first = new Float32Array(width * height);
  const second = new Float32Array(width * height);
  const visit = (claim: Claim, hold: (texel: number, strength: number) => void) => {
    const reach = claim.reach / TERRITORY_CELLS;
    const [atX, atY] = [claim.x / TERRITORY_CELLS - 0.5, claim.y / TERRITORY_CELLS - 0.5];
    const right = Math.min(width - 1, Math.floor(atX + reach));
    const bottom = Math.min(height - 1, Math.floor(atY + reach));
    for (let ty = Math.max(0, Math.ceil(atY - reach)); ty <= bottom; ty++) {
      for (let tx = Math.max(0, Math.ceil(atX - reach)); tx <= right; tx++) {
        const strength = 1 - Math.hypot(tx - atX, ty - atY) / reach;
        if (strength > 0) hold(ty * width + tx, strength);
      }
    }
  };
  for (const claim of claims) {
    visit(claim, (t, hold) => {
      if (owners[t] === claim.owner) {
        first[t] = Math.max(first[t] ?? 0, hold);
      } else if (hold > (first[t] ?? 0)) {
        second[t] = first[t] ?? 0;
        first[t] = hold;
        owners[t] = claim.owner;
      } else {
        second[t] = Math.max(second[t] ?? 0, hold);
      }
    });
  }
  const blend = new Float32Array(width * height * 4);
  for (const claim of claims) {
    visit(claim, (t, hold) => {
      if (owners[t] !== claim.owner) return;
      const weight = hold * hold;
      for (let k = 0; k < 3; k++) {
        blend[t * 4 + k] = (blend[t * 4 + k] ?? 0) + weight * (claim.colour[k] ?? 0);
      }
      blend[t * 4 + 3] = (blend[t * 4 + 3] ?? 0) + weight;
    });
  }
  for (let t = 0; t < owners.length; t++) {
    const weight = blend[t * 4 + 3] ?? 0;
    if (weight === 0) {
      out.fill(0, t * 4, t * 4 + 4);
      continue;
    }
    for (let k = 0; k < 3; k++) out[t * 4 + k] = Math.round((blend[t * 4 + k] ?? 0) / weight);
    out[t * 4 + 3] = Math.min(255, Math.ceil(((first[t] ?? 0) - (second[t] ?? 0)) * 640));
  }
}
